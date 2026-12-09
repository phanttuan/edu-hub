"use client";

import { CalendarDays, Mail } from "lucide-react";
import type { CourseMemberDto } from "@/lib/types/course";
import { Button, Dialog } from "@/components/ui";
import { formatDate } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";

export type ViewedMember = CourseMemberDto & { roleKind: "TEACHER" | "STUDENT" };

/** Ảnh đại diện tròn, không có ảnh → hai chữ cái đầu */
export function MemberAvatar({
  member,
  size = "md",
  tone = "slate",
}: {
  member: Pick<CourseMemberDto, "fullName" | "avatarUrl">;
  size?: "md" | "lg";
  tone?: "slate" | "brand";
}) {
  const box = size === "lg" ? "h-24 w-24 text-2xl ring-4 ring-white shadow-md" : "h-9 w-9 text-xs ring-1 ring-slate-200/80";
  return (
    <div className={`shrink-0 overflow-hidden rounded-full bg-slate-200 ${box}`}>
      {member.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- ảnh đại diện từ kho lưu trữ ngoài, kích thước nhỏ
        <img src={member.avatarUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        <div
          aria-hidden
          className={`grid h-full w-full place-items-center font-bold ${tone === "brand" ? "bg-brand-soft text-brand" : "bg-slate-100 text-slate-600"}`}
        >
          {member.fullName.slice(0, 2).toUpperCase()}
        </div>
      )}
    </div>
  );
}

/** Hồ sơ ngắn của một thành viên (bấm vào tên trong danh sách) */
export default function MemberProfileDialog({
  member,
  fallbackJoinedAt,
  onClose,
}: {
  member: ViewedMember | null;
  /** Giáo viên phụ trách không có ngày tham gia → dùng ngày tạo khóa */
  fallbackJoinedAt?: string | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open={!!member}
      onClose={onClose}
      size="sm"
      title={member?.fullName ?? ""}
      footer={
        <Button variant="secondary" size="sm" onClick={onClose}>
          {t("courseDetail.close")}
        </Button>
      }
    >
      {member && (
        <div className="flex flex-col items-center gap-3 text-center">
          <MemberAvatar member={member} size="lg" tone="brand" />
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="inline-flex items-center rounded-md bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">
              {member.roleKind === "TEACHER" ? t("courseDetail.roleTeacher") : t("courseDetail.roleStudent")}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-success-soft px-2 py-0.5 text-xs font-medium text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden />
              {t("courseDetail.statusActive")}
            </span>
          </div>
          <dl className="w-full space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-left text-sm text-slate-600">
            {member.email && (
              <div className="flex items-center gap-2.5">
                <dt>
                  <Mail className="h-4 w-4 shrink-0 text-slate-500" aria-label={t("courseDetail.emailLabel")} />
                </dt>
                <dd className="select-all font-mono text-xs text-slate-700">{member.email}</dd>
              </div>
            )}
            <div className="flex items-center gap-2.5">
              <dt>
                <CalendarDays className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
              </dt>
              <dd className="text-xs text-slate-600">
                {t("courseDetail.joinedPrefix")}{" "}
                <span className="font-medium text-slate-800">
                  {formatDate(member.joinedAt || fallbackJoinedAt, t("courseDetail.dateNotUpdated"))}
                </span>
              </dd>
            </div>
          </dl>
        </div>
      )}
    </Dialog>
  );
}
