"use client";

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { usePathname } from "next/navigation";
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Info,
  X,
  ShieldCheck,
  Sparkles,
  LogOut,
} from "lucide-react";
import { translate, useI18n } from "@/lib/i18n";

export type ToastType = "success" | "error" | "warning" | "info";

export interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration?: number;
  badge?: string;
  icon?: "default" | "login" | "logout" | "register" | "shield";
}

interface ToastContextType {
  toasts: ToastItem[];
  showToast: (toast: Omit<ToastItem, "id">) => string;
  removeToast: (id: string) => void;
  clearAll: () => void;
}

const ToastContext = createContext<ToastContextType | null>(null);

// Khóa lưu flash toast giữa các lần điều hướng trang (Route transition / Redirect)
const FLASH_STORAGE_KEY = "eduhub_flash_toast";

// Event listener cho phép gọi toast từ bất kỳ đâu (kể cả ngoài React Component)
const TOAST_EVENT = "eduhub-show-toast";

/**
 * NC-C2 — MỘT cơ chế thông báo nổi cho cả ứng dụng; gọi được ở bất kỳ đâu (kể cả ngoài React):
 *   toast.success("Đã lưu");                        // chỉ tiêu đề
 *   toast.error("Không lưu được", err.message);      // tiêu đề + mô tả
 *   toast.fromError(err, "Không lưu được");          // lấy câu tiếng Việt từ ApiError, bỏ qua AbortError
 *   toast.info("Đang xử lý…", undefined, 2000);      // tham số 3 = thời gian hiển thị (ms)
 *   toast.flash("success", "Đăng nhập thành công!"); // hiện ở trang kế tiếp sau khi chuyển trang
 * Trong component dùng `const notify = useToast(); notify.success(...)` — cùng một API.
 * `<Toast message>` kiểu cũ (LegacyToast) và `Toast` re-export từ các Shell chỉ là lớp bọc gọi vào đây.
 */
export const toast = {
  show: (options: Omit<ToastItem, "id">) => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(TOAST_EVENT, { detail: options }),
      );
    }
  },

  success: (title: string, message?: string, duration = 4000) => {
    toast.show({ type: "success", title, message, duration });
  },

  error: (title: string, message?: string, duration = 5000) => {
    toast.show({ type: "error", title, message, duration });
  },

  warning: (title: string, message?: string, duration = 4500) => {
    toast.show({ type: "warning", title, message, duration });
  },

  info: (title: string, message?: string, duration = 4000) => {
    toast.show({ type: "info", title, message, duration });
  },

  /**
   * Báo lỗi từ một ngoại lệ: dùng thông báo của lỗi (ApiError luôn là câu tiếng Việt hiển thị được),
   * thiếu thì dùng `fallback`. Yêu cầu bị hủy (AbortError) không hiện gì.
   */
  fromError: (error: unknown, fallback: string) => {
    if ((error as { name?: unknown } | null)?.name === "AbortError") return;
    const message = error instanceof Error ? error.message.trim() : "";
    toast.show({ type: "error", title: message || fallback, duration: 5000 });
  },

  loginSuccess: (userName?: string, roleLabel?: string) => {
    toast.show({
      type: "success",
      icon: "login",
      badge: roleLabel || translate("toast.verifiedBadge"),
      title: translate("toast.loginSuccessTitle"),
      message: userName
        ? translate("toast.loginSuccessMsg", { name: userName })
        : translate("toast.loginSuccessGeneric"),
      duration: 4500,
    });
  },

  logoutSuccess: () => {
    toast.show({
      type: "info",
      icon: "logout",
      title: translate("toast.logoutSuccessTitle"),
      message: translate("toast.logoutSuccessMsg"),
      duration: 4000,
    });
  },

  registerSuccess: (userName?: string) => {
    toast.show({
      type: "success",
      icon: "register",
      badge: translate("toast.newAccountBadge"),
      title: translate("toast.registerSuccessTitle"),
      message: userName
        ? translate("toast.registerSuccessMsg", { name: userName })
        : translate("toast.registerSuccessGeneric"),
      duration: 5000,
    });
  },

  /**
   * Flash Toast: Lưu vào sessionStorage để hiển thị ngay sau khi redirect trang mới
   * (Ví dụ: Đăng nhập ở /login xong redirect sang /teacher thì /teacher mới hiển thị toast)
   */
  flash: (
    type: ToastType,
    title: string,
    message?: string,
    extra?: Partial<Omit<ToastItem, "id" | "type" | "title" | "message">>,
  ) => {
    if (typeof window !== "undefined") {
      try {
        sessionStorage.setItem(
          FLASH_STORAGE_KEY,
          JSON.stringify({ type, title, message, ...extra }),
        );
      } catch {
        // Fallback hiển thị ngay nếu storage bị chặn
        toast.show({ type, title, message, ...extra });
      }
    }
  },
};

