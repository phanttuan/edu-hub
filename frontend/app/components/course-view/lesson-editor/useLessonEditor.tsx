"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { EyeOff } from "lucide-react";
import type { LessonDto, LessonPayload, LessonSettings, LessonTypeKey, ResourceDto } from "@/lib/types/learning-content";
import { createLesson, fetchLessonDetail, saveLessonFileContent, updateLesson, uploadContentImage } from "@/lib/api/learning-content-api";
import { resolvePendingImages } from "@/lib/editor/pending-images";
import { isAbortError } from "@/lib/api/http-client";
import { directUpload } from "@/lib/upload";
import { FOLDER_MAX_FILES, LESSON_FILES_PER_UPLOAD, lessonFileProblem } from "@/lib/lesson-files";
import { queryKeys } from "@/lib/query/keys";
import { useConfirm } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { translate, useI18n } from "@/lib/i18n";
import type { FieldErrors, SaveMode } from "./editor-shared";
import type { EditorCore } from "./useEditorCore";

/** Tiến độ tải tệp đang lên (NC-A8) */
export interface FileUploadState {
  fileName: string;
  loaded: number;
  total: number;
  /** Tệp thứ mấy / tổng số tệp */
  index: number;
  count: number;
  retrying: boolean;
}

const DEFAULT_SETTINGS: LessonSettings = { showDescription: false, display: "AUTO", showSize: true, showType: true, folderDisplay: "PAGE" };

/**
 * Soạn học liệu (trang, tệp, thư mục, liên kết, nhãn): tải học liệu đang sửa, chọn / bỏ tệp, kiểm tra, lưu.
 * Tệp được tải thẳng lên kho lưu trữ bằng `directUpload` (NC-A8, có tiến độ + hủy) rồi gửi `uploadIds`;
 * máy chủ không hỗ trợ tải thẳng → gửi multipart như cũ.
 */
