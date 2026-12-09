"use client";

import { useSyncExternalStore } from "react";
import { io, type Socket } from "socket.io-client";
import { refreshSession } from "../api/http-client";
import {
  deleteNotification,
  fetchNotifications,
  markAllNotificationsRead,
  setNotificationRead,
} from "../api/notification-api";
import type { NotificationItem } from "../types/notification";

/**
 * Kho thông báo dùng chung cho mọi trang (chuông trên header, dashboard, trang Thông báo):
 * - Giữ số chưa đọc + vài thông báo mới nhất, sống suốt các lần chuyển trang phía client.
 * - Một kết nối Socket.IO duy nhất nhận thông báo realtime (FR-EDU-107); mất kết nối thì tự nối lại
 *   và tải lại danh sách để không sót thông báo phát sinh lúc offline (BR-EDU-210).
 * - Thao tác đọc / gỡ cập nhật lạc quan rồi phát sự kiện để mọi danh sách đang mở đồng bộ theo.
 */

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1";
const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || new URL(API_BASE_URL).origin;
/** Số thông báo giữ sẵn cho dropdown chuông */
export const RECENT_LIMIT = 15;
/** Sự kiện phát khi phiên đăng nhập bị xóa (đăng xuất) — xem lib/auth.ts */
export const SESSION_CLEARED_EVENT = "auth:session-cleared";
const MAX_REAUTH_ATTEMPTS = 3;

export interface NotificationState {
  unreadCount: number;
  recent: NotificationItem[];
  /** Đã tải xong lần đầu (thành công hoặc lỗi) */
  loaded: boolean;
  error: boolean;
  connected: boolean;
}

export type NotificationEvent =
  | { kind: "new"; item: NotificationItem }
  | { kind: "update"; item: NotificationItem }
  | { kind: "remove"; id: string }
  | { kind: "all-read" }
  /** Dữ liệu có thể đã đổi ngoài tầm theo dõi (kết nối lại, thao tác ở tab khác) → danh sách nên tải lại */
  | { kind: "resync" };

const INITIAL: NotificationState = { unreadCount: 0, recent: [], loaded: false, error: false, connected: false };

let state: NotificationState = INITIAL;
const stateListeners = new Set<() => void>();
const eventListeners = new Set<(event: NotificationEvent) => void>();
let socket: Socket | null = null;
let started = false;
let hasConnectedOnce = false;
let reauthenticating = false;
let reauthAttempts = 0;
/** Số thứ tự lần tải danh sách gần nhất — kết quả của lần tải cũ hơn bị bỏ qua */
let loadSeq = 0;
/** Thông báo realtime đến trong lúc đang tải danh sách — gộp vào kết quả để không bị ghi đè mất */
let arrivedDuringLoad: NotificationItem[] | null = null;

function setState(patch: Partial<NotificationState>) {
  state = { ...state, ...patch };
  stateListeners.forEach((listener) => listener());
}

function emit(event: NotificationEvent) {
  eventListeners.forEach((listener) => listener(event));
}

