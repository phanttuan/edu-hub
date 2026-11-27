"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff, KeyRound, Loader2, LogOut, ShieldCheck } from "lucide-react";
import { changeUserPassword, fetchUserProfile } from "@/lib/api/user-api";
import { invalidateApiCache } from "@/lib/api/http-client";
import { logoutUser, safeCallbackPath } from "@/lib/auth";
import { usePageTitle } from "@/lib/use-page-title";
import { toast } from "../components/common/Toast";
import type { UserProfile } from "@/lib/types/user";

/** Chính sách mật khẩu — khớp backend (register.dto.ts / change-password.dto.ts) */
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 64;
const PASSWORD_PATTERN = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/;

function roleHome(role?: UserProfile["role"]) {
  if (role === "ADMIN") return "/admin";
  if (role === "TEACHER") return "/teacher";
  return "/student";
}

/**
 * Đổi mật khẩu bắt buộc (CS-41/CS-48): tài khoản do quản trị viên tạo / đặt lại mật khẩu phải đổi mật khẩu tạm
 * trước khi dùng hệ thống. Máy chủ chặn mọi API khác (403 PASSWORD_CHANGE_REQUIRED) cho tới khi đổi xong.
 */
function ChangePasswordContent() {
  usePageTitle("Đổi mật khẩu");
  const searchParams = useSearchParams();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loadError, setLoadError] = useState("");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<{ current?: string; next?: string; confirm?: string; form?: string }>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    fetchUserProfile()
      .then((p) => {
        if (active) setProfile(p);
      })
      .catch((err: unknown) => {
        if (active) setLoadError(err instanceof Error ? err.message : "Không tải được thông tin tài khoản.");
      });
    return () => {
      active = false;
    };
  }, []);

  const destination = () => safeCallbackPath(searchParams.get("callbackUrl")) ?? roleHome(profile?.role);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: typeof errors = {};
    if (!current) nextErrors.current = "Nhập mật khẩu hiện tại (mật khẩu tạm trong email)";
    if (next.length < PASSWORD_MIN_LENGTH || next.length > PASSWORD_MAX_LENGTH || !PASSWORD_PATTERN.test(next)) {
      nextErrors.next = `Mật khẩu mới cần ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} ký tự, gồm chữ hoa, chữ thường và chữ số`;
    } else if (next === current) {
      nextErrors.next = "Mật khẩu mới phải khác mật khẩu hiện tại";
    }
    if (confirm !== next) nextErrors.confirm = "Mật khẩu nhập lại không khớp";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    try {
      await changeUserPassword({ currentPassword: current, newPassword: next });
      invalidateApiCache();
      toast.flash("success", "Đã đổi mật khẩu", "Bạn có thể tiếp tục sử dụng EduHub.", { icon: "login" });
      // Tải lại toàn trang: phiên được làm mới với token không còn cờ "phải đổi mật khẩu"
      window.location.replace(destination());
    } catch (err: unknown) {
      setErrors({ form: err instanceof Error ? err.message : "Đổi mật khẩu không thành công. Vui lòng thử lại." });
      setSaving(false);
    }
  };

  const signOut = async () => {
    await logoutUser();
    window.location.replace("/login");
  };

  const inputClass =
    "w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20";

  const field = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    error: string | undefined,
    autoComplete: string,
  ) => (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-semibold uppercase tracking-wide text-slate-700">
        {label}
      </label>
      <input
        id={id}
        type={show ? "text" : "password"}
        value={value}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        className={inputClass}
        maxLength={128}
      />
      {error && (
        <p id={`${id}-error`} className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-[480px] rounded-3xl border border-slate-200 bg-white px-7 py-8 shadow-sm sm:px-10">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand/10 text-brand">
            <KeyRound className="h-6 w-6" aria-hidden />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900">Đổi mật khẩu để tiếp tục</h1>
          <p className="mt-1.5 text-sm text-slate-600">
            {profile?.mustChangePassword === false
              ? "Tài khoản của bạn không cần đổi mật khẩu bắt buộc. Bạn vẫn có thể đổi mật khẩu tại đây."
              : "Tài khoản được quản trị viên tạo hoặc đặt lại mật khẩu. Hãy thay mật khẩu tạm bằng mật khẩu của riêng bạn."}
          </p>
          {profile && <p className="mt-2 text-sm font-semibold text-slate-800">{profile.email}</p>}
        </div>

        {loadError && (
          <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
            {loadError}
          </p>
        )}

        {profile && !profile.hasPassword ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">
            Tài khoản đăng nhập bằng Google chưa có mật khẩu. Hãy đăng xuất rồi dùng &quot;Quên mật khẩu&quot; ở màn hình
            đăng nhập để đặt mật khẩu đầu tiên.
          </p>
        ) : (
          <form onSubmit={submit} noValidate className="space-y-4">
            {field("current-password", "Mật khẩu hiện tại", current, setCurrent, errors.current, "current-password")}
            {field("new-password", "Mật khẩu mới", next, setNext, errors.next, "new-password")}
            {field("confirm-password", "Nhập lại mật khẩu mới", confirm, setConfirm, errors.confirm, "new-password")}

            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              {show ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
              {show ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
            </button>

            {errors.form && (
              <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                {errors.form}
              </p>
            )}

            <button
              type="submit"
              disabled={saving}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-bold text-white hover:bg-[#0d5ea6] disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ShieldCheck className="h-4 w-4" aria-hidden />}
              Đổi mật khẩu
            </button>
          </form>
        )}

        <button
          type="button"
          onClick={signOut}
          className="mx-auto mt-5 flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900"
        >
          <LogOut className="h-4 w-4" aria-hidden />
          Đăng xuất
        </button>
      </div>
    </main>
  );
}

export default function ChangePasswordPage() {
  return (
    <Suspense fallback={null}>
      <ChangePasswordContent />
    </Suspense>
  );
}
