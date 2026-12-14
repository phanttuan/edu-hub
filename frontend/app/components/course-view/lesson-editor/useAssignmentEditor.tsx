"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createAssignment, fetchAssignmentDetail, formatAssignmentApiError, publishAssignment, updateAssignment } from "@/lib/api/assignment-api";
import { ApiError } from "@/lib/api/http-client";
import { uploadContentImage } from "@/lib/api/learning-content-api";
import { resolvePendingImages } from "@/lib/editor/pending-images";
import { useConfirm } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { translate, useI18n } from "@/lib/i18n";
import { toDatetimeLocalValue, type FieldErrors, type SaveMode } from "./editor-shared";
import type { EditorCore } from "./useEditorCore";

/**
 * Soạn bài tập: tải bài tập đang sửa, kiểm tra dữ liệu, tạo / cập nhật (hỏi quy đổi điểm khi đổi thang điểm của
 * bài đã chấm), công bố ngay hoặc lưu nháp.
 */
export function useAssignmentEditor(
  core: EditorCore,
  opts: { courseId: string; assignmentId?: string; coursePath: string; fallbackModuleId: string },
) {
  const { courseId, assignmentId, coursePath } = opts;
  const { t } = useI18n();
  const router = useRouter();
  const confirm = useConfirm();
  const [maxScore, setMaxScore] = useState("10");
  const [allowTextSubmission, setAllowTextSubmission] = useState(true);
  const [allowFileSubmission, setAllowFileSubmission] = useState(true);
  const [allowLateSubmission, setAllowLateSubmission] = useState(false);
  const [cutoffAt, setCutoffAt] = useState("");
  const [manualGradeRelease, setManualGradeRelease] = useState(false);
  const [status, setStatus] = useState<"DRAFT" | "PUBLISHED" | "CLOSED" | null>(null);
  const [loadError, setLoadError] = useState("");

  const { setModuleId, setTitle, setDescription, setOpenAt, setDueAt, setVisible } = core;
  useEffect(() => {
    if (!assignmentId) return;
    let active = true;
    fetchAssignmentDetail(courseId, assignmentId)
      .then((a) => {
        if (!active) return;
        setModuleId(a.moduleId);
        setTitle(a.title);
        setDescription(a.description ?? "");
        setMaxScore(String(Number(a.maxScore) || a.maxScore));
        setOpenAt(toDatetimeLocalValue(a.openAt));
        setDueAt(toDatetimeLocalValue(a.dueAt));
        setAllowTextSubmission(a.allowTextSubmission ?? true);
        setAllowFileSubmission(a.allowFileSubmission ?? true);
        setAllowLateSubmission(a.allowLateSubmission ?? false);
        setCutoffAt(a.cutoffAt ? toDatetimeLocalValue(a.cutoffAt) : "");
        setManualGradeRelease(a.manualGradeRelease ?? false);
        setStatus(a.status);
        setVisible(a.status === "PUBLISHED");
      })
      .catch((err) => active && setLoadError((err as Error)?.message || translate("lessonEditor.errLoadAssign")));
    return () => {
      active = false;
    };
  }, [courseId, assignmentId, setModuleId, setTitle, setDescription, setOpenAt, setDueAt, setVisible]);

  const validate = (): FieldErrors => {
    const next: FieldErrors = {};
    const title = core.title.trim();
    if (!title) next.title = t("lessonEditor.errAssignTitleRequired");
    else if (title.length > 255) next.title = t("lessonEditor.errAssignTitleMax");

    const parsedScore = Number(maxScore.trim());
    if (!Number.isFinite(parsedScore) || parsedScore < 0.01) next.maxScore = t("lessonEditor.errMaxScoreMin");

    const openDate = new Date(core.openAt);
    const dueDate = new Date(core.dueAt);
    if (Number.isNaN(openDate.getTime())) next.openAt = t("lessonEditor.errOpenAtRequired");
    if (Number.isNaN(dueDate.getTime())) next.dueAt = t("lessonEditor.errDueAtRequired");
    if (!Number.isNaN(openDate.getTime()) && !Number.isNaN(dueDate.getTime()) && dueDate <= openDate) {
      next.dueAt = t("lessonEditor.errDueAfterOpen");
    }
    if (!allowTextSubmission && !allowFileSubmission) next.submissionTypes = t("lessonEditor.errSubmissionTypeRequired");
    const cutoffDate = allowLateSubmission && cutoffAt ? new Date(cutoffAt) : null;
    if (cutoffDate && Number.isNaN(cutoffDate.getTime())) next.cutoffAt = t("lessonEditor.errCutoffInvalid");
    else if (cutoffDate && !Number.isNaN(dueDate.getTime()) && cutoffDate < dueDate) next.cutoffAt = t("lessonEditor.errCutoffAfterDue");
    return next;
  };

  const save = async (mode: SaveMode) => {
    core.setSubmitError("");
    const nextErrors = validate();
    if (Object.keys(nextErrors).length > 0) {
      core.setErrors(nextErrors);
      return;
    }
    const targetMod = core.moduleId || opts.fallbackModuleId;
    if (!targetMod) {
      core.setSubmitError(t("lessonEditor.errSelectTopic"));
      return;
    }
    const cutoffDate = allowLateSubmission && cutoffAt ? new Date(cutoffAt) : null;
    core.setSaving(mode);
    try {
      const resolvedDescription = await resolvePendingImages(core.description, (file) => uploadContentImage(courseId, file));
      const payload = {
        moduleId: targetMod,
        title: core.title.trim(),
        description: resolvedDescription.trim() || undefined,
        maxScore: Number(maxScore.trim()),
        openAt: new Date(core.openAt).toISOString(),
        dueAt: new Date(core.dueAt).toISOString(),
        allowTextSubmission,
        allowFileSubmission,
        allowLateSubmission,
        cutoffAt: cutoffDate ? cutoffDate.toISOString() : null,
        manualGradeRelease,
      };
      if (assignmentId) {
        try {
          await updateAssignment(courseId, assignmentId, payload);
        } catch (err) {
          // Đổi thang điểm khi đã có điểm → máy chủ hỏi có quy đổi điểm cũ không (409)
          if (!(err instanceof ApiError && err.status === 409 && /quy đổi/i.test(err.message))) throw err;
          const rescale = await confirm({
            tone: "warning",
            title: t("lessonEditor.rescaleTitle"),
            message: (
              <>
                {err.message}
                <br />
                <strong>{t("lessonEditor.rescaleWord")}</strong>
                {t("lessonEditor.rescaleExplain")} <strong>{t("lessonEditor.keepWord")}</strong>
                {t("lessonEditor.keepExplain")}
              </>
            ),
            confirmText: t("lessonEditor.rescaleConfirm"),
            cancelText: t("lessonEditor.keepConfirm"),
          });
          await updateAssignment(courseId, assignmentId, { ...payload, rescale });
        }
        toast.success(t("lessonEditor.toastAssignUpdatedTitle"), t("lessonEditor.toastAssignUpdatedMsg"));
      } else {
        const created = await createAssignment(courseId, payload);
        if (mode === "course") {
          await publishAssignment(courseId, created.id);
          toast.success(t("lessonEditor.toastAssignPublishedTitle"), t("lessonEditor.toastAssignPublishedMsg"));
        } else {
          toast.success(t("lessonEditor.toastAssignDraftTitle"), t("lessonEditor.toastAssignDraftMsg"));
        }
      }
      core.setDirty(false);
      router.push(`${coursePath}#module-section-${targetMod}`);
    } catch (err) {
      core.setSubmitError(formatAssignmentApiError(err, t("lessonEditor.errSaveAssign")));
    } finally {
      core.setSaving(null);
    }
  };

  return {
    maxScore,
    setMaxScore,
    allowTextSubmission,
    setAllowTextSubmission,
    allowFileSubmission,
    setAllowFileSubmission,
    allowLateSubmission,
    setAllowLateSubmission,
    cutoffAt,
    setCutoffAt,
    manualGradeRelease,
    setManualGradeRelease,
    status,
    loadError,
    save,
  };
}

export type AssignmentEditor = ReturnType<typeof useAssignmentEditor>;