function subscribe(listener: () => void) {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

/** Trạng thái thông báo (số chưa đọc, danh sách gần đây, kết nối) — tự cập nhật khi có thay đổi */
export function useNotificationState(): NotificationState {
  return useSyncExternalStore(subscribe, () => state, () => INITIAL);
}

/** Lắng nghe thay đổi (thông báo mới, đọc, gỡ…) để đồng bộ danh sách riêng của từng trang */
export function onNotificationEvent(listener: (event: NotificationEvent) => void) {
  eventListeners.add(listener);
  return () => {
    eventListeners.delete(listener);
  };
}

async function loadRecent() {
  const seq = ++loadSeq;
  arrivedDuringLoad = [];
  try {
    const page = await fetchNotifications({ limit: RECENT_LIMIT });
    if (seq !== loadSeq || !started) return;
    // Thông báo tới qua socket trong lúc chờ API mà kết quả chưa có → giữ lại, không để bị ghi đè
    const missing = (arrivedDuringLoad ?? []).filter((n) => !page.items.some((p) => p.id === n.id));
    setState({
      recent: [...missing, ...page.items].slice(0, RECENT_LIMIT),
      unreadCount: page.unreadCount + missing.filter((n) => !n.isRead).length,
      loaded: true,
      error: false,
    });
  } catch {
    if (seq === loadSeq && started) setState({ loaded: true, error: true });
  } finally {
    if (seq === loadSeq) arrivedDuringLoad = null;
  }
}

/**
 * Socket bị máy chủ ngắt (access token hết hạn / đăng xuất ở thiết bị khác) → thử nối lại bằng cookie hiện có
 * trước: tab khác hoặc một request REST có thể vừa làm mới phiên. Chỉ khi bị từ chối (UNAUTHORIZED) mới làm mới.
 * Độ trễ ngẫu nhiên để nhiều tab không cùng nối lại một lúc.
 */
function scheduleReconnect() {
  window.setTimeout(() => {
    if (socket && started && !socket.connected) socket.connect();
  }, 300 + Math.random() * 1200);
}

/** Bị từ chối vì access token hết hạn → làm mới phiên (tuần tự giữa các tab, xem refreshSession) rồi nối lại */
async function reauthenticate() {
  if (reauthenticating || !socket || !started) return;
  if (reauthAttempts >= MAX_REAUTH_ATTEMPTS) return;
  reauthenticating = true;
  reauthAttempts += 1;
  try {
    await new Promise((resolve) => window.setTimeout(resolve, 500 * reauthAttempts));
    if (!started) return;
    const ok = await refreshSession();
    if (ok && socket && started) socket.connect();
  } finally {
    reauthenticating = false;
  }
}

/** Mạng có lại / người dùng quay lại tab → thử nối lại ngay nếu realtime đang tắt (kể cả khi đã hết lượt thử) */
function retryWhenBack() {
  if (document.visibilityState === "hidden") return;
  if (!socket || !started || socket.connected || reauthenticating) return;
  // socket.active = Socket.IO vẫn đang tự nối lại (rớt mạng thường) → để nó tự xử lý, không chen vào
  if (socket.active) return;
  reauthAttempts = 0;
  socket.connect();
}

/**
 * Sự kiện realtime khác (vd. `job:update` của công việc nền — NC-A3) đi chung kết nối Socket.IO này:
 * mỗi người dùng chỉ một kết nối, không mở kết nối thứ hai.
 */
const realtimeListeners = new Map<string, Set<(payload: unknown) => void>>();

/**
 * Lắng nghe một sự kiện Socket.IO trên kết nối dùng chung (tự kết nối nếu chưa). Trả về hàm hủy đăng ký.
 * Bộ nghe sống qua các lần nối lại / tạo lại socket.
 *
 *   const off = onRealtimeEvent<JobView>("job:update", (job) => …);
 */
export function onRealtimeEvent<T = unknown>(event: string, listener: (payload: T) => void): () => void {
  let set = realtimeListeners.get(event);
  if (!set) {
    set = new Set();
    realtimeListeners.set(event, set);
  }
  const wrapped = listener as (payload: unknown) => void;
  set.add(wrapped);
  startNotifications();
  return () => {
    set?.delete(wrapped);
  };
}

/** Kết nối realtime đang mở (để quyết định có cần thăm dò dự phòng không) */
export function isRealtimeConnected(): boolean {
  return state.connected;
}

function connectSocket() {
  const s = io(`${SOCKET_URL}/notifications`, {
    withCredentials: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });
  socket = s;

  s.onAny((event: string, payload: unknown) => {
    realtimeListeners.get(event)?.forEach((listener) => {
      try {
        listener(payload);
      } catch (err) {
        console.error(err);
      }
    });
  });

  s.on("connect", () => {
    reauthAttempts = 0;
    setState({ connected: true });
    // Mỗi lần vào room (kể cả lần đầu) đều tải lại: thông báo tạo ra giữa lúc gọi API lần đầu và lúc socket
    // kết nối, hoặc trong lúc rớt mạng, sẽ không bị sót (BR-EDU-210)
    void loadRecent();
    if (hasConnectedOnce) emit({ kind: "resync" });
    hasConnectedOnce = true;
  });

  s.on("disconnect", (reason) => {
    setState({ connected: false });
    // Máy chủ chủ động ngắt (token hết hạn / đăng xuất nơi khác) → thử nối lại; bị từ chối thì mới làm mới phiên
    if (reason === "io server disconnect") scheduleReconnect();
  });

  s.on("connect_error", (err) => {
    if (err.message === "UNAUTHORIZED") void reauthenticate();
  });

  s.on("notification:new", (item: NotificationItem) => {
    if (state.recent.some((n) => n.id === item.id)) return;
    arrivedDuringLoad?.push(item);
    setState({
      recent: [item, ...state.recent].slice(0, RECENT_LIMIT),
      unreadCount: state.unreadCount + (item.isRead ? 0 : 1),
    });
    emit({ kind: "new", item });
  });

  // Số chưa đọc đổi do thao tác ở tab / thiết bị khác, hoặc thông báo bị sửa / thu hồi từ nguồn
  // (giáo viên sửa / hủy thông báo lớp, bỏ chấm điểm) → tải lại danh sách cho khớp
  s.on("notification:sync", ({ unreadCount, changed }: { unreadCount: number; changed?: boolean }) => {
    if (!changed && unreadCount === state.unreadCount) return;
    setState({ unreadCount });
    void loadRecent();
    emit({ kind: "resync" });
  });
}

const userIdOf = (raw: string | null) => {
  try {
    return raw ? String(JSON.parse(raw)?.id ?? "") : "";
  } catch {
    return "";
  }
};

/**
 * Phiên đăng nhập đổi ở tab khác (localStorage "user" bị xóa / đổi id) → dừng ngay, không giữ thông báo
 * của phiên cũ, và đưa tab này theo phiên mới (giống Gmail / Facebook):
 * - tab khác đăng xuất → tab này về trang đăng nhập;
 * - tab khác đăng nhập tài khoản khác → tải lại trang theo tài khoản mới.
 * Chỉ cập nhật hồ sơ (cùng id, vd. đổi avatar) thì bỏ qua.
 */
function onStorage(e: StorageEvent) {
  const loggedOut = e.key === null || (e.key === "user" && !e.newValue);
  const switchedUser = e.key === "user" && !!e.newValue && userIdOf(e.newValue) !== userIdOf(e.oldValue);
  if (!loggedOut && !switchedUser) return;
  stopNotifications();
  if (loggedOut) window.location.replace("/login");
  else window.location.reload();
}

/** Bắt đầu tải thông báo + kết nối realtime (gọi nhiều lần cũng chỉ chạy một lần) */
export function startNotifications() {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener(SESSION_CLEARED_EVENT, stopNotifications);
  window.addEventListener("storage", onStorage);
  window.addEventListener("online", retryWhenBack);
  document.addEventListener("visibilitychange", retryWhenBack);
  void loadRecent();
  connectSocket();
}

/** Ngắt kết nối và xóa dữ liệu (đăng xuất) — tài khoản đăng nhập sau không thấy thông báo cũ */
export function stopNotifications() {
  if (typeof window !== "undefined") {
    window.removeEventListener(SESSION_CLEARED_EVENT, stopNotifications);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("online", retryWhenBack);
    document.removeEventListener("visibilitychange", retryWhenBack);
  }
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
  started = false;
  hasConnectedOnce = false;
  reauthAttempts = 0;
  loadSeq += 1; // bỏ kết quả của lần tải đang chờ (thuộc phiên cũ)
  arrivedDuringLoad = null;
  setState(INITIAL);
}

/** Tải lại danh sách gần đây (vd. bấm "Thử lại" khi lỗi) */
export function reloadRecentNotifications() {
  return loadRecent();
}

function applyUpdate(item: NotificationItem, unreadDelta: number) {
  setState({
    recent: state.recent.map((n) => (n.id === item.id ? item : n)),
    unreadCount: Math.max(0, state.unreadCount + unreadDelta),
  });
  emit({ kind: "update", item });
}

/** Đánh dấu đã đọc / chưa đọc (cập nhật lạc quan, hoàn tác khi lỗi) */
export async function markNotificationRead(item: NotificationItem, read = true): Promise<NotificationItem> {
  if (item.isRead === read) return item;
  const delta = read ? -1 : 1;
  const optimistic = { ...item, isRead: read, readAt: read ? new Date().toISOString() : null };
  applyUpdate(optimistic, delta);
  try {
    const saved = await setNotificationRead(item.id, read);
    applyUpdate(saved, 0);
    return saved;
  } catch (err) {
    applyUpdate(item, -delta);
    throw err;
  }
}

export async function markAllNotificationsAsRead() {
  const previous = state;
  const now = new Date().toISOString();
  setState({
    recent: state.recent.map((n) => (n.isRead ? n : { ...n, isRead: true, readAt: now })),
    unreadCount: 0,
  });
  emit({ kind: "all-read" });
  try {
    await markAllNotificationsRead();
  } catch (err) {
    setState({ recent: previous.recent, unreadCount: previous.unreadCount });
    emit({ kind: "resync" });
    throw err;
  }
}

/**
 * Gỡ thông báo — cập nhật lạc quan TRƯỚC khi gọi API: máy chủ phát "notification:sync" (số chưa đọc mới)
 * trước cả khi trả HTTP; nếu đợi API xong mới trừ thì số trên chuông bị trừ 2 lần và danh sách bị tải lại.
 */
export async function removeNotification(item: NotificationItem) {
  const previous = state;
  setState({
    recent: state.recent.filter((n) => n.id !== item.id),
    unreadCount: Math.max(0, state.unreadCount - (item.isRead ? 0 : 1)),
  });
  emit({ kind: "remove", id: item.id });
  try {
    await deleteNotification(item.id);
  } catch (err) {
    setState({ recent: previous.recent, unreadCount: previous.unreadCount });
    emit({ kind: "resync" });
    throw err;
  }
}
