"use client";

import { useState } from "react";
import { KeyRound, LoaderCircle, LogOut, UserPlus } from "lucide-react";
import AdminSelect from "../../components/AdminSelect";
import {
  adminButtonClass,
  adminFieldLabelClass,
  adminInputClass,
  roleLabels,
  userStatusLabels,
} from "../../components/admin-shared";
import {
  changeAdminUserRole,
  changeAdminUserStatus,
  createAdminUser,
  forceAdminUserLogout,
  forceAdminUserPasswordReset,
} from "@/lib/api/admin-api";
import type { AdminUser } from "@/lib/types/admin";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useI18n } from "@/lib/i18n";

/** Các biểu mẫu thao tác trên một người dùng (ngăn kéo chi tiết / mời người dùng) — tách từ trang danh sách (NC-C3) */
export type ActionProps = {
  detail: AdminUser;
  onReload: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
  onPendingChange: (pending: boolean) => void;
};

const primaryButtonClass =
  "flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50";

export function InviteForm({
  onPendingChange,
  onDone,
}: {
  onPendingChange: (pending: boolean) => void;
  onDone: (message: string) => void;
}) {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<AdminUser["role"]>("STUDENT");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const trimmedEmail = email.trim();
        const trimmedName = fullName.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
          setError(t("admin.users.emailInvalid"));
          return;
        }
        if (trimmedName.length < 2 || trimmedName.length > 100) {
          setError(t("admin.users.nameLengthErr"));
          return;
        }
        setError("");
        setPending(true);
        onPendingChange(true);
        try {
          await createAdminUser({ email: trimmedEmail, fullName: trimmedName, role });
          onDone(t("admin.users.inviteSuccess", { email: trimmedEmail }));
        } catch (err) {
          setError(err instanceof Error ? err.message : t("admin.users.inviteFailed"));
        } finally {
          setPending(false);
          onPendingChange(false);
        }
      }}
    >
      <p className="text-sm leading-relaxed text-slate-600">
        {t("admin.users.inviteIntro")}
      </p>
      <div>
        <label className={adminFieldLabelClass} htmlFor="invite-email">
          {t("login.emailLabel")}
        </label>
        <input
          id="invite-email"
          type="email"
          className={`${adminInputClass} w-full`}
          value={email}
          maxLength={255}
          disabled={pending}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div>
        <label className={adminFieldLabelClass} htmlFor="invite-name">
          {t("profile.fullName")}
        </label>
        <input
          id="invite-name"
          className={`${adminInputClass} w-full`}
          value={fullName}
          maxLength={100}
          disabled={pending}
          onChange={(e) => setFullName(e.target.value)}
        />
      </div>
      <AdminSelect
        label={t("admin.common.roleLabel")}
        value={role}
        disabled={pending}
        onChange={(value) => setRole(value as AdminUser["role"])}
        options={(["ADMIN", "TEACHER", "STUDENT"] as const).map((value) => ({ value, label: roleLabels[value] }))}
      />
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button className={primaryButtonClass} disabled={pending} type="submit">
        {pending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
        {t("admin.users.sendInviteBtn")}
      </button>
    </form>
  );
}

export function RoleForm({ detail, onReload, onSuccess, onError, onPendingChange }: ActionProps) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const availableRoles = (["ADMIN", "TEACHER", "STUDENT"] as const).filter((value) => value !== detail.role);
  const [role, setRole] = useState<AdminUser["role"]>(availableRoles[0] ?? "STUDENT");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <form
      className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!reason.trim()) {
          setError(t("admin.common.reasonMissingErr"));
          return;
        }
        setError("");
        setPending(true);
        onPendingChange(true);
        try {
          if (
            !(await confirm({
              title: t("admin.users.confirmRoleTitle"),
              message: (
                <>
                  <strong>{detail.fullName}</strong>: {roleLabels[detail.role]} → {roleLabels[role]}.<br />
                  {t("admin.users.confirmRoleHint")}
                </>
              ),
              confirmText: t("admin.users.changeRoleBtn"),
              tone: "warning",
            }))
          )
            return;
          await changeAdminUserRole(detail.id, role, reason.trim());
          onSuccess(t("admin.users.roleChanged"));
          onReload();
        } catch (err) {
          onError(err instanceof Error ? err.message : t("admin.users.changeRoleFailed"));
          onReload();
        } finally {
          setPending(false);
          onPendingChange(false);
        }
      }}
    >
      <p className="text-sm font-bold text-slate-900">{t("admin.users.changeRoleTitle")}</p>
      <AdminSelect
        label={t("admin.users.newRoleLabel")}
        value={role}
        disabled={pending}
        onChange={(value) => setRole(value as AdminUser["role"])}
        options={availableRoles.map((value) => ({ value, label: roleLabels[value] }))}
      />
      <div>
        <label className={adminFieldLabelClass} htmlFor="role-reason">
          {t("admin.common.reasonRequiredLabel")}
        </label>
        <textarea
          id="role-reason"
          className={`${adminInputClass} min-h-20 w-full resize-y`}
          value={reason}
          maxLength={1000}
          disabled={pending}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button className={primaryButtonClass} disabled={pending} type="submit">
        {pending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}
        {t("admin.users.changeRoleBtn")}
      </button>
    </form>
  );
}

