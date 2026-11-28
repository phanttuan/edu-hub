"use client";

import Link from "next/link";
import { Eye } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export default function ReadOnlyBanner({ areaLabel }: { areaLabel: string }) {
  const { t } = useI18n();

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-[13px] text-amber-900"
    >
      <span className="inline-flex items-center gap-1.5 font-semibold">
        <Eye className="h-4 w-4" aria-hidden />
        {t("readOnly.title")}
      </span>
      <span>{t("readOnly.desc", { area: areaLabel })}</span>
      <Link href="/admin" className="font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-950">
        {t("readOnly.backAdmin")}
      </Link>
    </div>
  );
}
