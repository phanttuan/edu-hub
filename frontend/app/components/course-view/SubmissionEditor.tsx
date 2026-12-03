"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, AlertTriangle, ArrowLeft, ClipboardList, Loader2, Lock, Save, Send } from "lucide-react";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { MySubmissionResponse } from "@/lib/types/submission";
import { fetchAssignmentDetail } from "@/lib/api/assignment-api";
import { isAbortError, isForbiddenError } from "@/lib/api/http-client";
import AccessDenied from "@/app/components/common/AccessDenied";
import { fetchMySubmission, saveSubmission } from "@/lib/api/submission-api";
import { directUpload } from "@/lib/upload";
import { BLOCK_REASON_TEXT, formatDateTime, timeRemainingLabel } from "@/lib/assignment-utils";
import { formatFileSize } from "@/lib/format-number";
import { toast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Spinner } from "@/components/ui";
import RichTextEditor from "@/components/editor/LazyRichTextEditor";
import { translate, useI18n } from "@/lib/i18n";
import CourseShell, { coursePathOf, useCourseContent } from "./CourseShell";
import CourseHero, { HeroButton, type HeroStat } from "./CourseHero";
import { Field, Fieldset } from "./form-controls";
import SubmissionEditorAside from "./assignment/SubmissionEditorAside";
import SubmissionFileField, { type UploadState } from "./assignment/SubmissionFileField";

interface SubmissionEditorProps {
  courseId: string;
  assignmentId: string;
}

const hasText = (html: string) => /<img\b/i.test(html) || html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim().length > 0;

/**
 * Trang nộp / sửa bài của học viên. NC-A8: tệp tải thẳng lên kho lưu trữ (`directUpload`, có tiến độ, hủy được) rồi
 * gửi `uploadId`; máy chủ không hỗ trợ tải thẳng → gửi tệp multipart như cũ.
 */
