import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { AUTH_COOKIE_NAME } from './lib/auth/auth-constants';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, LOCALE_HEADER, LOCALE_QUERY, isLocale, type Locale } from './lib/i18n/locale';

/**
 * URL backend dùng cho lời gọi server-side từ Next proxy (có thể khác URL public khi chạy trong Docker).
 */
const API_BASE_URL =
  process.env.API_INTERNAL_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:5000/api/v1';

/** Tên cookie HttpOnly chứa refresh token do backend đặt */
const REFRESH_COOKIE_NAME = 'refresh_token';

const VALID_ROLES = ['ADMIN', 'TEACHER', 'STUDENT'] as const;
type ValidRole = (typeof VALID_ROLES)[number];

/**
 * Giải mã payload JWT (base64url) — KHÔNG xác minh chữ ký.
 * Chỉ dùng để điều hướng giao diện; mọi quyết định phân quyền thật vẫn do backend (JwtAuthGuard/RolesGuard).
 */
function decodeJwtPayload(token?: string): Record<string, unknown> | null {
  if (!token) return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const jsonString =
      typeof Buffer !== 'undefined'
        ? Buffer.from(base64, 'base64').toString('utf-8')
        : atob(base64);
    const payload = JSON.parse(jsonString);
    return payload && typeof payload === 'object' ? payload : null;
  } catch {
    return null;
  }
}

/** Lấy role từ access token còn hạn; trả null nếu token thiếu, hỏng hoặc đã hết hạn */
function extractRoleFromToken(token?: string): ValidRole | null {
  const payload = decodeJwtPayload(token);
  if (!payload) return null;

  if (typeof payload.exp === 'number' && payload.exp * 1000 < Date.now()) {
    return null;
  }

  if (typeof payload.role !== 'string') {
    return null;
  }

  const role = payload.role.toUpperCase();
  return VALID_ROLES.includes(role as ValidRole) ? (role as ValidRole) : null;
}

/** Access token còn hạn có cờ mcp (must change password) do backend đặt khi tài khoản phải đổi mật khẩu */
function mustChangePassword(token?: string): boolean {
  const payload = decodeJwtPayload(token);
  if (!payload || payload.mcp !== true) return false;
  return !(typeof payload.exp === 'number' && payload.exp * 1000 < Date.now());
}

function getAccessToken(request: NextRequest): string | undefined {
  return (
    request.cookies.get(AUTH_COOKIE_NAME)?.value ||
    request.cookies.get('access_token')?.value
  );
}

/** Request prefetch của Next Router (không phải điều hướng thật) — không làm mới phiên ở đây để tránh gọi refresh song song */
function isPrefetchRequest(request: NextRequest): boolean {
  return (
    request.headers.get('next-router-prefetch') === '1' ||
    request.headers.get('purpose') === 'prefetch' ||
    request.headers.get('sec-purpose')?.includes('prefetch') === true
  );
}

/** Tách giá trị cookie từ một header Set-Cookie ("name=value; Path=/; ...") */
function parseSetCookie(header: string): { name: string; value: string } | null {
  const first = header.split(';')[0];
  const eq = first.indexOf('=');
  if (eq <= 0) return null;
  return { name: first.slice(0, eq).trim(), value: first.slice(eq + 1).trim() };
}

interface RefreshResult {
  /** Access token mới (đã giải mã role) */
  role: ValidRole | null;
  /** Chuỗi access token mới do backend cấp để kiểm tra tiếp claim mcp ngay trong lượt này */
  accessToken?: string;
  /** Các header Set-Cookie backend trả về để chuyển tiếp cho trình duyệt */
  setCookies: string[];
  /** Backend từ chối refresh (token đã thu hồi / hết hạn) */
  rejected: boolean;
}

/**
 * Làm mới phiên ngay tại proxy khi access token hết hạn nhưng refresh token vẫn còn.
 * Nhờ vậy người dùng không bị đẩy về /login sau 15 phút dù refresh token còn hạn (XT-2).
 */
async function refreshSessionAtProxy(request: NextRequest): Promise<RefreshResult | null> {
  const refreshToken = request.cookies.get(REFRESH_COOKIE_NAME)?.value;
  if (!refreshToken) return null;

  try {
    // Chuyển tiếp IP client để rate-limit phía backend (trust proxy) không gộp mọi người dùng vào IP của Next server
    const forwardedFor = request.headers.get('x-forwarded-for');
    const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: {
        cookie: `${REFRESH_COOKIE_NAME}=${encodeURIComponent(refreshToken)}`,
        ...(forwardedFor && { 'x-forwarded-for': forwardedFor }),
      },
      cache: 'no-store',
    });

    const setCookies =
      typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];

    if (!res.ok) {
      return { role: null, setCookies, rejected: res.status === 401 || res.status === 403 };
    }

    let newAccessToken: string | undefined;
    for (const header of setCookies) {
      const parsed = parseSetCookie(header);
      if (parsed?.name === AUTH_COOKIE_NAME) {
        newAccessToken = decodeURIComponent(parsed.value);
      }
    }

    return {
      role: extractRoleFromToken(newAccessToken),
      accessToken: newAccessToken,
      setCookies,
      rejected: false,
    };
  } catch {
    // Backend không phản hồi -> coi như chưa làm mới được, để client tự xử lý
    return null;
  }
}

