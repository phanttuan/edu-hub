"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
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
import StudentShell, { Toast } from "../components/StudentShell";
import Modal from "../../teacher/components/Modal";
import { fetchUserProfile, updateUserProfile, changeUserPassword, uploadUserAvatar } from "@/lib/api/user-api";
import type { UserProfile } from "@/lib/types/user";

/** Ảnh mặc định khi tài khoản chưa có ảnh đại diện */
const DEFAULT_AVATAR = "/images/student.webp";
const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];
const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

/** Chính sách mật khẩu — khớp backend (register.dto.ts / change-password.dto.ts) */
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 64;
const PASSWORD_PATTERN = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/;
const PASSWORD_POLICY_MESSAGE = "Mật khẩu mới phải có 8–64 ký tự, gồm chữ hoa, chữ thường và số.";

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
  return role === "STUDENT" ? "Sinh viên" : role === "TEACHER" ? "Giáo viên" : "Quản trị viên";
}

/** Khung xương hiển thị trong lúc chờ API /users/me — không hiện dữ liệu mẫu */
function ProfileSkeleton() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Đang tải hồ sơ">
      <section className="rounded-2xl border border-blue-100/70 bg-gradient-to-r from-blue-50 via-sky-50 to-blue-100 p-5">
        <div className="flex flex-wrap items-center gap-4">
          <div className="h-24 w-24 shrink-0 rounded-full bg-white/80" />
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="h-5 w-48 rounded bg-white/80" />
            <div className="h-3.5 w-56 rounded bg-white/60" />
            <div className="h-3.5 w-40 rounded bg-white/60" />
          </div>
        </div>
      </section>
      <section className="rounded-xl border border-slate-200/70 bg-white p-5">
        <div className="h-4 w-40 rounded bg-slate-200" />
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="h-16 rounded-lg bg-slate-100" />
          <div className="h-16 rounded-lg bg-slate-100" />
          <div className="h-16 rounded-lg bg-slate-100" />
          <div className="h-16 rounded-lg bg-slate-100" />
        </div>
      </section>
    </div>
  );
}

