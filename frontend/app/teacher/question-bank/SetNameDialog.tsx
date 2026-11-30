"use client";

import { useId, useState } from "react";
import { Button, Dialog } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { QuestionSetDto } from "@/lib/types/quiz";

/** Hộp tạo bộ câu hỏi mới / đổi tên bộ — `onSubmit` ném lỗi thì hiện thông báo tại chỗ, hộp vẫn mở */
export default function SetNameDialog({
  mode,
  set,
  onClose,
  onSubmit,
}: {
  mode: "create" | "rename";
  set?: QuestionSetDto;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const formId = useId();
  const [name, setName] = useState(set?.name ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("questionBank.errEmptySetName"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSubmit(trimmed);
    } catch (err) {
      setError((err instanceof Error && err.message.trim()) || t("questionBank.errSaveSet"));
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!saving}
      size="sm"
      title={mode === "create" ? t("questionBank.createSetTitle") : t("questionBank.renameSetModalTitle")}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {mode === "create" ? t("questionBank.createSetBtn") : t("questionBank.saveNameBtn")}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        className="space-y-4"
      >
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">{t("questionBank.setNameLabel")}</span>
          <input
            data-autofocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={255}
            aria-invalid={!!error}
            placeholder={t("questionBank.setNamePlaceholder")}
            className="h-10 w-full rounded-lg border border-slate-300 px-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-brand-soft"
          />
        </label>
        {error && (
          <p role="alert" className="rounded-lg border border-red-200 bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
