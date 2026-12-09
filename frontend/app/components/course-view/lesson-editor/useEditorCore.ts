"use client";

import { useCallback, useEffect, useState } from "react";
import { defaultDueAtLocal, defaultOpenAtLocal, type FieldErrors, type SaveMode } from "./editor-shared";

/**
 * Trạng thái dùng chung của trình soạn thảo (học liệu / bài tập / đề kiểm tra): tên, chủ đề, mô tả, khung giờ,
 * hiển thị, lỗi từng ô, trạng thái lưu và cờ "có thay đổi chưa lưu" (chặn rời trang).
 */
export function useEditorCore(sectionId?: string) {
  const [moduleId, setModuleId] = useState(sectionId ?? "");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [visible, setVisible] = useState(true);
  const [openAt, setOpenAt] = useState<string>(() => defaultOpenAtLocal());
  const [dueAt, setDueAt] = useState<string>(() => defaultDueAtLocal());
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState<null | SaveMode>(null);
  const [submitError, setSubmitError] = useState("");
  const [dirty, setDirty] = useState(false);

  const markDirty = useCallback(() => setDirty(true), []);
  /** Xóa lỗi của một ô khi người dùng sửa ô đó */
  const clearError = useCallback((...keys: string[]) => {
    setErrors((prev) => {
      const next = { ...prev };
      for (const key of keys) next[key] = "";
      return next;
    });
  }, []);

  // Có thay đổi chưa lưu → trình duyệt hỏi lại khi đóng tab / tải lại trang
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  return {
    moduleId,
    setModuleId,
    title,
    setTitle,
    description,
    setDescription,
    visible,
    setVisible,
    openAt,
    setOpenAt,
    dueAt,
    setDueAt,
    errors,
    setErrors,
    clearError,
    saving,
    setSaving,
    submitError,
    setSubmitError,
    dirty,
    setDirty,
    markDirty,
  };
}

export type EditorCore = ReturnType<typeof useEditorCore>;
