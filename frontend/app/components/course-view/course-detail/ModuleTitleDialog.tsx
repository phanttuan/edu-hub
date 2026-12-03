"use client";

import { useId, useState } from "react";
import type { ModuleDto } from "@/lib/types/learning-content";
import { createModule, updateModule } from "@/lib/api/learning-content-api";
import { Button, Dialog } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { useI18n } from "@/lib/i18n";

/** Hộp thoại thêm chủ đề / đổi tên chủ đề (dùng `Dialog` chung — NC-C2) */
export default function ModuleTitleDialog({
  courseId,
  open,
  editing,
  onClose,
  onSaved,
}: {
  courseId: string;
  open: boolean;
  /** Chủ đề đang đổi tên; null → thêm mới */
  editing: ModuleDto | null;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  const inputId = useId();
  const [title, setTitle] = useState(editing?.title ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const value = title.trim();
    if (!value) {
      toast.warning(t("courseDetail.errTopicTitleRequired"));
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateModule(editing.id, value);
        toast.success(t("courseDetail.toastTopicUpdated"));
      } else {
        await createModule(courseId, value);
        toast.success(t("courseDetail.toastTopicCreated"));
      }
      onClose();
      await onSaved();
    } catch (err) {
      toast.error((err as Error)?.message || (editing ? t("courseDetail.errTopicUpdate") : t("courseDetail.errTopicCreate")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={!saving}
      size="sm"
      title={editing ? t("courseDetail.renameTopicTitle") : t("courseDetail.addNewTopicTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            {t("courseDetail.cancel")}
          </Button>
          <Button type="submit" form={`${inputId}-form`} loading={saving}>
            {t("courseDetail.save")}
          </Button>
        </>
      }
    >
      <form
        id={`${inputId}-form`}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label htmlFor={inputId} className="mb-1.5 block text-xs font-semibold text-slate-700">
          {t("courseDetail.topicNameLabel")}
        </label>
        <input
          id={inputId}
          type="text"
          data-autofocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t("courseDetail.topicNamePlaceholder")}
          className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-brand focus:ring-3 focus:ring-brand/15"
        />
      </form>
    </Dialog>
  );
}