export function useLessonEditor(
  core: EditorCore,
  opts: { courseId: string; lessonId?: string; typeFromQuery?: LessonTypeKey; coursePath: string; targetModuleId: string },
) {
  const { courseId, lessonId, coursePath, targetModuleId } = opts;
  const { t } = useI18n();
  const router = useRouter();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const isEdit = Boolean(lessonId);

  const [lesson, setLesson] = useState<LessonDto | null>(null);
  const [loadError, setLoadError] = useState("");
  const [content, setContent] = useState("");
  const [externalUrl, setExternalUrl] = useState("");
  const [settings, setSettings] = useState<LessonSettings>(DEFAULT_SETTINGS);
  const [existingFiles, setExistingFiles] = useState<ResourceDto[]>([]);
  const [removedFileIds, setRemovedFileIds] = useState<string[]>([]);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [upload, setUpload] = useState<FileUploadState | null>(null);
  /** Tiến độ của luồng multipart cũ (0..1) */
  const [multipartProgress, setMultipartProgress] = useState<number | null>(null);
  const uploadAbort = useRef<AbortController | null>(null);
  /** Tệp đã tải thẳng xong (chưa gắn vào học liệu) — lưu lại sau lỗi thì không phải tải lại */
  const uploadedIds = useRef(new WeakMap<File, string>());
  const newLessonDraftId = useRef<string | null>(null);

  const type: LessonTypeKey | undefined = isEdit ? lesson?.type : opts.typeFromQuery;
  const isFileType = type === "FILE" || type === "FOLDER";
  const keptFiles = existingFiles.filter((f) => !removedFileIds.includes(f.id));

  const { setModuleId, setTitle, setDescription, setVisible } = core;
  useEffect(() => {
    if (!lessonId) return;
    let active = true;
    fetchLessonDetail(lessonId)
      .then((l) => {
        if (!active) return;
        setLesson(l);
        setModuleId(l.moduleId);
        setTitle(l.title);
        setDescription(l.description ?? "");
        setContent(l.content ?? "");
        setExternalUrl(l.externalUrl ?? "");
        setSettings((prev) => ({ ...prev, ...(l.settings ?? {}) }));
        setVisible(l.status === "PUBLISHED");
        setExistingFiles(l.resources ?? []);
      })
      .catch((err) => active && setLoadError((err as Error)?.message || translate("lessonEditor.errLoadLesson")));
    return () => {
      active = false;
    };
  }, [lessonId, setModuleId, setTitle, setDescription, setVisible]);

  // Rời trang khi đang tải → hủy phần tải dở
  useEffect(() => () => uploadAbort.current?.abort(), []);

  const updateSetting = <K extends keyof LessonSettings>(key: K, value: LessonSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    core.markDirty();
  };

  const addFiles = (list: FileList | File[]) => {
    const all = Array.from(list);
    if (!all.length) return;
    const problems = all.map(lessonFileProblem).filter((p): p is string => !!p);
    const files = all.filter((f) => !lessonFileProblem(f));
    let error = problems.join(". ");
    if (type === "FOLDER") {
      const room = Math.min(LESSON_FILES_PER_UPLOAD - pendingFiles.length, FOLDER_MAX_FILES - keptFiles.length - pendingFiles.length);
      if (files.length > room) {
        error = [
          error,
          t("lessonEditor.folderLimitWarning", {
            maxFolder: FOLDER_MAX_FILES,
            perUpload: LESSON_FILES_PER_UPLOAD,
            dropped: files.length - Math.max(0, room),
          }),
        ]
          .filter(Boolean)
          .join(". ");
        files.splice(Math.max(0, room));
      }
    }
    core.setErrors((e) => ({ ...e, files: error }));
    if (!files.length) return;
    setPendingFiles((prev) => (type === "FILE" ? [files[0]] : [...prev, ...files]));
    core.markDirty();
  };

  const removePendingFile = (index: number) => setPendingFiles((prev) => prev.filter((_, i) => i !== index));

  const removeExistingFile = async (r: ResourceDto) => {
    const ok = await confirm({
      tone: "danger",
      title: t("lessonEditor.removeFileTitle"),
      message: (
        <>
          {t("lessonEditor.removeFileBodyPrefix")} <strong className="text-slate-800">{r.fileName}</strong>{" "}
          {t("lessonEditor.removeFileBodyMiddle")} <strong className="text-slate-800">{t("lessonEditor.removeFileBodySaveWord")}</strong>
          {t("lessonEditor.removeFileBodySuffix")}
        </>
      ),
      confirmText: t("lessonEditor.markForRemoval"),
    });
    if (!ok) return;
    setRemovedFileIds((prev) => (prev.includes(r.id) ? prev : [...prev, r.id]));
    core.markDirty();
  };

  const undoRemoveFile = (r: ResourceDto) => {
    setRemovedFileIds((prev) => prev.filter((id) => id !== r.id));
    core.markDirty();
  };

  const validate = (): FieldErrors => {
    const next: FieldErrors = {};
    const textOf = (html: string) => html.replace(/<[^>]*>/g, "").trim();
    const hasMedia = (html: string) => /<(img|iframe|table|hr)\b/i.test(html);
    if (type !== "LABEL" && !core.title.trim()) next.title = t("lessonEditor.errNameRequired");
    if ((type === "PAGE" || type === "LABEL") && !textOf(content) && !hasMedia(content)) next.content = t("lessonEditor.errContentRequired");
    if (type === "URL") {
      if (!externalUrl.trim()) next.externalUrl = t("lessonEditor.errUrlRequired");
      else if (!/^(https?:\/\/)?[^\s/$.?#].[^\s]*$/i.test(externalUrl.trim())) next.externalUrl = t("lessonEditor.errUrlInvalid");
    }
    if (type === "FILE" && keptFiles.length + pendingFiles.length === 0) next.files = t("lessonEditor.errPickOneFile");
    if (type === "FOLDER" && keptFiles.length + pendingFiles.length === 0) next.files = t("lessonEditor.errPickAtLeastOneFile");
    return next;
  };

  /**
   * Tải các tệp mới thẳng lên kho lưu trữ (NC-A8). Trả `uploadIds`, hoặc `null` khi máy chủ yêu cầu dùng
   * multipart (kho lưu trữ chưa cấu hình) → nơi gọi gửi tệp kèm form như cũ.
   */
  const uploadPendingDirect = async (signal: AbortSignal): Promise<string[] | null> => {
    const ids: string[] = [];
    for (const [index, file] of pendingFiles.entries()) {
      const cached = uploadedIds.current.get(file);
      if (cached) {
        ids.push(cached);
        continue;
      }
      setUpload({ fileName: file.name, loaded: 0, total: file.size, index: index + 1, count: pendingFiles.length, retrying: false });
      const res = await directUpload(
        file,
        { purpose: "lesson-file" },
        {
          signal,
          onProgress: (p) => setUpload((u) => (u ? { ...u, loaded: p.loaded, total: p.total, retrying: false } : u)),
          onRetry: () => setUpload((u) => (u ? { ...u, retrying: true } : u)),
        },
      );
      if (res.mode === "multipart") return null;
      uploadedIds.current.set(file, res.uploadId);
      ids.push(res.uploadId);
    }
    return ids;
  };

  /** Lưu nội dung + tệp: tải thẳng trước, không được thì multipart (có tiến độ qua XMLHttpRequest) */
  const saveFiles = async (id: string, payload: LessonPayload, remove: string[]) => {
    const controller = new AbortController();
    uploadAbort.current = controller;
    try {
      const uploadIds = pendingFiles.length ? await uploadPendingDirect(controller.signal) : [];
      setUpload(null);
      if (uploadIds === null) {
        setMultipartProgress(0);
        await saveLessonFileContent(id, payload, pendingFiles, remove, setMultipartProgress);
      } else {
        await saveLessonFileContent(id, payload, [], remove, undefined, uploadIds);
      }
    } finally {
      if (uploadAbort.current === controller) uploadAbort.current = null;
    }
  };

  const cancelUpload = () => uploadAbort.current?.abort();

  const save = async (mode: SaveMode) => {
    if (!type) return;
    const nextErrors = validate();
    core.setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    if (mode === "draft" && isEdit && lesson?.status === "PUBLISHED") {
      const ok = await confirm({
        tone: "warning",
        icon: EyeOff,
        title: t("lessonEditor.switchToDraftTitle"),
        message: t("lessonEditor.switchToDraftMsg"),
        confirmText: t("lessonEditor.saveDraftBtn"),
        cancelText: t("lessonEditor.keepVisibleBtn"),
      });
      if (!ok) return;
    }

    core.setSaving(mode);
    core.setSubmitError("");
    const targetStatus: LessonPayload["status"] = mode === "draft" ? "DRAFT" : core.visible ? "PUBLISHED" : "DRAFT";
    // Học liệu tệp mới: tạo bản nháp trước, công bố sau khi tệp đã lên (học viên không thấy học liệu rỗng)
    const publishAfterUpload = !isEdit && isFileType && targetStatus === "PUBLISHED";

    let createdId = newLessonDraftId.current;
    try {
      const resolvedDescription = await resolvePendingImages(core.description, (file) => uploadContentImage(courseId, file));
      const resolvedContent =
        type === "PAGE" || type === "LABEL"
          ? await resolvePendingImages(content, (file) => uploadContentImage(courseId, file))
          : undefined;
      const payload: LessonPayload = {
        title: core.title.trim(),
        description: resolvedDescription,
        content: resolvedContent,
        externalUrl: type === "URL" ? externalUrl.trim() : undefined,
        settings,
        status: publishAfterUpload ? "DRAFT" : targetStatus,
      };
      if (isEdit && lessonId) {
        if (isFileType && (pendingFiles.length || removedFileIds.length)) await saveFiles(lessonId, payload, removedFileIds);
        else await updateLesson(lessonId, payload);
      } else {
        if (!createdId) {
          const saved = await createLesson(targetModuleId, { ...payload, type });
          createdId = saved.id;
          if (isFileType) newLessonDraftId.current = createdId;
        }
        if (isFileType && (pendingFiles.length || publishAfterUpload || newLessonDraftId.current)) {
          await saveFiles(createdId, { ...payload, status: targetStatus, moduleId: targetModuleId }, []);
        }
      }
      core.setDirty(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.content.course(courseId) });
      if (lessonId) void queryClient.invalidateQueries({ queryKey: queryKeys.content.lesson(lessonId) });
      if (mode === "draft") toast.success(t("lessonEditor.toastDraftSavedTitle"), t("lessonEditor.toastDraftSavedMsg"));
      router.push(`${coursePath}#module-section-${targetModuleId}`);
    } catch (err) {
      const message = isAbortError(err)
        ? t("lessonEditor.uploadCancelled")
        : (err as Error)?.message || t("lessonEditor.errSaveFallback");
      core.setSubmitError(createdId ? t("lessonEditor.errSaveRetrySuffix", { message }) : message);
      setUpload(null);
      setMultipartProgress(null);
      core.setSaving(null);
    }
  };

  return {
    lesson,
    type,
    isFileType,
    loadError,
    content,
    setContent,
    externalUrl,
    setExternalUrl,
    settings,
    updateSetting,
    existingFiles,
    removedFileIds,
    pendingFiles,
    upload,
    multipartProgress,
    addFiles,
    removePendingFile,
    removeExistingFile,
    undoRemoveFile,
    cancelUpload,
    save,
  };
}

export type LessonEditorState = ReturnType<typeof useLessonEditor>;