export default function StudentProfilePage() {
  const [topSearch, setTopSearch] = useState("");
  // Dữ liệu người dùng từ CSDL — null cho tới khi API trả về (không hiện dữ liệu mẫu)
  const [user, setUser] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState("");

  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftAvatarUrl, setDraftAvatarUrl] = useState("");
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState({ cur: "", nw: "", cf: "" });
  const [showPw, setShowPw] = useState({ cur: false, nw: false, cf: false });
  const [pwError, setPwError] = useState("");
  const [toast, setToast] = useState("");
  const [loading, setLoading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const showToast = (m: string) => {
    setToast(m);
    window.setTimeout(() => setToast(""), 2500);
  };

  /** Đồng bộ hồ sơ mới vào state, form và các trang khác (StudentShell) */
  const applyProfile = useCallback((profile: UserProfile) => {
    setUser(profile);
    setDraftName(profile.fullName);
    setDraftAvatarUrl(profile.avatarUrl ?? "");
    // Lưu lại thông tin hiển thị: Navbar trang chủ và lần tải trang sau đọc tên / ảnh mới từ đây
    try {
      const raw = localStorage.getItem("user");
      const existing = raw ? JSON.parse(raw) : {};
      localStorage.setItem("user", JSON.stringify({ ...existing, ...profile }));
    } catch {}
    window.dispatchEvent(new CustomEvent("user-profile-updated", { detail: profile }));
  }, []);

  /** Nút "Thử lại" trên banner lỗi */
  const loadProfile = useCallback(async () => {
    setProfileLoading(true);
    setProfileError("");
    try {
      const u = await fetchUserProfile();
      setUser(u);
      setDraftName(u.fullName);
      setDraftAvatarUrl(u.avatarUrl ?? "");
    } catch (err: unknown) {
      setProfileError(err instanceof Error ? err.message : "Không tải được hồ sơ cá nhân");
    } finally {
      setProfileLoading(false);
    }
  }, []);

  // Tải hồ sơ lần đầu từ API /users/me
  useEffect(() => {
    let active = true;
    fetchUserProfile()
      .then((u) => {
        if (!active) return;
        setUser(u);
        setDraftName(u.fullName);
        setDraftAvatarUrl(u.avatarUrl ?? "");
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
  }, []);

  const saveEdit = async () => {
    if (!user) return;
    if (!draftName.trim()) { showToast("Họ và tên không được để trống"); return; }
    if (draftName.trim().length < 2) { showToast("Họ và tên ít nhất 2 ký tự"); return; }
    setLoading(true);
    try {
      const updated = await updateUserProfile({
        fullName: draftName.trim(),
        avatarUrl: draftAvatarUrl.trim() || null,
      });
      applyProfile(updated);
      setEditing(false);
      showToast("Đã cập nhật thông tin thành công");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể lưu thay đổi";
      showToast(msg);
    } finally {
      setLoading(false);
    }
  };

  /** Lưu ảnh đại diện bằng đường dẫn dán vào ô URL */
  const saveAvatarOnly = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const updated = await updateUserProfile({
        fullName: user.fullName,
        avatarUrl: draftAvatarUrl.trim() || null,
      });
      applyProfile(updated);
      setAvatarModalOpen(false);
      showToast("Đã cập nhật ảnh đại diện thành công");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể lưu ảnh đại diện";
      showToast(msg);
    } finally {
      setLoading(false);
    }
  };

  // Chọn tệp từ máy → tải thẳng lên Cloudinary qua POST /users/me/avatar và lưu ngay (không chỉ xem trước)
  const pickAvatar = async (f: File | undefined) => {
    if (!f) return;
    if (!AVATAR_TYPES.includes(f.type)) { showToast("Chỉ chấp nhận ảnh JPG, PNG, WEBP"); return; }
    if (f.size > AVATAR_MAX_BYTES) { showToast("Ảnh tối đa 2MB"); return; }
    setAvatarUploading(true);
    try {
      const updated = await uploadUserAvatar(f);
      applyProfile(updated);
      setAvatarModalOpen(false);
      showToast("Đã cập nhật ảnh đại diện thành công");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Không tải được ảnh đại diện");
    } finally {
      setAvatarUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const changePassword = async () => {
    if (!pw.cur) { setPwError("Vui lòng nhập mật khẩu hiện tại."); return; }
    if (pw.nw.length < PASSWORD_MIN_LENGTH || pw.nw.length > PASSWORD_MAX_LENGTH || !PASSWORD_PATTERN.test(pw.nw)) {
      setPwError(PASSWORD_POLICY_MESSAGE);
      return;
    }
    if (pw.nw !== pw.cf) { setPwError("Xác nhận mật khẩu chưa khớp."); return; }
    if (pw.cur === pw.nw) { setPwError("Mật khẩu mới không được trùng với mật khẩu hiện tại."); return; }
    setPwError("");
    setLoading(true);
    try {
      const res = await changeUserPassword({ currentPassword: pw.cur, newPassword: pw.nw });
      setPw({ cur: "", nw: "", cf: "" });
      setPwOpen(false);
      showToast(res.message || "Đã đổi mật khẩu thành công");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Đổi mật khẩu thất bại";
      setPwError(msg);
    } finally {
      setLoading(false);
    }
  };

  const avatarSrc = user?.avatarUrl || DEFAULT_AVATAR;
  const modalAvatarSrc = draftAvatarUrl.trim() || user?.avatarUrl || DEFAULT_AVATAR;
  const isGoogleAccount = user?.authProvider === "GOOGLE";

  return (
    <StudentShell
      activeId="profile"
      userProfile={user ?? undefined}
      searchPlaceholder="Tìm kiếm khóa học, bài giảng, tài liệu, bài tập..."
      searchValue={topSearch}
      onSearchChange={setTopSearch}
    >
      <h1 className="text-[26px] font-extrabold tracking-tight">Hồ sơ cá nhân</h1>
      <p className="mt-0.5 text-[14px] text-slate-500">Quản lý thông tin tài khoản sinh viên và bảo mật</p>

      {/* Lỗi tải hồ sơ: banner + nút thử lại thay vì màn hình trống */}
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
        <div className="min-w-0 space-y-4">
          {!user ? (
            profileLoading ? <ProfileSkeleton /> : null
          ) : (
            <>
              {/* Cover / Header */}
              <section className="relative overflow-hidden rounded-2xl border border-blue-100/70 bg-gradient-to-r from-blue-50 via-sky-50 to-blue-100 p-5">
                <div className="relative flex flex-wrap items-center gap-4">
                  <div className="relative h-24 w-24 shrink-0">
                    <div className="h-full w-full overflow-hidden rounded-full bg-white ring-4 ring-white/70">
                      <Image src={avatarSrc} alt={user.fullName} width={96} height={96} unoptimized className="h-full w-full object-cover" />
                    </div>
                    {avatarUploading && (
                      <span className="absolute inset-0 grid place-items-center rounded-full bg-white/70">
                        <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDraftAvatarUrl(user.avatarUrl ?? "");
                        setAvatarModalOpen(true);
                      }}
                      disabled={avatarUploading}
                      aria-label="Đổi ảnh đại diện"
                      title="Đổi ảnh đại diện"
                      className="absolute -bottom-1 -right-1 z-10 grid h-8 w-8 place-items-center rounded-full bg-blue-600 text-white shadow-md ring-2 ring-white hover:bg-blue-700 transition active:scale-95 cursor-pointer disabled:opacity-60"
                    >
                      <Camera className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[19px] font-extrabold">{user.fullName}</p>
                      <span className="rounded-md bg-blue-600/10 px-2 py-0.5 text-[11.5px] font-medium text-blue-600">
                        {roleLabel(user.role)}
                      </span>
                      <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-medium ${user.status === "ACTIVE" ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${user.status === "ACTIVE" ? "bg-green-500" : "bg-red-500"}`} />
                        {user.status === "ACTIVE" ? "Đang hoạt động" : "Đã khóa"}
                      </span>
                    </div>
                    <p className="mt-1 text-[13px] text-slate-500 flex items-center gap-2">
                      <Mail className="h-4 w-4 text-slate-400" /> {user.email}
                    </p>
                    <p className="text-[12.5px] text-slate-500 flex items-center gap-2 mt-0.5">
                      <CalendarDays className="h-4 w-4 text-slate-400" /> Ngày tham gia: {formatDate(user.createdAt)}
                    </p>
                  </div>
                </div>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label="Chọn ảnh"
                  onChange={(e) => void pickAvatar(e.target.files?.[0])} />
              </section>

              {/* Chi tiết tài khoản */}
              <section className="rounded-xl border border-slate-200/70 bg-white p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="text-[16px] font-bold text-slate-800 flex items-center gap-2">
                      <User className="h-5 w-5 text-blue-600" /> Thông tin tài khoản
                    </h2>
                    <p className="text-[13px] text-slate-500 mt-0.5">Dữ liệu được quản lý và bảo mật bởi hệ thống EduHub</p>
                  </div>
                  {!editing && (
                    <button onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-1.5 text-[12.5px] font-semibold text-blue-600 hover:bg-blue-100">
                      <Pencil className="h-3.5 w-3.5" /> Chỉnh sửa
                    </button>
                  )}
                </div>

                {editing ? (
                  <div className="space-y-4 max-w-lg">
                    <div>
                      <label className="block text-[13px] font-medium text-slate-700">Họ và tên *</label>
                      <input
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        className="mt-1 h-11 w-full rounded-lg border border-slate-200 px-3.5 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium text-slate-700">Đường dẫn ảnh đại diện (Avatar URL)</label>
                      <input
                        value={draftAvatarUrl}
                        onChange={(e) => setDraftAvatarUrl(e.target.value)}
                        placeholder="https://... link ảnh trực tiếp"
                        className="mt-1 h-11 w-full rounded-lg border border-slate-200 px-3.5 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                      />
                      <p className="mt-1 text-[11.5px] text-slate-400">Dán link ảnh trực tiếp (JPG, PNG, WebP), hoặc bấm biểu tượng máy ảnh để tải ảnh từ máy</p>
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        onClick={() => {
                          setDraftName(user.fullName);
                          setDraftAvatarUrl(user.avatarUrl ?? "");
                          setEditing(false);
                        }}
                        disabled={loading}
                        className="rounded-lg border border-slate-200 px-5 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                      >
                        Hủy
                      </button>
                      <button
                        onClick={saveEdit}
                        disabled={loading}
                        className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
                      >
                        {loading ? "Đang lưu..." : "Lưu thay đổi"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
                    <div className="rounded-lg bg-slate-50 p-3.5">
                      <dt className="text-slate-400">Họ và tên</dt>
                      <dd className="mt-1 font-semibold text-slate-800 text-[14px]">{user.fullName}</dd>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3.5">
                      <dt className="text-slate-400">Email đăng nhập</dt>
                      <dd className="mt-1 font-semibold text-slate-800 text-[14px] flex items-center gap-2">
                        {user.email} <Lock className="h-3.5 w-3.5 text-slate-400" />
                      </dd>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3.5">
                      <dt className="text-slate-400">Mã định danh (ID)</dt>
                      <dd className="mt-1 font-semibold text-slate-800 text-[14px]">#{user.id}</dd>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3.5">
                      <dt className="text-slate-400">Vai trò</dt>
                      <dd className="mt-1 font-semibold text-blue-600 text-[14px]">{roleLabel(user.role)}</dd>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3.5 sm:col-span-2">
                      <dt className="text-slate-400">Đường dẫn ảnh đại diện</dt>
                      <dd className="mt-1 font-semibold text-slate-800 text-[13px] truncate">
                        {user.avatarUrl ? (
                          <a href={user.avatarUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
                            {user.avatarUrl}
                          </a>
                        ) : (
                          <span className="text-slate-400 italic">Mặc định hệ thống</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                )}
              </section>
            </>
          )}
        </div>

        {/* Cột phải */}
        <div className="min-w-0 space-y-4">
          <section className="rounded-xl border border-slate-200/70 bg-white p-4">
            <h2 className="text-[15px] font-bold flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-blue-600" /> Bảo mật tài khoản</h2>
            <ul className="mt-3 space-y-3 text-[13px]">
              <li className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-3.5 py-3">
                <KeyRound className="h-4 w-4 text-slate-400" />
                {isGoogleAccount ? (
                  // Tài khoản Google không có mật khẩu -> không hiện nút đổi mật khẩu
                  <span className="flex-1"><b className="block">Đăng nhập bằng Google</b><span className="text-[12px] text-slate-400">Tài khoản này không có mật khẩu riêng; quản lý bảo mật trong tài khoản Google.</span></span>
                ) : (
                  <>
                    <span className="flex-1"><b className="block">Mật khẩu</b><span className="text-[12px] text-slate-400 tracking-widest">••••••••</span></span>
                    <button onClick={() => { setPwError(""); setPwOpen(true); }} disabled={!user} className="rounded-lg border border-blue-200 px-3.5 py-1.5 text-[12.5px] font-semibold text-blue-600 hover:bg-blue-50 disabled:opacity-40">Đổi mật khẩu</button>
                  </>
                )}
              </li>
            </ul>
          </section>
        </div>
      </div>

      <Modal open={pwOpen} onClose={() => setPwOpen(false)} title="Đổi mật khẩu tài khoản" widthClass="max-w-[420px]">
        <div className="space-y-3">
          <p className="text-[12.5px] text-slate-500">Mật khẩu mới phải có 8–64 ký tự, gồm chữ hoa, chữ thường, số và khác mật khẩu hiện tại.</p>
          {([
            ["Mật khẩu hiện tại", "cur"],
            ["Mật khẩu mới", "nw"],
            ["Xác nhận mật khẩu mới", "cf"],
          ] as const).map(([label, key]) => (
            <div key={key}>
              <label className="block text-[13px] font-medium text-slate-600 mb-1">{label} *</label>
              <span className="relative block">
                <input
                  type={showPw[key] ? "text" : "password"}
                  value={pw[key]}
                  onChange={(e) => setPw((p) => ({ ...p, [key]: e.target.value }))}
                  placeholder="••••••••"
                  className="h-11 w-full rounded-lg border border-slate-200 px-3.5 pr-11 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((s) => ({ ...s, [key]: !s[key] }))}
                  aria-label={showPw[key] ? "Ẩn" : "Hiện"}
                  className="absolute right-2.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-slate-400 hover:bg-slate-100"
                >
                  {showPw[key] ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </span>
            </div>
          ))}
          {pwError && <p className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-600">{pwError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button onClick={() => setPwOpen(false)} disabled={loading} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-100 disabled:opacity-40">Hủy</button>
            <button onClick={changePassword} disabled={loading} className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40">
              {loading ? "Đang xử lý..." : "Đổi mật khẩu"}
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={avatarModalOpen} onClose={() => !avatarUploading && setAvatarModalOpen(false)} title="Cập nhật ảnh đại diện" widthClass="max-w-[440px]">
        <div className="space-y-4">
          <div className="flex flex-col items-center">
            <div className="relative h-24 w-24">
              <div className="h-full w-full overflow-hidden rounded-full bg-slate-200 ring-4 ring-blue-50">
                <Image src={modalAvatarSrc} alt="Xem trước" width={96} height={96} unoptimized className="h-full w-full object-cover" />
              </div>
              {avatarUploading && (
                <span className="absolute inset-0 grid place-items-center rounded-full bg-white/70">
                  <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                </span>
              )}
            </div>
            <p className="mt-2 text-[12.5px] text-slate-500">Xem trước ảnh đại diện</p>
          </div>

          {/* Cách 1: tải ảnh từ máy — lưu ngay khi chọn */}
          <div className="rounded-lg border border-dashed border-blue-200 bg-blue-50/50 p-3.5 text-center">
            <p className="text-[12.5px] font-medium text-slate-700 mb-2">Tải ảnh từ máy (JPG, PNG, WEBP · tối đa 2MB)</p>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={avatarUploading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {avatarUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
              {avatarUploading ? "Đang tải lên..." : "Chọn tệp và lưu ngay"}
            </button>
          </div>

          {/* Cách 2: dán đường dẫn ảnh */}
          <div>
            <label className="block text-[13px] font-medium text-slate-700 mb-1">
              Hoặc dán đường dẫn ảnh (Avatar URL)
            </label>
            <input
              type="url"
              value={draftAvatarUrl}
              onChange={(e) => setDraftAvatarUrl(e.target.value)}
              placeholder="https://... link ảnh trực tiếp"
              className="h-11 w-full rounded-lg border border-slate-200 px-3.5 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
            />
            <p className="mt-1 text-[11.5px] text-slate-400">
              Link ảnh trực tiếp (JPG, PNG, WebP) — bấm &quot;Lưu đường dẫn&quot; để áp dụng
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setDraftAvatarUrl(user?.avatarUrl ?? "");
                setAvatarModalOpen(false);
              }}
              disabled={loading || avatarUploading}
              className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-100 disabled:opacity-40"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={saveAvatarOnly}
              disabled={loading || avatarUploading || draftAvatarUrl.trim() === (user?.avatarUrl ?? "")}
              className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
            >
              {loading ? "Đang lưu..." : "Lưu đường dẫn"}
            </button>
          </div>
        </div>
      </Modal>

      <Toast message={toast} />
    </StudentShell>
  );
}
