"use client";

import { CheckCircle2 } from "lucide-react";
import { Button, Dialog } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/** Hộp thoại "Đăng ký thành công" — NC-C2: dùng Dialog chung (giữ tiêu điểm, Esc, aria-modal) */
export default function RegisterSuccessDialog({
  open,
  email,
  role,
  onContinue,
}: {
  open: boolean;
  email: string;
  role: "TEACHER" | "STUDENT";
  onContinue: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open={open}
      onClose={onContinue}
      size="md"
      title={
        <span className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-success-soft text-emerald-600">
            <CheckCircle2 className="h-6 w-6" aria-hidden />
          </span>
          {t("register.successHeading")}
        </span>
      }
      footer={
        <Button className="w-full" data-autofocus onClick={onContinue}>
          {t("register.continueExplore")}
        </Button>
      }
    >
      <div className="space-y-1 text-sm leading-relaxed text-slate-600">
        <p className="break-words">
          {t("register.successAccountPrefix")}
          <strong className="break-all font-semibold text-slate-900">{email}</strong>
        </p>
        <p>
          {t("register.successRolePrefix")}
          <span className="font-semibold text-brand">{role === "TEACHER" ? t("roles.TEACHER") : t("roles.STUDENT")}</span>
          {t("register.successRoleSuffix")}
        </p>
      </div>
    </Dialog>
  );
}
