"use client";

import type { ReactNode } from "react";
import { Eye, FilePen } from "lucide-react";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { SubmitError, type SaveMode } from "./editor-shared";

/**
 * Thanh nút cuối form soạn thảo: nút chính (submit), nút phụ (lưu nháp / công bố), Hủy, kèm lỗi lưu và phần phụ
 * (vd. tiến độ tải tệp).
 */
export default function FormFooter({
  saving,
  submitError,
  primaryLabel,
  primaryMode,
  secondary,
  disabled = false,
  onCancel,
  children,
}: {
  saving: SaveMode | null;
  submitError: string;
  primaryLabel: string;
  /** Chế độ lưu của nút chính — để hiện vòng quay đúng nút */
  primaryMode: SaveMode;
  secondary?: { mode: SaveMode; label: string; title?: string; publish?: boolean; onClick: () => void };
  disabled?: boolean;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-center gap-2.5 border-t border-slate-200 bg-slate-50/70 px-6 py-4">
      <SubmitError message={submitError} />
      <Button type="submit" size="lg" disabled={!!saving || disabled} loading={saving === primaryMode}>
        {primaryLabel}
      </Button>
      {secondary && (
        <Button
          variant="secondary"
          size="lg"
          disabled={!!saving || disabled}
          loading={saving === secondary.mode}
          icon={secondary.publish ? Eye : FilePen}
          onClick={secondary.onClick}
          title={secondary.title}
        >
          {secondary.label}
        </Button>
      )}
      <Button variant="ghost" size="lg" disabled={!!saving} onClick={onCancel}>
        {t("lessonEditor.cancel")}
      </Button>
      {children}
    </div>
  );
}
