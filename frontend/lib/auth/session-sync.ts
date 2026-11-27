/**
 * Đồng bộ phiên đăng nhập giữa các tab (CS-57).
 *
 * Đăng xuất / hết phiên ở một tab → các tab khác cùng trình duyệt đang mở khu vực cần đăng nhập
 * (/teacher, /student, /admin) chuyển ngay về /login thay vì tiếp tục hiện dữ liệu cũ tới lần gọi API kế tiếp.
 * Đăng nhập bằng tài khoản khác ở tab khác (khóa `user` đổi id) → tab này tải lại để không trộn dữ liệu hai tài khoản.
 *
 * Kênh: BroadcastChannel (trình duyệt hiện đại) + sự kiện `storage` trên khóa `user` (dự phòng, Safari cũ).
 * Tab phát tín hiệu không tự nhận lại tin của chính mình (đặc tính của cả hai kênh).
 */

const CHANNEL_NAME = "eduhub-auth";
const USER_STORAGE_KEY = "user";
/** Sự kiện cửa sổ do `clearClientSession()` (lib/auth.ts) phát khi phiên phía client bị xóa */
const SESSION_CLEARED_EVENT = "auth:session-cleared";

type AuthMessage = { type: "logout" };

const PROTECTED_PREFIXES = ["/teacher", "/student", "/admin"];

let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!channel) channel = new BroadcastChannel(CHANNEL_NAME);
  return channel;
}

/** Báo cho các tab khác: phiên ở trình duyệt này đã kết thúc */
export function broadcastLogout(): void {
  try {
    getChannel()?.postMessage({ type: "logout" } satisfies AuthMessage);
  } catch {
    // Kênh đã đóng / trình duyệt chặn — sự kiện storage vẫn còn làm dự phòng
  }
}

function isOnProtectedPage(): boolean {
  const path = window.location.pathname;
  return PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));
}

function readStoredUserId(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { id?: unknown };
    return parsed?.id == null ? null : String(parsed.id);
  } catch {
    return null;
  }
}

let leaving = false;

function goToLogin() {
  if (leaving || !isOnProtectedPage()) return;
  leaving = true;
  const loginUrl = new URL("/login", window.location.origin);
  loginUrl.searchParams.set("callbackUrl", `${window.location.pathname}${window.location.search}`);
  // Tải lại toàn trang: xóa sạch dữ liệu của phiên cũ đang nằm trong bộ nhớ (bộ đệm API, thông báo…)
  window.location.assign(loginUrl.toString());
}

function reloadForAccountChange() {
  if (leaving || !isOnProtectedPage()) return;
  leaving = true;
  window.location.reload();
}

let installed = false;

/**
 * Gắn bộ lắng nghe một lần cho cả ứng dụng (gọi từ `<SessionSync />` trong layout gốc).
 * Trả về hàm gỡ (dùng khi unmount trong môi trường phát triển / StrictMode).
 */
export function installSessionSync(): () => void {
  if (typeof window === "undefined" || installed) return () => {};
  installed = true;

  const onMessage = (event: MessageEvent<AuthMessage>) => {
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "logout") goToLogin();
  };

  // Dự phòng khi không có BroadcastChannel: localStorage `user` bị xóa (đăng xuất) hoặc đổi sang người khác
  const onStorage = (event: StorageEvent) => {
    if (event.key !== USER_STORAGE_KEY && event.key !== null) return;
    const before = readStoredUserId(event.oldValue);
    const after = event.key === null ? null : readStoredUserId(event.newValue);
    if (before && !after) goToLogin();
    else if (before && after && before !== after) reloadForAccountChange();
  };

  // Tab này vừa xóa phiên (đăng xuất / 401) → báo các tab khác
  const onCleared = () => broadcastLogout();

  const ch = getChannel();
  ch?.addEventListener("message", onMessage);
  window.addEventListener("storage", onStorage);
  window.addEventListener(SESSION_CLEARED_EVENT, onCleared);

  return () => {
    installed = false;
    ch?.removeEventListener("message", onMessage);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(SESSION_CLEARED_EVENT, onCleared);
  };
}