const noop = () => {};
const showOutsideProvider = (options: Omit<ToastItem, "id">) => {
  toast.show(options);
  return "";
};

/**
 * Hook trong component: trả về chính API `toast` (success / error / warning / info / fromError / flash…)
 * kèm danh sách toast đang hiện. `useToast().toast` giữ để tương thích mã cũ.
 */
export function useToast() {
  const context = useContext(ToastContext);
  return {
    ...toast,
    toast,
    toasts: context?.toasts ?? [],
    showToast: context?.showToast ?? showOutsideProvider,
    removeToast: context?.removeToast ?? noop,
    clearAll: context?.clearAll ?? noop,
  };
}

/**
 * Toast Provider & Container Component
 * Đặt vào RootLayout để hoạt động trên toàn bộ hệ thống
 */
export default function ToastProvider({
  children,
}: {
  children?: React.ReactNode;
}) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((item: Omit<ToastItem, "id">) => {
    const id = Math.random().toString(36).substring(2, 9) + Date.now();
    const newToast: ToastItem = { ...item, id };

    setToasts((prev) => {
      // Giữ tối đa 4 toast cùng lúc để không chiếm diện tích màn hình
      const updated = [newToast, ...prev];
      return updated.slice(0, 4);
    });

    return id;
  }, []);

  const clearAll = useCallback(() => {
    setToasts([]);
  }, []);

  const pathname = usePathname();

  // Lắng nghe sự kiện toàn cục
  useEffect(() => {
    const handleCustomToast = (event: Event) => {
      const customEvent = event as CustomEvent<Omit<ToastItem, "id">>;
      if (customEvent.detail) {
        showToast(customEvent.detail);
      }
    };

    window.addEventListener(TOAST_EVENT, handleCustomToast);

    return () => {
      window.removeEventListener(TOAST_EVENT, handleCustomToast);
    };
  }, [showToast]);

  // Kiểm tra và kích hoạt flash toast khi chuyển trang (route transition) hoặc mount
  useEffect(() => {
    try {
      const stored = sessionStorage.getItem(FLASH_STORAGE_KEY);
      if (stored) {
        sessionStorage.removeItem(FLASH_STORAGE_KEY);
        const parsed = JSON.parse(stored);
        const timer = setTimeout(() => {
          showToast(parsed);
        }, 150);
        return () => clearTimeout(timer);
      }
    } catch {
      // Bỏ qua nếu lỗi
    }
  }, [pathname, showToast]);

  return (
    <ToastContext.Provider value={{ toasts, showToast, removeToast, clearAll }}>
      {children}
      {/* Toast Render Viewport: Góc trên cùng bên phải */}
      <div
        aria-live="polite"
        aria-relevant="additions"
        className="fixed top-4 right-4 sm:top-6 sm:right-6 z-[99999] flex flex-col gap-2.5 max-w-sm sm:max-w-md w-full pointer-events-none px-3 sm:px-0"
      >
        {toasts.map((item) => (
          <SingleToast key={item.id} item={item} onDismiss={removeToast} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/**
 * Thành phần Toast Card đơn lẻ với Micro-animation và Progress Bar
 */
function SingleToast({
  item,
  onDismiss,
}: {
  item: ToastItem;
  onDismiss: (id: string) => void;
}) {
  const { t } = useI18n();
  const [progress, setProgress] = useState(100);
  const duration = item.duration || 4500;
  // Giữ callback mới nhất trong ref; cập nhật trong effect (không ghi/đọc ref lúc render)
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  // Thanh đo thời gian tự động đóng dựa trên mốc thời gian thực Date.now()
  // Hoạt động chính xác ngay cả khi người dùng chuyển sang tab khác trong trình duyệt!
  useEffect(() => {
    const startTime = Date.now();
    const endTime = startTime + duration;

    const handleDismiss = () => {
      onDismissRef.current(item.id);
    };

    // 1. Timeout chạy theo thời gian thực tuyệt đối
    const dismissTimer = setTimeout(handleDismiss, duration);

    // 2. Interval cập nhật thanh đo mượt mà
    const intervalTimer = setInterval(() => {
      const now = Date.now();
      const timeLeft = Math.max(0, endTime - now);
      const newProgress = (timeLeft / duration) * 100;

      if (newProgress <= 0) {
        clearInterval(intervalTimer);
        setProgress(0);
        handleDismiss();
      } else {
        setProgress(newProgress);
      }
    }, 40);

    // 3. Tự động kiểm tra và ẩn ngay lập tức nếu đã hết giờ khi người dùng mở lại tab
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() >= endTime) {
        handleDismiss();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearTimeout(dismissTimer);
      clearInterval(intervalTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [duration, item.id]);

  // Cấu hình style và icon theo từng loại toast
  const getTheme = () => {
    switch (item.type) {
      case "success":
        return {
          wrapperBorder: "border-emerald-200/90 shadow-[0_16px_36px_rgba(16,185,129,0.16)]",
          iconBg: "bg-emerald-500 text-white shadow-md shadow-emerald-500/30",
          progressColor: "bg-emerald-500",
          badgeBg: "bg-emerald-50 text-emerald-700 border-emerald-200",
          defaultIcon: <CheckCircle2 className="w-5 h-5" />,
        };
      case "error":
        return {
          wrapperBorder: "border-rose-200/90 shadow-[0_16px_36px_rgba(244,63,94,0.16)]",
          iconBg: "bg-rose-500 text-white shadow-md shadow-rose-500/30",
          progressColor: "bg-rose-500",
          badgeBg: "bg-rose-50 text-rose-700 border-rose-200",
          defaultIcon: <AlertCircle className="w-5 h-5" />,
        };
      case "warning":
        return {
          wrapperBorder: "border-amber-200/90 shadow-[0_16px_36px_rgba(245,158,11,0.16)]",
          iconBg: "bg-amber-500 text-white shadow-md shadow-amber-500/30",
          progressColor: "bg-amber-500",
          badgeBg: "bg-amber-50 text-amber-800 border-amber-200",
          defaultIcon: <AlertTriangle className="w-5 h-5" />,
        };
      case "info":
      default:
        return {
          wrapperBorder: "border-brand/25 shadow-[0_16px_36px_rgba(15,108,191,0.16)]",
          iconBg: "bg-brand text-white shadow-md shadow-brand/30",
          progressColor: "bg-brand",
          badgeBg: "bg-brand-soft text-brand border-brand/25",
          defaultIcon: <Info className="w-5 h-5" />,
        };
    }
  };

  const theme = getTheme();

  // Icon tùy biến cho các sự kiện Auth
  const renderIcon = () => {
    if (item.icon === "login") {
      return (
        <div className="w-9 h-9 rounded-xl bg-brand text-white flex items-center justify-center shrink-0 shadow-md shadow-brand/30">
          <Sparkles className="w-5 h-5" />
        </div>
      );
    }
    if (item.icon === "logout") {
      return (
        <div className="w-9 h-9 rounded-xl bg-brand text-white flex items-center justify-center shrink-0 shadow-md shadow-brand/25">
          <LogOut className="w-4.5 h-4.5" />
        </div>
      );
    }
    if (item.icon === "register") {
      return (
        <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-emerald-500/30">
          <ShieldCheck className="w-5 h-5" />
        </div>
      );
    }

    return (
      <div
        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${theme.iconBg}`}
      >
        {theme.defaultIcon}
      </div>
    );
  };

  return (
    <div
      // Lỗi được đọc ngay (alert), thông báo khác đọc khi trình đọc màn hình rảnh (status)
      role={item.type === "error" ? "alert" : "status"}
      // Nền trắng đặc, không backdrop-blur: lớp blur kèm bo góc + overflow-hidden bị Chromium vẽ lỗi trên một số
      // card đồ họa / khi tắt tăng tốc phần cứng (một góc toast hiện vuông hoặc bị cắt), nền 95% trắng thì blur
      // cũng gần như không nhìn thấy
      className={`pointer-events-auto w-full bg-white border rounded-2xl p-4 transition-all duration-300 transform translate-y-0 opacity-100 flex items-start gap-3.5 relative overflow-hidden group hover:scale-[1.01] ${theme.wrapperBorder}`}
      style={{
        animation: "toastSlideIn 0.35s cubic-bezier(0.16, 1, 0.3, 1) forwards",
      }}
    >
      {/* Icon đại diện */}
      {renderIcon()}

      {/* Nội dung thông báo */}
      <div className="flex-1 pr-6 space-y-1">
        <div className="flex items-center gap-2">
          <h4 className="text-pretty text-[14px] font-bold text-slate-900 leading-snug">
            {item.title}
          </h4>
        </div>
        {item.message && (
          <p className="text-pretty text-[12.5px] text-slate-600 leading-relaxed">
            {item.message}
          </p>
        )}
      </div>

      {/* Nút đóng Toast */}
      <button
        type="button"
        onClick={() => onDismiss(item.id)}
        aria-label={t("common.closeNotification")}
        className="absolute top-3.5 right-3.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 p-1 rounded-lg transition-colors cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>

      {/* Thanh đo thời gian (Progress Bar) chạy ngầm phía đáy */}
      <div className="absolute bottom-0 left-0 right-0 h-1 bg-slate-100">
        <div
          className={`h-full transition-all ease-linear ${theme.progressColor}`}
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
}