export function SessionActions({ detail, onReload, onSuccess, onError, onPendingChange }: ActionProps) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function run(kind: "reset" | "logout") {
    if (!reason.trim()) {
      setError(t("admin.common.reasonMissingErr"));
      return;
    }
    setError("");
    setPending(true);
    onPendingChange(true);
    try {
      const ok = await confirm({
        title: kind === "reset" ? t("admin.users.forceResetTitle") : t("admin.users.forceLogoutTitle"),
        message:
          kind === "reset" ? (
            <>
              {t("admin.users.forceResetConfirmPrefix")}
              <strong>{detail.fullName}</strong>
              {t("admin.users.forceResetConfirmMid", { email: detail.email })}
            </>
          ) : (
            <>
              <strong>{detail.fullName}</strong>
              {t("admin.users.forceLogoutConfirmSuffix")}
            </>
          ),
        confirmText: t("common.confirm"),
        tone: "warning",
      });
      if (!ok) return;
      if (kind === "reset") {
        await forceAdminUserPasswordReset(detail.id, reason.trim());
        onSuccess(t("admin.users.forceResetDone", { email: detail.email }));
      } else {
        const result = await forceAdminUserLogout(detail.id, reason.trim());
        onSuccess(t("admin.users.forceLogoutDone", { count: result.revokedSessions }));
      }
      setReason("");
      onReload();
    } catch (err) {
      onError(err instanceof Error ? err.message : t("admin.users.actionFailed"));
    } finally {
      setPending(false);
      onPendingChange(false);
    }
  }

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
      <p className="text-sm font-bold text-slate-900">{t("admin.users.sessionTitle")}</p>
      <div>
        <label className={adminFieldLabelClass} htmlFor="session-reason">
          {t("admin.users.sessionReasonLabel")}
        </label>
        <textarea
          id="session-reason"
          className={`${adminInputClass} min-h-20 w-full resize-y`}
          value={reason}
          maxLength={1000}
          disabled={pending}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          className={`${adminButtonClass} flex min-h-11 items-center justify-center gap-2`}
          disabled={pending || detail.status === "LOCKED"}
          title={detail.status === "LOCKED" ? t("admin.users.unlockBeforeResetHint") : undefined}
          onClick={() => run("reset")}
        >
          <KeyRound className="h-4 w-4" />
          {t("admin.users.forceResetBtn")}
        </button>
        <button
          type="button"
          className={`${adminButtonClass} flex min-h-11 items-center justify-center gap-2`}
          disabled={pending}
          onClick={() => run("logout")}
        >
          <LogOut className="h-4 w-4" />
          {t("admin.users.forceLogoutBtn")}
        </button>
      </div>
    </div>
  );
}

export function StatusForm({
  detail,
  onReload,
  onSuccess,
  onError,
  onPendingChange,
}: ActionProps) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [status, setStatus] = useState<AdminUser["status"]>(
    detail.status === "ACTIVE" ? "LOCKED" : "ACTIVE",
  );
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  return (
    <form
      className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!reason.trim()) {
          setError(t("admin.common.reasonMissingErr"));
          return;
        }
        setPending(true);
        onPendingChange(true);
        setError("");
        try {
          if (
            !(await confirm({
              title: t("admin.common.confirmStatusTitle"),
              message: (
                <>
                  <strong className="whitespace-nowrap">{detail.fullName}</strong> → {userStatusLabels[status]}
                  <span className="block break-all text-[13px] text-slate-500">{detail.email}</span>
                  <span className="mt-2 block">{t("admin.common.reasonPrefix", { reason: reason.trim() })}</span>
                </>
              ),
              confirmText: t("common.confirm"),
              tone: "warning",
            }))
          )
            return;
          await changeAdminUserStatus(detail.id, status, reason.trim());
          onSuccess(t("admin.common.statusUpdated"));
          onReload();
        } catch (e) {
          onError(e instanceof Error ? e.message : t("admin.common.updateFailed"));
          onReload();
        } finally {
          setPending(false);
          onPendingChange(false);
        }
      }}
    >
      <div>
        <p className="mb-1 text-sm font-bold text-slate-900">
          {t("admin.common.manageStatusTitle")}
        </p>
        <p className="mb-4 text-xs leading-relaxed text-slate-500">
          {t("admin.common.manageStatusHint")}
        </p>
        <AdminSelect
          label={t("admin.common.newStatusLabel")}
          value={status}
          disabled={pending}
          onChange={(value) => setStatus(value as AdminUser["status"])}
          options={[{ value: status, label: userStatusLabels[status] }]}
        />
      </div>
      <div>
        <label className={adminFieldLabelClass} htmlFor="admin-reason">
          {status === "LOCKED" ? t("admin.users.lockReasonNotice") : t("admin.common.reasonRequiredLabel")}
        </label>
        <textarea
          id="admin-reason"
          className={`${adminInputClass} min-h-28 w-full resize-y`}
          placeholder={t("admin.common.reasonPlaceholder")}
          value={reason}
          maxLength={500}
          required
          disabled={pending}
          aria-describedby={error ? "status-error" : undefined}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
      {error && (
        <p id="status-error" role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-white shadow-md shadow-brand/20 transition hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
        disabled={pending}
        type="submit"
      >
        {pending ? (
          <>
            <LoaderCircle className="h-4 w-4 animate-spin" />
            {t("common.processing")}
          </>
        ) : (
          t("admin.common.confirmChangeBtn")
        )}
      </button>
    </form>
  );
}
