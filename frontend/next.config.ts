import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/** Origin (scheme + host + port) của một URL; URL tương đối / sai → null */
function originOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** Origin WebSocket tương ứng (http → ws, https → wss) cho Socket.IO */
function wsOriginOf(origin: string | null): string | null {
  return origin ? origin.replace(/^http/, "ws") : null;
}

const apiOrigin = originOf(process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1");
const socketOrigin = originOf(process.env.NEXT_PUBLIC_SOCKET_URL) ?? apiOrigin;

const unique = (list: (string | null | false | undefined)[]) => Array.from(new Set(list.filter(Boolean) as string[]));

/**
 * CS-28: chính sách nội dung (CSP) cơ bản — chặn script lạ, chặn trang khác nhúng EduHub (clickjacking),
 * nhưng không làm hỏng các tính năng đang có:
 *  - Next.js chèn script nội tuyến → cần 'unsafe-inline' (chưa dùng nonce); bản dev còn cần 'unsafe-eval' cho HMR.
 *  - Đăng nhập Google: script / khung / gọi API ở accounts.google.com, thông tin hồ sơ ở www.googleapis.com.
 *  - API + Socket.IO (http/ws) ở NEXT_PUBLIC_API_URL / NEXT_PUBLIC_SOCKET_URL.
 *  - Cloudinary: ảnh / video / PDF (res.cloudinary.com), đọc tệp để xem trước Word / Excel bằng fetch.
 *  - Học liệu "liên kết ngoài" và video YouTube nhúng iframe tới trang bất kỳ → frame-src cho phép https:
 *    và http: (trang https vẫn bị trình duyệt chặn nội dung hỗn hợp; bản chạy http nội bộ thì cần). Iframe đó được sandbox ở LessonView.
 */
function buildCsp(): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": unique([
      "'self'",
      "'unsafe-inline'",
      isDev && "'unsafe-eval'",
      "https://accounts.google.com",
      "https://challenges.cloudflare.com",
    ]),
    "style-src": ["'self'", "'unsafe-inline'", "https://accounts.google.com"],
    "img-src": unique(["'self'", "data:", "blob:", "https:", "http:"]),
    "media-src": unique(["'self'", "blob:", "data:", "https:", apiOrigin]),
    "font-src": ["'self'", "data:"],
    "connect-src": unique([
      "'self'",
      apiOrigin,
      socketOrigin,
      wsOriginOf(apiOrigin),
      wsOriginOf(socketOrigin),
      "https://res.cloudinary.com",
      "https://api.cloudinary.com",
      "https://accounts.google.com",
      "https://www.googleapis.com",
      "https://challenges.cloudflare.com",
      "wss:",
      isDev && "ws:",
    ]),
    "frame-src": ["'self'", "blob:", "data:", "https:", "http:"],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'", "https://accounts.google.com"],
    "frame-ancestors": ["'self'"],
  };
  // Không thêm upgrade-insecure-requests: bản chạy thử bằng `next start` qua http (Docker nội bộ) sẽ hỏng lời gọi API
  return Object.entries(directives)
    .map(([k, v]) => `${k} ${v.join(" ")}`)
    .join("; ");
}

const securityHeaders = [
  { key: "Content-Security-Policy", value: buildCsp() },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Popup đăng nhập Google cần giữ liên lạc với cửa sổ mở nó
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  devIndicators: false,
  // Gói chạy độc lập (.next/standalone + server.js) cho ảnh Docker gọn — không ảnh hưởng `next dev`
  output: "standalone",
  images: {
    // NC-C10: thay cho tắt tối ưu ảnh toàn cục (unoptimized). Ảnh Cloudinary được Cloudinary co theo bề rộng và đổi
    // định dạng (f_auto, q_auto); ảnh khác giữ nguyên URL — xem lib/image-loader.ts.
    loader: "custom",
    loaderFile: "./lib/image-loader.ts",
    qualities: [75, 100],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "*.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "avatars.githubusercontent.com",
      },
      {
        protocol: "https",
        hostname: "i.pravatar.cc",
      },
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
  async rewrites() {
    const apiUrl = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1').replace(/\/+$/, '');
    return [
      {
        source: '/api/v1/:path*',
        destination: `${apiUrl}/:path*`,
      },
    ];
  },
};

export default nextConfig;
