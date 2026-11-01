"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CalendarDays,
  Camera,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Pencil,
  RotateCw,
  ShieldCheck,
  User,
} from "lucide-react";
import TeacherShell, { Toast } from "../components/TeacherShell";
import { fetchUserProfile, updateUserProfile, changeUserPassword, uploadUserAvatar } from "@/lib/api/user-api";
import type { UserProfile } from "@/lib/types/user";

type ProfileTab = "info" | "password";

/** Ảnh mặc định khi tài khoản chưa có ảnh đại diện */
const DEFAULT_AVATAR = "/images/teacher.webp";
const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];
const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

/** Chính sách mật khẩu — khớp backend (register.dto.ts / change-password.dto.ts) */
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 64;
const PASSWORD_PATTERN = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/;
const PASSWORD_POLICY_MESSAGE = "Mật khẩu mới phải có 8–64 ký tự, gồm chữ hoa, chữ thường và số.";

function passwordStrength(pw: string) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  return s; // 0-4
}

function formatDate(dateStr?: string) {
  if (!dateStr) return "Chưa cập nhật";
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

function roleLabel(role?: string) {
  return role === "TEACHER" ? "Giáo viên" : role === "ADMIN" ? "Quản trị viên" : "Sinh viên";
}

/** Hồ sơ đã lưu ở localStorage từ lần đăng nhập / lần tải trước — chỉ dùng khi đủ trường thật */
function readCachedProfile(): UserProfile | null {
  try {
    const raw = localStorage.getItem("user");
    if (!raw) return null;
    const cached = JSON.parse(raw);
    if (!cached?.id || !cached?.fullName || !cached?.email) return null;
    return {
      id: String(cached.id),
      fullName: cached.fullName,
      email: cached.email,
      role: cached.role || "TEACHER",
      status: cached.status || "ACTIVE",
      avatarUrl: cached.avatarUrl || null,
      authProvider: cached.authProvider,
      createdAt: cached.createdAt,
    };
  } catch {
    return null;
  }
}

function persistProfile(profile: UserProfile) {
  try {
    const raw = localStorage.getItem("user");
    const existing = raw ? JSON.parse(raw) : {};
    localStorage.setItem("user", JSON.stringify({ ...existing, ...profile }));
  } catch {}
  window.dispatchEvent(new CustomEvent("user-profile-updated", { detail: profile }));
}

/** Khung xương hiển thị trong lúc chờ API /users/me — không hiện dữ liệu mẫu */
function ProfileSkeleton() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Đang tải hồ sơ">
      <section className="rounded-xl border border-slate-200/70 bg-white p-5">
        <div className="flex flex-wrap items-center gap-4">
          <div className="h-24 w-24 shrink-0 rounded-full bg-slate-200" />
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="h-5 w-48 rounded bg-slate-200" />
            <div className="h-3.5 w-56 rounded bg-slate-100" />
            <div className="h-3.5 w-40 rounded bg-slate-100" />
          </div>
          <div className="h-9 w-36 rounded-lg bg-slate-100" />
        </div>
      </section>
      <section className="rounded-xl border border-slate-200/70 bg-white p-5">
        <div className="h-4 w-40 rounded bg-slate-200" />
        <div className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div className="h-11 rounded-lg bg-slate-100" />
          <div className="h-11 rounded-lg bg-slate-100" />
          <div className="h-11 rounded-lg bg-slate-100" />
          <div className="h-11 rounded-lg bg-slate-100" />
        </div>
      </section>
    </div>
  );
}