export default function SubmissionEditor({ courseId, assignmentId }: SubmissionEditorProps) {
  const { t } = useI18n();
  const router = useRouter();
  const confirm = useConfirm();
  const coursePath = coursePathOf("STUDENT", courseId);
  const assignmentPath = `${coursePath}/assignments/${assignmentId}`;
  const { course } = useCourseContent(courseId);

  const [assignment, setAssignment] = useState<AssignmentDto | null>(null);
  const [mine, setMine] = useState<MySubmissionResponse | null>(null);
  const [loadError, setLoadError] = useState("");
  const [forbidden, setForbidden] = useState(false);

  const [content, setContent] = useState("");
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [removeExistingFile, setRemoveExistingFile] = useState(false);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [upload, setUpload] = useState<UploadState | null>(null);
  const uploadAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([fetchAssignmentDetail(courseId, assignmentId), fetchMySubmission(courseId, assignmentId)])
      .then(([a, m]) => {
        if (!active) return;
        setAssignment(a);
        setMine(m);
        setContent(m.submission?.content ?? "");
      })
      .catch((err) => {
        if (!active) return;
        setForbidden(isForbiddenError(err));
        setLoadError((err as Error)?.message || translate("submissionEditor.loadFailed"));
      });
    return () => {
      active = false;
    };
  }, [courseId, assignmentId]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // Rời trang khi đang tải tệp → hủy luôn lần tải
  useEffect(() => () => uploadAbort.current?.abort(), []);

  const submission = mine?.submission ?? null;
  const isEdit = Boolean(submission);
  const window_ = mine?.window;
  const rules = mine?.rules;
  const existingFile = submission?.file && !removeExistingFile ? submission.file : null;

  const markDirty = () => setDirty(true);

  const acceptFile = (list: FileList | File[]) => {
    const files = Array.from(list);
    if (files.length === 0) return;
    if (files.length > 1) {
      setErrors((er) => ({ ...er, file: t("submissionEditor.errSingleFileOnly") }));
      return;
    }
    const file = files[0];
    const ext = file.name.includes(".") ? `.${file.name.split(".").pop()!.toLowerCase()}` : "";
    if (rules && ext && rules.blockedExtensions.includes(ext)) {
      setErrors((er) => ({ ...er, file: t("submissionEditor.errBlockedExt", { ext }) }));
      return;
    }
    if (rules && file.size > rules.maxFileBytes) {
      setErrors((er) => ({
        ...er,
        file: t("submissionEditor.errFileTooLarge", { size: formatFileSize(file.size), max: formatFileSize(rules.maxFileBytes) }),
      }));
      return;
    }
    if (file.size === 0) {
      setErrors((er) => ({ ...er, file: t("submissionEditor.errEmptyFile") }));
      return;
    }
    setPendingFile(file);
    setErrors((er) => ({ ...er, file: "", form: "" }));
    markDirty();
  };

  const leaveTo = async (href: string) => {
    if (dirty) {
      const ok = await confirm({
        title: t("submissionEditor.leaveTitle"),
        message: t("submissionEditor.leaveMessage"),
        confirmText: t("submissionEditor.leaveConfirm"),
        tone: "warning",
      });
      if (!ok) return;
    }
    setDirty(false);
    router.push(href);
  };

  /** NC-A8: tải tệp thẳng; trả `uploadId` (tải thẳng) hoặc `null` (máy chủ chỉ nhận multipart). Hủy / lỗi → ném lỗi. */
  const uploadPendingFile = async (file: File): Promise<string | null> => {
    const controller = new AbortController();
    uploadAbort.current = controller;
    setUpload({ fileName: file.name, loaded: 0, total: file.size, retrying: false });
    try {
      const res = await directUpload(
        file,
        { purpose: "submission-file" },
        {
          signal: controller.signal,
          onProgress: (p) => setUpload({ fileName: file.name, loaded: p.loaded, total: p.total, retrying: false }),
          onRetry: () => setUpload((u) => (u ? { ...u, retrying: true } : u)),
        },
      );
      return res.mode === "direct" ? res.uploadId : null;
    } finally {
      uploadAbort.current = null;
      setUpload(null);
    }
  };

  const handleSave = async () => {
    if (!assignment || !mine) return;
    setSubmitError("");
    const textProvided = assignment.allowTextSubmission && hasText(content);
    const fileProvided = assignment.allowFileSubmission && Boolean(pendingFile || existingFile);
    if (!textProvided && !fileProvided) {
      setErrors((er) => ({
        ...er,
        form:
          assignment.allowTextSubmission && assignment.allowFileSubmission
            ? t("submissionEditor.errRequireTextOrFile")
            : assignment.allowFileSubmission
              ? t("submissionEditor.errRequireFile")
              : t("submissionEditor.errRequireText"),
      }));
      return;
    }

    if (isEdit || mine.window.wouldBeLate) {
      const ok = await confirm({
        title: isEdit ? t("submissionEditor.confirmSaveEditTitle") : t("submissionEditor.confirmLateSubmitTitle"),
        message: (
          <>
            {isEdit && <>{t("submissionEditor.confirmEditBody")} </>}
            {mine.window.wouldBeLate && <>{t("submissionEditor.confirmLateBody")}</>}
          </>
        ),
        confirmText: isEdit ? t("submissionEditor.saveSubmissionBtn") : t("submissionEditor.submitBtn"),
        tone: mine.window.wouldBeLate ? "warning" : "primary",
      });
      if (!ok) return;
    }

    setSaving(true);
    try {
      let uploadId: string | null = null;
      if (pendingFile) {
        try {
          uploadId = await uploadPendingFile(pendingFile);
        } catch (err) {
          setSubmitError(isAbortError(err) ? t("submissionEditor.uploadCancelled") : (err as Error)?.message || t("submissionEditor.uploadFailed"));
          return;
        }
      }
      const saved = await saveSubmission(courseId, assignmentId, {
        content: assignment.allowTextSubmission ? content : undefined,
        // Tải thẳng thành công → chỉ gửi uploadId; ngược lại gửi tệp qua máy chủ như cũ
        uploadId,
        file: uploadId ? null : pendingFile,
        removeFile: removeExistingFile && !pendingFile,
      });
      setDirty(false);
      toast.success(
        isEdit ? t("submissionEditor.savedToast") : t("submissionEditor.submittedToast"),
        saved.isLate ? t("submissionEditor.markedLateDesc") : t("submissionEditor.submittedTimeDesc", { date: formatDateTime(saved.submittedAt) }),
      );
      router.push(assignmentPath);
    } catch (err) {
      setSubmitError((err as Error)?.message || translate("submissionEditor.saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const heroStats = (): HeroStat[] => {
    if (!assignment) return [];
    const stats: HeroStat[] = [{ dot: "amber", label: t("submissionEditor.statDue", { date: formatDateTime(assignment.dueAt) }) }];
    const remain = timeRemainingLabel(assignment.dueAt, null);
    stats.push({ dot: remain.tone === "danger" ? "rose" : remain.tone === "warning" ? "amber" : "sky", label: remain.text });
    if (window_?.wouldBeLate) stats.push({ dot: "rose", label: t("submissionEditor.statWillBeLate") });
    if (assignment.allowLateSubmission && assignment.cutoffAt) {
      stats.push({ dot: "amber", label: t("submissionEditor.statLateCutoff", { date: formatDateTime(assignment.cutoffAt) }) });
    }
    if (assignment.hasPersonalDeadline) stats.push({ dot: "sky", label: t("submissionEditor.statPersonalDue") });
    stats.push(
      dirty
        ? { dot: "rose", label: t("submissionEditor.statUnsaved") }
        : { dot: "emerald", label: isEdit ? t("submissionEditor.statEditing") : t("submissionEditor.statNew") },
    );
    return stats;
  };

  const blocked = mine && !mine.window.canSubmit;
  const formMessage = errors.form || submitError;

  return (
    <CourseShell course={course} role="STUDENT" backHref="/student/content" activeModuleId={assignment?.moduleId} pageTitle={assignment?.title}>
      <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
        <CourseHero
          eyebrow={{
            icon: ClipboardList,
            primary: course?.name ?? t("submissionEditor.fallbackCourse"),
            primaryHref: coursePath,
            secondary: assignment?.title ?? t("submissionEditor.fallbackAssignment"),
            secondaryHref: assignmentPath,
          }}
          onNavigate={(href) => void leaveTo(href)}
          title={isEdit ? t("submissionEditor.editTitle") : t("submissionEditor.newTitle")}
          stats={heroStats()}
          brandTag={t("submissionEditor.newTitle")}
          status={{ caption: t("submissionEditor.modeCaption"), label: isEdit ? t("submissionEditor.modeEdit") : t("submissionEditor.modeNew"), tone: "sky" }}
          actions={
            <HeroButton onClick={() => void leaveTo(assignmentPath)}>
              <ArrowLeft className="h-4 w-4" aria-hidden /> {t("submissionEditor.backToAssignment")}
            </HeroButton>
          }
        />
      </div>

      <main className="page-enter mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
        {loadError && forbidden ? (
          <AccessDenied variant="inline" message={loadError} backHref={coursePath} backLabel={t("submissionEditor.backToCourse")} />
        ) : loadError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-danger-soft p-6 text-danger">
            {loadError}
          </div>
        ) : !assignment || !mine ? (
          <div className="grid place-items-center rounded-2xl bg-white py-20">
            <Spinner size="md" />
          </div>
        ) : blocked ? (
          <div className="flex flex-col items-center rounded-2xl border border-line bg-white px-6 py-14 text-center shadow-xs">
            <div className="grid h-16 w-16 place-items-center rounded-2xl bg-slate-100 text-slate-500">
              <Lock className="h-8 w-8" aria-hidden />
            </div>
            <p className="mt-4 text-[18px] font-bold text-slate-900">{t("submissionEditor.blockedTitle")}</p>
            <p className="mt-1 max-w-md text-[14px] text-muted">
              {mine.window.reason ? BLOCK_REASON_TEXT[mine.window.reason] : t("submissionEditor.blockedFallback")}
            </p>
            <button
              type="button"
              onClick={() => router.push(assignmentPath)}
              className="mt-5 rounded-xl bg-brand px-5 py-2.5 text-[14px] font-semibold text-white hover:bg-brand-hover"
            >
              {t("submissionEditor.backToAssignment")}
            </button>
          </div>
        ) : (
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void handleSave();
              }}
              className="min-w-0 overflow-hidden rounded-2xl border border-line bg-white shadow-xs"
            >
              {mine.window.wouldBeLate && (
                <div className="flex items-start gap-3 border-b border-amber-200 bg-warning-soft px-6 py-3.5 text-[13.5px] text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-warning" aria-hidden />
                  <span>{t("submissionEditor.lateBanner", { date: formatDateTime(assignment.dueAt) })}</span>
                </div>
              )}

              {assignment.allowTextSubmission && (
                <Fieldset title={t("submissionEditor.textSection")}>
                  <Field label={t("submissionEditor.textLabel")} required={!assignment.allowFileSubmission} hint={t("submissionEditor.textHint")}>
                    <RichTextEditor
                      ariaLabel={t("submissionEditor.textLabel")}
                      value={content}
                      onChange={(html) => {
                        setContent(html);
                        setErrors((er) => ({ ...er, form: "" }));
                        markDirty();
                      }}
                      placeholder={t("submissionEditor.textPlaceholder")}
                      minHeight={360}
                    />
                  </Field>
                </Fieldset>
              )}

              {assignment.allowFileSubmission && (
                <Fieldset title={t("submissionEditor.fileSection")}>
                  <Field
                    label={t("submissionEditor.fileLabel")}
                    required={!assignment.allowTextSubmission}
                    error={errors.file}
                    hint={t("submissionEditor.fileHint", {
                      max: formatFileSize(mine.rules.maxFileBytes),
                      exts: mine.rules.blockedExtensions.slice(0, 5).join(", "),
                    })}
                  >
                    <SubmissionFileField
                      pendingFile={pendingFile}
                      existingFile={existingFile}
                      previousFile={submission?.file ?? null}
                      removedExisting={removeExistingFile}
                      maxFileBytes={mine.rules.maxFileBytes}
                      upload={upload}
                      onPick={acceptFile}
                      onClearPending={() => {
                        setPendingFile(null);
                        markDirty();
                      }}
                      onRemoveExisting={() => {
                        setRemoveExistingFile(true);
                        markDirty();
                      }}
                      onKeepExisting={() => setRemoveExistingFile(false)}
                      onCancelUpload={() => uploadAbort.current?.abort()}
                    />
                  </Field>
                </Fieldset>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2.5 border-t border-line bg-slate-50/70 px-6 py-4">
                {formMessage && (
                  <p
                    role="alert"
                    className="mb-1 flex w-full items-center gap-1.5 rounded-lg border border-red-200 bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {formMessage}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center gap-2 rounded-lg bg-brand px-5 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : isEdit ? (
                    <Save className="h-4 w-4" aria-hidden />
                  ) : (
                    <Send className="h-4 w-4" aria-hidden />
                  )}
                  {isEdit ? t("submissionEditor.saveSubmissionBtn") : t("submissionEditor.submitBtn")}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void leaveTo(assignmentPath)}
                  className="rounded-lg px-5 py-2.5 text-[14px] font-semibold text-slate-600 hover:bg-slate-200/60 disabled:opacity-60"
                >
                  {t("common.cancel")}
                </button>
              </div>
            </form>

            <SubmissionEditorAside assignment={assignment} submission={submission} saving={saving} onSave={() => void handleSave()} />
          </div>
        )}
      </main>
    </CourseShell>
  );
}
