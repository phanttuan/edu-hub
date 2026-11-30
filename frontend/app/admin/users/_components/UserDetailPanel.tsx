"use client";

import Image from "next/image";
import { ShieldCheck } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { fetchAdminUser } from "@/lib/api/admin-api";
import { useI18n } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/keys";
import { adminButtonClass, RoleBadge, StatusBadge } from "../../components/admin-shared";
import { RoleForm, SessionActions, StatusForm } from "./user-forms";

/** Nội dung ngăn kéo chi tiết người dùng: hồ sơ + các thao tác khóa / đổi vai trò / phiên đăng nhập */
export default function UserDetailPanel({
  userId,
  mutationError,
  onReload,
  onSuccess,
  onError,
  onPendingChange,
}: {
  userId: string;
  mutationError: string;
  onReload: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
  onPendingChange: (pending: boolean) => void;
}) {
  const { t, intlLocale } = useI18n();
  const query = useQuery({
    queryKey: queryKeys.admin.user(userId),
    queryFn: ({ signal }) => fetchAdminUser(userId, { signal }),
    // Ngăn kéo quản trị luôn cần trạng thái mới nhất (khóa / vai trò có thể vừa đổi ở nơi khác)
    staleTime: 0,
  });
  const detail = query.data?.id === userId ? query.data : null;
  const actionProps = { onReload, onSuccess, onError, onPendingChange };

  return (
    <>
      {mutationError && (
        <div role="alert" className="rounded-xl bg-danger-soft p-3 text-sm text-danger-hover">
          {mutationError}
        </div>
      )}
      {query.isError ? (
        <div role="alert" className="space-y-2">
          <p>{query.error instanceof Error ? query.error.message : t("admin.common.loadDetailFailed")}</p>
          <button type="button" className={adminButtonClass} onClick={() => void query.refetch()}>
            {t("common.retry")}
          </button>
        </div>
      ) : detail ? (
        <>
          <div className="rounded-2xl border border-brand/20 bg-gradient-to-br from-brand-soft via-white to-white p-5">
            <Image
              src={detail.avatarUrl || "/images/teacher.webp"}
              alt=""
              width={72}
              height={72}
              className="mb-4 h-18 w-18 rounded-2xl object-cover ring-4 ring-white shadow-sm"
            />
            <h3 className="break-words text-xl font-bold tracking-tight text-slate-900">{detail.fullName}</h3>
            <p className="mt-1 break-words text-sm text-slate-500">{detail.email}</p>
          </div>
          <p>
            <RoleBadge role={detail.role} />
          </p>
          <StatusBadge status={detail.status} />
          {detail.status === "LOCKED" && detail.lockReason && (
            <p className="rounded-xl border border-danger/20 bg-danger-soft p-3 text-sm text-danger-hover">
              {t("admin.users.lockReasonVisible", { reason: detail.lockReason })}
            </p>
          )}
          {detail.mustChangePassword && (
            <p className="rounded-xl border border-warning/30 bg-warning-soft p-3 text-sm text-amber-800">
              {t("admin.users.mustChangePwNote")}
            </p>
          )}
          <p className="text-sm text-slate-500">
            {t("admin.common.createdAt", { date: new Date(detail.createdAt).toLocaleString(intlLocale) })}
          </p>
          <p className="text-sm text-slate-500">
            {t("admin.common.updatedAt", { date: new Date(detail.updatedAt).toLocaleString(intlLocale) })}
          </p>
          {detail.role === "ADMIN" ? (
            <div className="flex items-start gap-3 rounded-xl border border-brand/20 bg-brand-soft p-4 text-sm text-brand-hover">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" />
              <p>{t("admin.users.adminReadOnlyNote")}</p>
            </div>
          ) : (
            <>
              <StatusForm key={`${detail.id}:${detail.status}`} detail={detail} {...actionProps} />
              <RoleForm key={`role:${detail.id}:${detail.role}`} detail={detail} {...actionProps} />
              <SessionActions key={`session:${detail.id}:${detail.updatedAt}`} detail={detail} {...actionProps} />
            </>
          )}
        </>
      ) : (
        <p role="status">{t("admin.common.loadingDetail")}</p>
      )}
    </>
  );
}