export default function TeacherProfilePage() {
  const [topSearch, setTopSearch] = useState("");
  const [tab, setTab] = useState<ProfileTab>("info");
  const [loading, setLoading] = useState(false);

  // Dữ liệu người dùng từ CSDL — null cho tới khi có dữ liệu thật (cache localStorage hoặc API)
  const [user, setUser] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState("");

  // Form chỉnh sửa (chỉ gồm các trường thực tế trong Database)
  const [name, setName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [formError, setFormError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  // Form đổi mật khẩu
  const [cur, setCur] = useState("");
  const [nw, setNw] = useState("");
  const [cf, setCf] = useState("");
  const [show, setShow] = useState({ cur: false, nw: false, cf: false });
  const [pwError, setPwError] = useState("");

  const [toast, setToast] = useState("");
  const timer = useRef<number | undefined>(undefined);
  const showToast = (m: string) => {
    setToast(m);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(""), 2500);
  };

  /** Đồng bộ hồ sơ mới vào state, form và cache */
  const applyProfile = useCallback((profile: UserProfile) => {
    setUser(profile);
    setName(profile.fullName);
    setAvatarUrl(profile.avatarUrl ?? "");
    persistProfile(profile);
  }, []);

  /** Nút "Thử lại" trên banner lỗi */
  const loadProfile = useCallback(async () => {
    setProfileLoading(true);
    setProfileError("");
    try {
      const u = await fetchUserProfile();
      applyProfile({ ...u, id: String(u.id), avatarUrl: u.avatarUrl ?? null });
    } catch (err: unknown) {
      setProfileError(err instanceof Error ? err.message : "Không tải được hồ sơ cá nhân");
    } finally {
      setProfileLoading(false);
    }
  }, [applyProfile]);

  useEffect(() => {
    let active = true;
    // 1. Hiện ngay bản đã lưu ở localStorage (nếu có) để không nháy skeleton khi chuyển trang
    //    (đọc sau khi hydrate xong để SSR và client khớp nhau)
    const cached = readCachedProfile();
    if (cached) {
      void Promise.resolve().then(() => {
        if (!active) return;
        setUser((prev) => prev ?? cached);
        setName((prev) => prev || cached.fullName);
        setAvatarUrl((prev) => prev || (cached.avatarUrl ?? ""));
      });
    }
    // 2. Luôn tải lại bản mới nhất từ CSDL qua API /users/me
    fetchUserProfile()
      .then((u) => {
        if (active) applyProfile({ ...u, id: String(u.id), avatarUrl: u.avatarUrl ?? null });
      })
      .catch((err: unknown) => {
        if (active) setProfileError(err instanceof Error ? err.message : "Không tải được hồ sơ cá nhân");
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyProfile]);

  const dirtyInfo = useMemo(
    () => !!user && (name !== user.fullName || avatarUrl !== (user.avatarUrl ?? "")),
    [name, avatarUrl, user],
  );

  // Chọn ảnh → tải thẳng lên Cloudinary qua POST /users/me/avatar (không lưu blob: URL tạm)
  const pickAvatar = async (f: File | undefined) => {
    if (!f) return;
    if (!AVATAR_TYPES.includes(f.type)) {
      showToast("Chỉ chấp nhận ảnh định dạng JPG, PNG, WEBP");
      return;
    }
    if (f.size > AVATAR_MAX_BYTES) {
      showToast("Ảnh tối đa 2MB");
      return;
    }
    setAvatarUploading(true);
    try {
      const updated = await uploadUserAvatar(f);
      applyProfile(updated);
      showToast("Đã cập nhật ảnh đại diện");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Không tải được ảnh đại diện");
    } finally {
      setAvatarUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const saveInfo = async () => {
    if (!user) return;
    if (name.trim().length < 2) {
      setFormError("Họ và tên phải có ít nhất 2 ký tự.");
      return;
    }
    setFormError("");
    setLoading(true);
    try {
      const updated = await updateUserProfile({
        fullName: name.trim(),
        avatarUrl: avatarUrl.trim() || null,
      });
      applyProfile(updated);
      showToast("Đã lưu thay đổi hồ sơ thành công");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể cập nhật hồ sơ";
      setFormError(msg);
      showToast(msg);
    } finally {
      setLoading(false);
    }
  };

  const resetInfo = () => {
    setName(user?.fullName ?? "");
    setAvatarUrl(user?.avatarUrl ?? "");
    setFormError("");
  };

  const changePassword = async () => {
    if (!cur) { setPwError("Vui lòng nhập mật khẩu hiện tại."); return; }
    if (nw.length < PASSWORD_MIN_LENGTH || nw.length > PASSWORD_MAX_LENGTH || !PASSWORD_PATTERN.test(nw)) {
      setPwError(PASSWORD_POLICY_MESSAGE);
      return;
    }
    if (nw !== cf) { setPwError("Xác nhận mật khẩu chưa khớp."); return; }
    if (cur === nw) { setPwError("Mật khẩu mới không được trùng với mật khẩu hiện tại."); return; }
    setPwError("");
    setLoading(true);
    try {
      const res = await changeUserPassword({ currentPassword: cur, newPassword: nw });
      setCur("");
      setNw("");
      setCf("");
      showToast(res.message || "Đã đổi mật khẩu thành công");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Đổi mật khẩu thất bại";
      setPwError(msg);
    } finally {
      setLoading(false);
    }
  };

  const avatarSrc = user?.avatarUrl || DEFAULT_AVATAR;
  const strength = passwordStrength(nw);
  const strengthLabel = ["Yếu", "Yếu", "Trung bình", "Mạnh", "Rất mạnh"][strength];
  const strengthColor = ["bg-red-500", "bg-red-500", "bg-amber-500", "bg-green-500", "bg-green-600"][strength];

  // Tài khoản Google không có mật khẩu -> ẩn tab đổi mật khẩu
  const isGoogleAccount = user?.authProvider === "GOOGLE";
  const tabs: { id: ProfileTab; label: string; Icon: typeof User }[] = [
    { id: "info", label: "Thông tin cá nhân", Icon: User },
    ...(isGoogleAccount ? [] : [{ id: "password" as const, label: "Đổi mật khẩu", Icon: Lock }]),
  ];

  return (
    <TeacherShell
      activeId="profile"
      userProfile={user ?? undefined}
      searchPlaceholder="Tìm kiếm sinh viên, khóa học, bài tập, kiểm tra..."
      searchValue={topSearch}
      onSearchChange={setTopSearch}
    >
      <h1 className="text-[26px] font-extrabold tracking-tight">Hồ sơ cá nhân</h1>
      <p className="mt-0.5 text-[14px] text-slate-500">Quản lý thông tin tài khoản, ảnh đại diện và bảo mật của bạn</p>

      {/* Lỗi tải hồ sơ: hiện banner + nút thử lại (vẫn giữ dữ liệu cache nếu đã có) */}
      {profileError && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13.5px] text-red-700">
          <AlertCircle className="h-5 w-5 shrink-0 text-red-500" />
          <span className="flex-1">
            Không tải được hồ sơ cá nhân: <span className="font-medium">{profileError}</span>
          </span>
          <button
            onClick={() => void loadProfile()}
            disabled={profileLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-[13px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
          >
            <RotateCw className={`h-3.5 w-3.5 ${profileLoading ? "animate-spin" : ""}`} /> Thử lại
          </button>
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        {/* Cột trái */}
        <div className="min-w-0 space-y-4">
          {!user ? (
            profileLoading ? <ProfileSkeleton /> : null
          ) : (
            <>
              {/* Thẻ hồ sơ tổng quan */}
              <section className="rounded-xl border border-slate-200/70 bg-white p-5">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="relative h-24 w-24 shrink-0">
                    <div className="h-full w-full overflow-hidden rounded-full bg-slate-200 ring-2 ring-slate-100">
                      <Image src={avatarSrc} alt={user.fullName} width={96} height={96} unoptimized className="h-full w-full object-cover" />
                    </div>
                    {avatarUploading && (
                      <span className="absolute inset-0 grid place-items-center rounded-full bg-white/70">
                        <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      disabled={avatarUploading}
                      aria-label="Đổi ảnh đại diện"
                      title="Đổi ảnh đại diện"
                      className="absolute -bottom-1 -right-1 z-10 grid h-8 w-8 place-items-center rounded-full bg-blue-600 text-white shadow-md ring-2 ring-white hover:bg-blue-700 transition active:scale-95 cursor-pointer disabled:opacity-60"
                    >
                      <Camera className="h-4 w-4" />
                    </button>
                  </div>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <b className="text-[19px]">{user.fullName}</b>
                      <span className="whitespace-nowrap rounded-md bg-blue-100/80 px-2 py-0.5 text-[11.5px] font-medium text-blue-600">
                        {roleLabel(user.role)}
                      </span>
                      <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-medium ${user.status === "ACTIVE" ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${user.status === "ACTIVE" ? "bg-green-500" : "bg-red-500"}`} />
                        {user.status === "ACTIVE" ? "Đang hoạt động" : "Đã khóa"}
                      </span>
                    </span>
                    <span className="mt-2 space-y-1 text-[13px] text-slate-500 block">
                      <span className="flex items-center gap-2"><Mail className="h-4 w-4 text-slate-400" /> {user.email}</span>
                      <span className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-slate-400" /> Tham gia: {formatDate(user.createdAt)}</span>
                    </span>
                  </span>
                  <button onClick={() => { setTab("info"); showToast("Chỉnh sửa thông tin ở biểu mẫu bên dưới"); }} className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 px-4 py-2 text-[13px] font-semibold text-blue-600 hover:bg-blue-50">
                    <Pencil className="h-3.5 w-3.5" /> Chỉnh sửa hồ sơ
                  </button>
                </div>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label="Chọn ảnh đại diện"
                  onChange={(e) => void pickAvatar(e.target.files?.[0])} />
              </section>

              {/* Tabs */}
              <section className="rounded-xl border border-slate-200/70 bg-white">
                <div className="flex flex-wrap gap-1 border-b border-slate-100 px-3">
                  {tabs.map((t) => (
                    <button key={t.id} onClick={() => setTab(t.id)} className={`relative flex items-center gap-1.5 px-3.5 pb-3 pt-3.5 text-[13.5px] font-medium ${tab === t.id ? "text-blue-600" : "text-slate-500 hover:text-slate-700"}`}>
                      <t.Icon className="h-4 w-4" /> {t.label}
                      {tab === t.id && <span className="absolute inset-x-2 -bottom-px h-[2.5px] rounded-full bg-blue-600" />}
                    </button>
                  ))}
                </div>

                <div className="p-5">
                  {tab === "info" && (
                    <div>
                      <h2 className="flex items-center gap-2 text-[15.5px] font-bold"><User className="h-5 w-5 text-blue-600" /> Thông tin tài khoản</h2>
                      <p className="mt-1 text-[13px] text-slate-500">Các thông tin được lưu trữ và đồng bộ trực tiếp với hệ thống cơ sở dữ liệu.</p>

                      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_240px]">
                        <div className="space-y-3.5">
                          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                            <div>
                              <label className="mb-1.5 block text-[13px] text-slate-600">Họ và tên <span className="text-red-500">*</span></label>
                              <input value={name} onChange={(e) => setName(e.target.value)} className="h-11 w-full rounded-lg border border-slate-200 px-3.5 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100" />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-[13px] text-slate-600">Email đăng nhập <span className="text-red-500">*</span></label>
                              <span className="relative block">
                                <input value={user.email} disabled className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 pr-10 text-sm text-slate-400 outline-none" />
                                <Lock className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-300" />
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                            <div>
                              <label className="mb-1.5 block text-[13px] text-slate-600">Mã định danh (ID)</label>
                              <input value={`#${user.id}`} disabled className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-400 outline-none" />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-[13px] text-slate-600">Vai trò</label>
                              <input value={roleLabel(user.role)} disabled className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-400 outline-none" />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-[13px] text-slate-600">Trạng thái</label>
                              <input value={user.status === "ACTIVE" ? "Đang hoạt động" : "Đã khóa"} disabled className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-400 outline-none" />
                            </div>
                          </div>

                          <div>
                            <label className="mb-1.5 block text-[13px] text-slate-600">Đường dẫn ảnh đại diện (Avatar URL)</label>
                            <input value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://example.com/avatar.jpg" className="h-11 w-full rounded-lg border border-slate-200 px-3.5 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100" />
                            <p className="mt-1 text-[11.5px] text-slate-400">Tự điền khi bạn tải ảnh lên; cũng có thể dán link ảnh trực tiếp (http/https).</p>
                          </div>

                          {formError && <p className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-600">{formError}</p>}
                          <div className="flex justify-end gap-2 pt-2">
                            <button onClick={resetInfo} disabled={!dirtyInfo || loading} className="rounded-lg border border-slate-200 px-6 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40">Hủy</button>
                            <button onClick={saveInfo} disabled={!dirtyInfo || loading} className="rounded-lg bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40">
                              {loading ? "Đang lưu..." : "Lưu thay đổi"}
                            </button>
                          </div>
                        </div>

                        <div>
                          <p className="mb-1.5 text-[13px] text-slate-600">Ảnh đại diện</p>
                          <button
                            type="button"
                            onClick={() => fileRef.current?.click()}
                            disabled={avatarUploading}
                            className="flex w-full flex-col items-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 transition hover:border-blue-300 hover:bg-blue-50/50 cursor-pointer disabled:cursor-wait disabled:opacity-70"
                          >
                            <div className="relative h-20 w-20">
                              <div className="h-full w-full overflow-hidden rounded-full bg-slate-200 ring-2 ring-slate-100">
                                <Image src={avatarSrc} alt="Ảnh đại diện" width={80} height={80} unoptimized className="h-full w-full object-cover" />
                              </div>
                              <span className="absolute -bottom-0.5 -right-0.5 z-10 grid h-6 w-6 place-items-center rounded-full bg-blue-600 text-white shadow ring-2 ring-white">
                                {avatarUploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Camera className="h-3 w-3" />}
                              </span>
                            </div>
                            <span className="mt-2.5 text-[13px] font-medium text-slate-600">{avatarUploading ? "Đang tải ảnh lên..." : "Chọn ảnh mới"}</span>
                            <span className="mt-0.5 text-[11.5px] text-slate-400">Hỗ trợ: JPG, PNG, WEBP (tối đa 2MB) — lưu ngay khi chọn</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {tab === "password" && !isGoogleAccount && (
                    <div className="mx-auto max-w-[520px]">
                      <h2 className="flex items-center gap-2 text-[15.5px] font-bold"><Lock className="h-5 w-5 text-blue-600" /> Đổi mật khẩu</h2>
                      <p className="mt-1 text-[13px] text-slate-500">Mật khẩu mới phải có 8–64 ký tự, gồm chữ hoa, chữ thường, số và khác mật khẩu hiện tại.</p>

                      <div className="mt-4 space-y-3.5">
                        {([
                          ["Mật khẩu hiện tại", cur, setCur, show.cur, "cur"],
                          ["Mật khẩu mới", nw, setNw, show.nw, "nw"],
                          ["Xác nhận mật khẩu mới", cf, setCf, show.cf, "cf"],
                        ] as const).map(([label, val, set, visible, key]) => (
                          <div key={key}>
                            <label className="mb-1.5 block text-[13px] text-slate-600">{label} *</label>
                            <span className="relative block">
                              <input type={visible ? "text" : "password"} value={val} onChange={(e) => set(e.target.value)} placeholder="••••••••"
                                className="h-11 w-full rounded-lg border border-slate-200 px-3.5 pr-11 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100" />
                              <button onClick={() => setShow((s) => ({ ...s, [key]: !visible }))} aria-label={visible ? "Ẩn" : "Hiện"}
                                className="absolute right-2.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-slate-400 hover:bg-slate-100">
                                {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                              </button>
                            </span>
                          </div>
                        ))}
                        {nw && (
                          <div>
                            <span className="mb-1 block text-[12px] text-slate-500">Độ mạnh: <b>{strengthLabel}</b></span>
                            <span className="flex gap-1">
                              {[0, 1, 2, 3].map((i) => (<span key={i} className={`h-1.5 flex-1 rounded-full ${i < strength ? strengthColor : "bg-slate-100"}`} />))}
                            </span>
                          </div>
                        )}
                        {pwError && <p className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-600">{pwError}</p>}
                        <div className="flex justify-end pt-2">
                          <button onClick={changePassword} disabled={loading} className="rounded-lg bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40">
                            {loading ? "Đang xử lý..." : "Đổi mật khẩu"}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </>
          )}
        </div>

        {/* Cột phải: Thông tin hệ thống thực tế */}
        <div className="min-w-0 space-y-4">
          <section className="rounded-xl border border-slate-200/70 bg-white p-4">
            <h2 className="flex items-center gap-2 text-[15px] font-bold"><ShieldCheck className="h-5 w-5 text-blue-600" /> Thông tin tài khoản</h2>
            {user ? (
              <dl className="mt-3 space-y-2.5 text-[13px]">
                <div className="flex justify-between gap-3"><dt className="text-slate-400">Mã người dùng</dt><dd className="font-semibold text-slate-700">#{user.id}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-400">Vai trò</dt><dd className="font-semibold text-blue-600">{roleLabel(user.role)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-400">Ngày tham gia</dt><dd className="font-medium">{formatDate(user.createdAt)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-400">Trạng thái</dt><dd className={`flex items-center gap-1.5 font-medium ${user.status === "ACTIVE" ? "text-green-600" : "text-red-600"}`}><span className={`h-2 w-2 rounded-full ${user.status === "ACTIVE" ? "bg-green-500" : "bg-red-500"}`} /> {user.status === "ACTIVE" ? "Đang hoạt động" : "Đã khóa"}</dd></div>
              </dl>
            ) : (
              <div className="mt-3 animate-pulse space-y-2.5">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="flex justify-between gap-3">
                    <span className="h-3.5 w-24 rounded bg-slate-100" />
                    <span className="h-3.5 w-28 rounded bg-slate-200" />
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200/70 bg-white p-4">
            <h2 className="flex items-center gap-2 text-[15px] font-bold"><KeyRound className="h-5 w-5 text-blue-600" /> Bảo mật & Đăng nhập</h2>
            <ul className="mt-3 space-y-3 text-[13px]">
              <li className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500"><KeyRound className="h-4 w-4" /></span>
                {isGoogleAccount ? (
                  <span className="flex-1"><b className="block">Đăng nhập bằng Google</b><span className="text-slate-400">Tài khoản này không có mật khẩu riêng; quản lý bảo mật trong tài khoản Google.</span></span>
                ) : (
                  <>
                    <span className="flex-1"><b className="block">Mật khẩu</b><span className="tracking-widest text-slate-400">••••••••</span></span>
                    <button onClick={() => setTab("password")} disabled={!user} className="rounded-lg border border-blue-200 px-3 py-1.5 text-[12px] font-semibold text-blue-600 hover:bg-blue-50 disabled:opacity-40">Đổi mật khẩu</button>
                  </>
                )}
              </li>
            </ul>
          </section>
        </div>
      </div>

      <Toast message={toast} />
    </TeacherShell>
  );
}