/** Gắn các Set-Cookie backend trả về vào phản hồi của Next cho trình duyệt */
function applySetCookies(response: NextResponse, setCookies: string[]): NextResponse {
  for (const header of setCookies) {
    response.headers.append('set-cookie', header);
  }
  return response;
}

/**
 * CS-57 ❓ (đã xác nhận là lỗi thật): cookie phiên do BACKEND đặt. Khi giao diện và API ở khác tên miền
 * (vd. app.example.com và api.example.com) mà backend không đặt COOKIE_DOMAIN=.example.com, cookie chỉ thuộc
 * tên miền API → proxy này không bao giờ thấy cookie → luôn đẩy về /login, đăng nhập xong lại bị đẩy về /login
 * (vòng lặp). Cookie không phân biệt cổng nên localhost:3000 ↔ localhost:5000 vẫn dùng chung được.
 *
 * Proxy chỉ chặn theo cookie khi cookie thật sự đọc được ở tên miền giao diện: cùng host với API, hoặc cả hai
 * nằm dưới COOKIE_DOMAIN (khai báo cùng giá trị với backend). Ngược lại bỏ qua bước chặn ở proxy — http-client
 * phía trình duyệt vẫn đưa về /login khi API trả 401, và backend vẫn là nơi kiểm quyền thật.
 */
function sessionCookiesVisible(requestHost: string): boolean {
  let apiHost: string;
  try {
    apiHost = new URL(API_BASE_URL).hostname;
  } catch {
    return true; // API_BASE_URL tương đối → cùng origin với giao diện
  }
  // Gọi nội bộ (API_INTERNAL_URL trong Docker) không nói gì về tên miền trình duyệt dùng → xét URL public
  const publicApi = process.env.NEXT_PUBLIC_API_URL;
  if (publicApi) {
    try {
      apiHost = new URL(publicApi).hostname;
    } catch {
      return true;
    }
  }
  if (apiHost === requestHost) return true;
  const cookieDomain = (process.env.COOKIE_DOMAIN || process.env.NEXT_PUBLIC_COOKIE_DOMAIN || '').replace(/^\./, '').toLowerCase();
  if (!cookieDomain) return false;
  const under = (host: string) => host === cookieDomain || host.endsWith(`.${cookieDomain}`);
  return under(requestHost.toLowerCase()) && under(apiHost.toLowerCase());
}

let warnedCrossSite = false;

function roleHomePath(role: ValidRole): string {
  if (role === 'ADMIN') return '/admin';
  if (role === 'TEACHER') return '/teacher';
  return '/student';
}

/**
 * Trang công khai có URL riêng cho tiếng Anh (`?lang=en`, phục vụ SEO). Ngôn ngữ trên URL được chuyển thành header
 * cho layout gốc (Server Component không đọc được query) và ghi vào cookie để các trang người dùng mở tiếp theo
 * vẫn giữ ngôn ngữ đó. Header gửi từ phía trình duyệt luôn bị xóa trước, không thể giả mạo.
 */
function localeFromUrl(request: NextRequest): Locale | null {
  const value = request.nextUrl.searchParams.get(LOCALE_QUERY);
  return isLocale(value) ? value : null;
}

export async function proxy(request: NextRequest) {
  const urlLocale = localeFromUrl(request);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete(LOCALE_HEADER);
  if (urlLocale) requestHeaders.set(LOCALE_HEADER, urlLocale);
  const next = () => NextResponse.next({ request: { headers: requestHeaders } });

  const response = await route(request, next);
  if (urlLocale && request.cookies.get(LOCALE_COOKIE)?.value !== urlLocale) {
    response.cookies.set(LOCALE_COOKIE, urlLocale, { path: '/', maxAge: LOCALE_COOKIE_MAX_AGE, sameSite: 'lax' });
  }
  return response;
}

async function route(request: NextRequest, next: () => NextResponse): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  // Bỏ qua các file static, hình ảnh, API nội bộ, và trang công khai
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/favicon.ico') ||
    pathname.startsWith('/images') ||
    pathname === '/' ||
    pathname === '/terms' ||
    pathname === '/privacy' ||
    pathname === '/guide' ||
    pathname.startsWith('/guide/') ||
    pathname === '/forbidden'
  ) {
    return next();
  }

  // Cookie phiên nằm ở tên miền khác → proxy không thể biết đã đăng nhập hay chưa; chặn ở đây sẽ gây vòng lặp /login
  if (!sessionCookiesVisible(request.nextUrl.hostname)) {
    if (!warnedCrossSite) {
      warnedCrossSite = true;
      console.warn(
        '[proxy] Cookie phiên không đọc được ở tên miền giao diện (API khác tên miền, chưa đặt COOKIE_DOMAIN chung) — bỏ qua bước chặn theo vai trò ở proxy.',
      );
    }
    return next();
  }

  let activeAccessToken = getAccessToken(request);
  const hasRefreshToken = !!request.cookies.get(REFRESH_COOKIE_NAME)?.value;

  // Role CHỈ đọc từ JWT payload (cookie HttpOnly do backend đặt), không dùng cookie `user_role` do client tự đặt
  let role = extractRoleFromToken(activeAccessToken);
  let setCookies: string[] = [];

  // 1. Nếu đã đăng nhập mà truy cập /login hoặc /register -> chuyển hướng vào trang quản lý tương ứng
  if (pathname === '/login' || pathname === '/register') {
    if (role) {
      return NextResponse.redirect(new URL(roleHomePath(role), request.url));
    }
    return next();
  }

  // Kiểm tra route theo role
  const isAdminRoute = pathname.startsWith('/admin');
  const isTeacherRoute = pathname.startsWith('/teacher');
  const isStudentRoute = pathname.startsWith('/student');

  if (isAdminRoute || isTeacherRoute || isStudentRoute) {
    // 1. Access token hết hạn / thiếu nhưng còn refresh token -> thử làm mới phiên ngay tại proxy
    if (!role && hasRefreshToken) {
      if (isPrefetchRequest(request)) {
        // Prefetch: không refresh (tránh xoay vòng token song song), để điều hướng thật xử lý
        return next();
      }

      const refreshed = await refreshSessionAtProxy(request);
      if (refreshed) {
        setCookies = refreshed.setCookies;
        role = refreshed.role;
        activeAccessToken = refreshed.accessToken;

        if (refreshed.rejected) {
          // Refresh token đã bị thu hồi / hết hạn -> về /login (kèm chỉ thị xóa cookie từ backend)
          const loginUrl = new URL('/login', request.url);
          loginUrl.searchParams.set('callbackUrl', `${pathname}${request.nextUrl.search}`);
          return applySetCookies(NextResponse.redirect(loginUrl), setCookies);
        }
      }

      if (!role) {
        // Không xác định được (backend không phản hồi / lỗi tạm thời): cho qua,
        // http-client phía client sẽ tự refresh khi gặp 401 và backend vẫn là nơi chặn quyền thật
        return next();
      }
    }

    // 2. Chưa đăng nhập hoặc phiên đã hết hạn hoàn toàn -> chuyển hướng về /login (401)
    if (!role) {
      const loginUrl = new URL('/login', request.url);
      const search = request.nextUrl.search;
      loginUrl.searchParams.set('callbackUrl', `${pathname}${search}`);
      return NextResponse.redirect(loginUrl);
    }

    // 2b. CS-41 / CS-48: tài khoản bị buộc đổi mật khẩu (claim mcp trong access token) → trang đổi mật khẩu trước
    if (mustChangePassword(activeAccessToken)) {
      const changeUrl = new URL('/change-password', request.url);
      changeUrl.searchParams.set('callbackUrl', `${pathname}${request.nextUrl.search}`);
      return applySetCookies(NextResponse.redirect(changeUrl), setCookies);
    }

    // 3. Phân quyền theo role (403)
    if (isAdminRoute && role !== 'ADMIN') {
      return applySetCookies(NextResponse.redirect(new URL('/forbidden', request.url)), setCookies);
    }

    if (isTeacherRoute && role !== 'TEACHER' && role !== 'ADMIN') {
      return applySetCookies(NextResponse.redirect(new URL('/forbidden', request.url)), setCookies);
    }

    if (isStudentRoute && role !== 'STUDENT' && role !== 'ADMIN') {
      return applySetCookies(NextResponse.redirect(new URL('/forbidden', request.url)), setCookies);
    }
  }

  return applySetCookies(next(), setCookies);
}

export const config = {
  matcher: [
    // Trang công khai: chỉ để nhận `?lang=` (xem localeFromUrl)
    '/',
    '/terms',
    '/privacy',
    '/guide',
    '/guide/:path*',
    '/admin/:path*',
    '/teacher/:path*',
    '/student/:path*',
    '/login',
    '/register',
  ],
};
