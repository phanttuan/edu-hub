"use client";

import QuestionContent from "@/components/content/QuestionContent";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Archive,
  Check,
  CheckCircle2,
  CheckSquare,
  ClipboardList,
  Eye,
  EyeOff,
  FilePen,
  Lightbulb,
  ListChecks,
  PencilLine,
  Plus,
  RefreshCw,
  Save,
  Search,
  ExternalLink,
  FileText,
  Loader2,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import type {
  LessonDisplayMode,
  LessonDto,
  LessonPayload,
  LessonSettings,
  LessonTypeKey,
  ResourceDto,
} from "@/lib/types/learning-content";
import {
  createLesson,
  fetchLessonDetail,
  updateLesson,
  uploadContentAttachment,
  uploadContentImage,
  saveLessonFileContent,
} from "@/lib/api/learning-content-api";
import {
  createAssignment,
  fetchAssignmentDetail,
  formatAssignmentApiError,
  publishAssignment,
  updateAssignment,
} from "@/lib/api/assignment-api";
import {
  createQuestionBankQuestion,
  createQuiz,
  fetchQuestionBank,
  fetchQuestionSets,
  fetchQuizDetail,
  formatQuizApiError,
  isAnswersExposedError,
  publishQuiz,
  replaceQuizQuestions,
  updateQuiz,
} from "@/lib/api/quiz-api";
import type {
  QuestionBankQuestionDto,
  QuestionSetDto,
  QuestionTypeKey,
  QuizQuestionDto,
  QuizStatus,
  AttemptGradingMethod,
  AnswerReviewMode,
} from "@/lib/types/quiz";
import { ANSWER_REVIEW_LABEL } from "@/lib/types/quiz";
import { ApiError } from "@/lib/api/http-client";
import { FOLDER_MAX_FILES, LESSON_FILES_PER_UPLOAD, LESSON_FILE_MAX_MB, lessonFileProblem } from "@/lib/lesson-files";
import { ATTEMPT_GRADING_OPTIONS } from "@/lib/quiz-utils";
import {
  CHOOSER_ITEMS,
  DISPLAY_OPTIONS,
  LESSON_TYPE_META,
  formatFileSize,
  type ChooserItem,
} from "@/lib/lesson-types";
import RichContent from "@/components/content/RichContent";
import RichTextEditor from "@/components/editor/RichTextEditor";
import { Checkbox, Field, Fieldset } from "./form-controls";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { toast } from "@/app/components/common/Toast";
import CourseShell, { coursePathOf, useCourseContent } from "./CourseShell";
import { QuizSkill, requestLearning } from "./QuizLearningTools";
import ActivityChooser from "./ActivityChooser";
import CourseHero, { HeroButton } from "./CourseHero";
import { translate, useI18n, type TranslateFn } from "@/lib/i18n";

export type EditorActivityType = LessonTypeKey | "ASSIGNMENT" | "QUIZ";

const ASSIGNMENT_ITEM: ChooserItem = {
  key: "assign",
  type: null,
  category: "activity",
  get label() {
    return translate("lessonEditor.assignLabel");
  },
  get summary() {
    return translate("lessonEditor.assignSummary");
  },
  icon: ClipboardList,
  iconClass: "bg-pink-50 text-pink-600",
};

const QUIZ_ITEM: ChooserItem = {
  key: "quiz",
  type: null,
  category: "activity",
  get label() {
    return translate("lessonEditor.quizLabel");
  },
  get summary() {
    return translate("lessonEditor.quizSummary");
  },
  icon: CheckSquare,
  iconClass: "bg-pink-50 text-pink-600",
};

const ANSWER_REVIEW_MODES: AnswerReviewMode[] = ["NEVER", "AFTER_LAST_ATTEMPT", "AFTER_CLOSE"];

interface ChosenQuizQuestion {
  skill?: string;
  quizQuestionId?: string;
  questionId: string;
  content: string;
  questionType: QuestionTypeKey;
  choices: Array<{ content: string; isCorrect: boolean }>;
  maxScore: string;
}

function toDatetimeLocalValue(iso?: string | null): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultOpenAtLocal(): string {
  return toDatetimeLocalValue(new Date().toISOString());
}

function defaultDueAtLocal(): string {
  const due = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  due.setHours(23, 59, 0, 0);
  return toDatetimeLocalValue(due.toISOString());
}

function getTypeTips(t: TranslateFn, type: EditorActivityType): string[] {
  switch (type) {
    case "PAGE":
      return [
        t("lessonEditor.tips.page1"),
        t("lessonEditor.tips.page2"),
        t("lessonEditor.tips.page3"),
        t("lessonEditor.tips.page4"),
      ];
    case "FILE":
      return [
        t("lessonEditor.tips.file1"),
        t("lessonEditor.tips.file2"),
        t("lessonEditor.tips.file3"),
      ];
    case "FOLDER":
      return [
        t("lessonEditor.tips.folder1"),
        t("lessonEditor.tips.folder2"),
        t("lessonEditor.tips.folder3"),
      ];
    case "URL":
      return [
        t("lessonEditor.tips.url1"),
        t("lessonEditor.tips.url2"),
        t("lessonEditor.tips.url3"),
      ];
    case "LABEL":
      return [
        t("lessonEditor.tips.label1"),
        t("lessonEditor.tips.label2"),
        t("lessonEditor.tips.label3"),
      ];
    case "ASSIGNMENT":
      return [
        t("lessonEditor.tips.assign1"),
        t("lessonEditor.tips.assign2"),
        t("lessonEditor.tips.assign3"),
        t("lessonEditor.tips.assign4"),
        t("lessonEditor.tips.assign5"),
        t("lessonEditor.tips.assign6"),
      ];
    case "QUIZ":
      return [
        t("lessonEditor.tips.quiz1"),
        t("lessonEditor.tips.quiz2"),
        t("lessonEditor.tips.quiz3"),
        t("lessonEditor.tips.quiz4"),
        t("lessonEditor.tips.quiz5"),
      ];
  }
}

function ModeSwitch({ preview, onChange }: { preview: boolean; onChange: (preview: boolean) => void }) {
  const { t } = useI18n();
  return (
    <div className="mb-2 flex justify-end">
      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[12.5px] font-semibold">
        {[
          { value: false, label: t("lessonEditor.modeEdit"), icon: PencilLine },
          { value: true, label: t("lessonEditor.modePreview"), icon: Eye },
        ].map((o) => (
          <button
            key={String(o.value)}
            type="button"
            onClick={() => onChange(o.value)}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
              preview === o.value ? "bg-white text-brand shadow-xs" : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <o.icon className="h-3.5 w-3.5" />
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function PreviewBox({ html, minHeight }: { html: string; minHeight: number }) {
  const { t } = useI18n();
  return (
    <div className="rounded-xl border border-slate-300 bg-white px-6 py-5" style={{ minHeight }}>
      {html ? (
        <RichContent html={html} />
      ) : (
        <p className="text-sm italic text-slate-400">{t("lessonEditor.emptyPreview")}</p>
      )}
    </div>
  );
}

interface LessonEditorProps {
  courseId: string;
  sectionId?: string;
  type?: EditorActivityType;
  lessonId?: string;
  assignmentId?: string;
  quizId?: string;
}

const selectClass =
  "h-10 w-full max-w-sm rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-blue-100";

export default function LessonEditor({
  courseId,
  sectionId,
  type: typeFromQuery,
  lessonId,
  assignmentId,
  quizId,
}: LessonEditorProps) {
  const router = useRouter();
  const confirm = useConfirm();
  const { t } = useI18n();
  const isQuiz = typeFromQuery === "QUIZ" || Boolean(quizId);
  const isAssignment = typeFromQuery === "ASSIGNMENT" || Boolean(assignmentId);
  const isEdit = Boolean(lessonId) || Boolean(assignmentId) || Boolean(quizId);
  const coursePath = coursePathOf("TEACHER", courseId);
  const { course } = useCourseContent(courseId);

  const [lesson, setLesson] = useState<LessonDto | null>(null);
  const [loadError, setLoadError] = useState("");
  const type: EditorActivityType | undefined = isQuiz
    ? "QUIZ"
    : isAssignment
      ? "ASSIGNMENT"
      : isEdit
        ? lesson?.type
        : typeFromQuery;

  const [moduleId, setModuleId] = useState(sectionId ?? "");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [content, setContent] = useState("");
  const [externalUrl, setExternalUrl] = useState("");
  const [settings, setSettings] = useState<LessonSettings>({
    showDescription: false,
    display: "AUTO",
    showSize: true,
    showType: true,
    folderDisplay: "PAGE",
  });
  const [visible, setVisible] = useState(true);

  const [maxScore, setMaxScore] = useState<string>("10");
  const [openAt, setOpenAt] = useState<string>(() => defaultOpenAtLocal());
  const [dueAt, setDueAt] = useState<string>(() => defaultDueAtLocal());
  const [allowTextSubmission, setAllowTextSubmission] = useState(true);
  const [allowFileSubmission, setAllowFileSubmission] = useState(true);
  const [allowLateSubmission, setAllowLateSubmission] = useState(false);
  const [cutoffAt, setCutoffAt] = useState<string>("");
  const [manualGradeRelease, setManualGradeRelease] = useState(false);
  const [assignmentStatus, setAssignmentStatus] = useState<"DRAFT" | "PUBLISHED" | "CLOSED" | null>(null);

  const [quizStatus, setQuizStatus] = useState<QuizStatus | null>(null);
  const [quizInstructions, setQuizInstructions] = useState("");
  const [quizDuration, setQuizDuration] = useState("45");
  const [quizMaxAttempts, setQuizMaxAttempts] = useState("1");
  const [quizScoring, setQuizScoring] = useState(true);
  const [quizAnswerReview, setQuizAnswerReview] = useState<AnswerReviewMode>("NEVER");
  const [quizAllowResponseReview, setQuizAllowResponseReview] = useState(true);
  const [quizAttemptGrading, setQuizAttemptGrading] = useState<AttemptGradingMethod>("HIGHEST");
  const [quizShuffleQuestions, setQuizShuffleQuestions] = useState(false);
  const [quizShuffleChoices, setQuizShuffleChoices] = useState(false);
  const [quizTab, setQuizTab] = useState<"config" | "questions">("config");
  const [skillCatalog, setSkillCatalog] = useState<string[]>([]);
  useEffect(() => {
    if (!quizId || quizTab !== "questions") return;
    let active = true;
    requestLearning<string[]>(courseId, "skills").then((skills) => {
      if (active) setSkillCatalog(skills);
    }).catch(() => {});
    return () => { active = false; };
  }, [courseId, quizId, quizTab]);
  const [chosenQuestions, setChosenQuestions] = useState<ChosenQuizQuestion[]>([]);
  const [bankQuestions, setBankQuestions] = useState<QuestionBankQuestionDto[]>([]);
  const [bankLoading, setBankLoading] = useState(false);
  const [bankLoaded, setBankLoaded] = useState(false);
  const [bankSearch, setBankSearch] = useState("");
  const [bankSets, setBankSets] = useState<QuestionSetDto[]>([]);
  const [bankSetFilter, setBankSetFilter] = useState("all");
  const [newQuestionOpen, setNewQuestionOpen] = useState(false);
  const [newQuestionContent, setNewQuestionContent] = useState("");
  const [newQuestionType, setNewQuestionType] = useState<QuestionTypeKey>("SINGLE");
  const [newQuestionScore, setNewQuestionScore] = useState("1");
  const [newQuestionSetId, setNewQuestionSetId] = useState("");
  const [newQuestionChoices, setNewQuestionChoices] = useState([
    { content: "", isCorrect: true },
    { content: "", isCorrect: false },
  ]);
  const [newQuestionError, setNewQuestionError] = useState("");
  const [creatingQuestion, setCreatingQuestion] = useState(false);

  const changeNewQuestionType = (next: QuestionTypeKey) => {
    setNewQuestionType(next);
    if (next === "SINGLE") {
      setNewQuestionChoices((prev) => {
        const firstCorrect = prev.findIndex((choice) => choice.isCorrect);
        const keep = firstCorrect >= 0 ? firstCorrect : 0;
        return prev.map((choice, index) => ({
          ...choice,
          isCorrect: index === keep,
        }));
      });
    }
  };

  const toggleNewQuestionCorrect = (index: number) => {
    setNewQuestionChoices((prev) =>
      prev.map((choice, choiceIndex) => {
        if (newQuestionType === "SINGLE") {
          return { ...choice, isCorrect: choiceIndex === index };
        }
        return choiceIndex === index
          ? { ...choice, isCorrect: !choice.isCorrect }
          : choice;
      }),
    );
  };

  const [existingFiles, setExistingFiles] = useState<ResourceDto[]>([]);
  const [removedFileIds, setRemovedFileIds] = useState<string[]>([]);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const newLessonDraftId = useRef<string | null>(null);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<null | "course" | "draft">(null);
  const [submitError, setSubmitError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [previewContent, setPreviewContent] = useState(false);

  const markDirty = () => setDirty(true);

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
  }, [lessonId]);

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
        setAssignmentStatus(a.status);
        setVisible(a.status === "PUBLISHED");
      })
      .catch((err) => active && setLoadError((err as Error)?.message || translate("lessonEditor.errLoadAssign")));
    return () => {
      active = false;
    };
  }, [courseId, assignmentId]);

  useEffect(() => {
    if (!quizId) return;
    let active = true;
    fetchQuizDetail(courseId, quizId)
      .then((quiz) => {
        if (!active) return;
        setModuleId(quiz.moduleId);
        setTitle(quiz.title);
        setQuizInstructions(quiz.instructions ?? "");
        setOpenAt(toDatetimeLocalValue(quiz.openAt));
        setDueAt(toDatetimeLocalValue(quiz.dueAt));
        setQuizDuration(quiz.durationMinutes ? String(quiz.durationMinutes) : "");
        setQuizMaxAttempts(String(quiz.maxAttempts ?? 1));
        setQuizScoring(quiz.scoringEnabled);
        setQuizAnswerReview(quiz.answerReview ?? "NEVER");
        setQuizAllowResponseReview(quiz.allowResponseReview ?? true);
        setQuizAttemptGrading(quiz.attemptGrading ?? "HIGHEST");
        setQuizShuffleQuestions(quiz.shuffleQuestions ?? false);
        setQuizShuffleChoices(quiz.shuffleChoices ?? false);
        setQuizStatus(quiz.status);
        setVisible(quiz.status === "PUBLISHED");
        setChosenQuestions(
          (quiz.questions ?? []).map((question: QuizQuestionDto) => ({
            quizQuestionId: question.id,
            skill: question.questionSnapshot.skill?.name,
            questionId: question.questionId,
            content: question.questionSnapshot.content,
            questionType: question.questionSnapshot.questionType,
            choices: (question.questionSnapshot.choices ?? []).map((choice) => ({
              content: choice.content,
              isCorrect: choice.isCorrect,
            })),
            maxScore: String(Number(question.maxScore) || question.maxScore),
          })),
        );
      })
      .catch((err) =>
        active &&
        setLoadError((err as Error)?.message || translate("lessonEditor.errLoadQuiz")),
      );
    return () => {
      active = false;
    };
  }, [courseId, quizId]);

  useEffect(() => {
    if (!isQuiz || bankLoaded || quizTab !== "questions") return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) setBankLoading(true);
    });
    Promise.all([fetchQuestionBank(), fetchQuestionSets()])
      .then(([questions, sets]) => {
        if (!active) return;
        setBankQuestions(questions);
        setBankSets(sets);
        setBankLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        setSubmitError(formatQuizApiError(err, translate("lessonEditor.errLoadBank")));
      })
      .finally(() => active && setBankLoading(false));
    return () => {
      active = false;
    };
  }, [isQuiz, bankLoaded, quizTab]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const targetModuleId = moduleId || course?.modules[0]?.id || "";
  const targetModule = course?.modules.find((m) => m.id === targetModuleId);
  const meta =
    type === "ASSIGNMENT"
      ? ASSIGNMENT_ITEM
      : type === "QUIZ"
        ? QUIZ_ITEM
        : type
          ? LESSON_TYPE_META[type]
          : undefined;
  const backToCourse = `${coursePath}#module-section-${targetModuleId}`;
  const quizLocked = isQuiz && quizStatus === "CLOSED";
  const quizQuestionsLocked = isQuiz && quizStatus !== null && quizStatus !== "DRAFT";
  const quizEditPublished = isEdit && isQuiz && quizStatus === "PUBLISHED";
  const quizEditDraft = isEdit && isQuiz && quizStatus === "DRAFT";
  const quizScoreTotal = chosenQuestions.reduce((sum, question) => {
    const score = Number(question.maxScore);
    return sum + (Number.isFinite(score) ? score : 0);
  }, 0);
  const filteredBankQuestions = bankQuestions.filter((question) => {
    if (
      bankSetFilter !== "all" &&
      (bankSetFilter === "unfiled"
        ? question.setId !== null
        : question.setId !== bankSetFilter)
    ) {
      return false;
    }
    const keyword = bankSearch.trim().toLowerCase();
    if (!keyword) return true;
    return question.content.toLowerCase().includes(keyword);
  });

  const updateSetting = <K extends keyof LessonSettings>(key: K, value: LessonSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    markDirty();
  };

  const keptFiles = existingFiles.filter((f) => !removedFileIds.includes(f.id));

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
    setErrors((e) => ({ ...e, files: error }));
    if (!files.length) return;
    setPendingFiles((prev) => (type === "FILE" ? [files[0]] : [...prev, ...files]));
    markDirty();
  };

  const removeExistingFile = async (r: ResourceDto) => {
    const ok = await confirm({
      tone: "danger",
      title: t("lessonEditor.removeFileTitle"),
      message: (
        <>
          {t("lessonEditor.removeFileBodyPrefix")}{" "}
          <strong className="text-slate-800">{r.fileName}</strong>{" "}
          {t("lessonEditor.removeFileBodyMiddle")}{" "}
          <strong className="text-slate-800">{t("lessonEditor.removeFileBodySaveWord")}</strong>
          {t("lessonEditor.removeFileBodySuffix")}
        </>
      ),
      confirmText: t("lessonEditor.markForRemoval"),
    });
    if (!ok) return;
    setRemovedFileIds((prev) => (prev.includes(r.id) ? prev : [...prev, r.id]));
    markDirty();
  };

  const undoRemoveFile = (r: ResourceDto) => {
    setRemovedFileIds((prev) => prev.filter((id) => id !== r.id));
    markDirty();
  };

  const validate = () => {
    const next: Record<string, string> = {};
    const textOf = (html: string) => html.replace(/<[^>]*>/g, "").trim();
    const hasMedia = (html: string) => /<(img|iframe|table|hr)\b/i.test(html);
    if (type !== "LABEL" && !title.trim()) next.title = t("lessonEditor.errNameRequired");
    if ((type === "PAGE" || type === "LABEL") && !textOf(content) && !hasMedia(content)) {
      next.content = t("lessonEditor.errContentRequired");
    }
    if (type === "URL") {
      if (!externalUrl.trim()) next.externalUrl = t("lessonEditor.errUrlRequired");
      else if (!/^(https?:\/\/)?[^\s/$.?#].[^\s]*$/i.test(externalUrl.trim())) next.externalUrl = t("lessonEditor.errUrlInvalid");
    }
    if (type === "FILE" && keptFiles.length + pendingFiles.length === 0) next.files = t("lessonEditor.errPickOneFile");
    if (type === "FOLDER" && keptFiles.length + pendingFiles.length === 0) {
      next.files = t("lessonEditor.errPickAtLeastOneFile");
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSaveAssignment = async (mode: "course" | "draft") => {
    setSubmitError("");
    const nextErrors: Record<string, string> = {};
    if (!title.trim()) nextErrors.title = t("lessonEditor.errAssignTitleRequired");
    else if (title.trim().length > 255) nextErrors.title = t("lessonEditor.errAssignTitleMax");

    const parsedScore = Number(maxScore.trim());
    if (!Number.isFinite(parsedScore) || parsedScore < 0.01) {
      nextErrors.maxScore = t("lessonEditor.errMaxScoreMin");
    }

    const openDate = new Date(openAt);
    const dueDate = new Date(dueAt);
    if (Number.isNaN(openDate.getTime())) {
      nextErrors.openAt = t("lessonEditor.errOpenAtRequired");
    }
    if (Number.isNaN(dueDate.getTime())) {
      nextErrors.dueAt = t("lessonEditor.errDueAtRequired");
    }
    if (!Number.isNaN(openDate.getTime()) && !Number.isNaN(dueDate.getTime()) && dueDate <= openDate) {
      nextErrors.dueAt = t("lessonEditor.errDueAfterOpen");
    }
    if (!allowTextSubmission && !allowFileSubmission) {
      nextErrors.submissionTypes = t("lessonEditor.errSubmissionTypeRequired");
    }
    const cutoffDate = allowLateSubmission && cutoffAt ? new Date(cutoffAt) : null;
    if (cutoffDate && Number.isNaN(cutoffDate.getTime())) {
      nextErrors.cutoffAt = t("lessonEditor.errCutoffInvalid");
    } else if (cutoffDate && !Number.isNaN(dueDate.getTime()) && cutoffDate < dueDate) {
      nextErrors.cutoffAt = t("lessonEditor.errCutoffAfterDue");
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const targetMod = moduleId || targetModuleId;
    if (!targetMod) {
      setSubmitError(t("lessonEditor.errSelectTopic"));
      return;
    }

    const payload = {
      moduleId: targetMod,
      title: title.trim(),
      description: description.trim() || undefined,
      maxScore: parsedScore,
      openAt: openDate.toISOString(),
      dueAt: dueDate.toISOString(),
      allowTextSubmission,
      allowFileSubmission,
      allowLateSubmission,
      cutoffAt: cutoffDate ? cutoffDate.toISOString() : null,
      manualGradeRelease,
    };

    setSaving(mode);
    try {
      if (assignmentId) {
        try {
          await updateAssignment(courseId, assignmentId, payload);
        } catch (err) {
          if (!(err instanceof ApiError && err.status === 409 && /quy đổi/i.test(err.message))) throw err;
          const rescale = await confirm({
            tone: "warning",
            title: t("lessonEditor.rescaleTitle"),
            message: (
              <>
                {err.message}
                <br />
                <strong>{t("lessonEditor.rescaleWord")}</strong>{t("lessonEditor.rescaleExplain")}{" "}
                <strong>{t("lessonEditor.keepWord")}</strong>{t("lessonEditor.keepExplain")}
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
      setDirty(false);
      router.push(`${coursePath}#module-section-${targetMod}`);
    } catch (err) {
      setSubmitError(formatAssignmentApiError(err, t("lessonEditor.errSaveAssign")));
    } finally {
      setSaving(null);
    }
  };

  const toggleBankQuestion = (question: QuestionBankQuestionDto) => {
    const alreadyChosen = chosenQuestions.find((q) => q.questionId === question.id);
    if (alreadyChosen) {
      setChosenQuestions((prev) => prev.filter((q) => q.questionId !== question.id));
      markDirty();
      return;
    }
    setChosenQuestions((prev) => [
      ...prev,
      {
        questionId: question.id,
        content: question.content,
        questionType: question.questionType,
        choices: question.choices.map((choice) => ({
          content: choice.content,
          isCorrect: choice.isCorrect,
        })),
        maxScore: String(Number(question.defaultScore) || question.defaultScore),
      },
    ]);
    markDirty();
  };

  const updateChosenScore = (questionId: string, value: string) => {
    setChosenQuestions((prev) =>
      prev.map((q) => (q.questionId === questionId ? { ...q, maxScore: value } : q)),
    );
    markDirty();
  };

  const roundScore = (value: number) => Math.round(value * 100) / 100;
  const normalizeChosenScore = (questionId: string) => {
    setChosenQuestions((prev) =>
      prev.map((q) => {
        if (q.questionId !== questionId) return q;
        const score = Number(q.maxScore);
        if (!Number.isFinite(score) || score < 0.01) return q;
        const rounded = roundScore(score);
        return rounded === score ? q : { ...q, maxScore: String(rounded) };
      }),
    );
  };

  const removeChosenQuestion = (question: ChosenQuizQuestion) => {
    setChosenQuestions((prev) => prev.filter((q) => q.questionId !== question.questionId));
    markDirty();
  };

  const createBankQuestion = async () => {
    setNewQuestionError("");
    const trimmedContent = newQuestionContent.trim();
    if (!trimmedContent) {
      setNewQuestionError(t("lessonEditor.errQContentRequired"));
      return;
    }
    if (newQuestionChoices.length < 2) {
      setNewQuestionError(t("lessonEditor.errQMinChoices"));
      return;
    }
    const choices = newQuestionChoices.map((choice) => ({
      content: choice.content.trim(),
      isCorrect: choice.isCorrect,
    }));
    if (choices.some((c) => !c.content)) {
      setNewQuestionError(t("lessonEditor.errQChoiceEmpty"));
      return;
    }
    const correctCount = choices.filter((choice) => choice.isCorrect).length;
    if (correctCount === 0) {
      setNewQuestionError(t("lessonEditor.errQNeedCorrect"));
      return;
    }
    if (newQuestionType === "SINGLE" && correctCount !== 1) {
      setNewQuestionError(t("lessonEditor.errQSingleOneCorrect"));
      return;
    }
    if (newQuestionType === "MULTIPLE" && correctCount < 2) {
      setNewQuestionError(t("lessonEditor.errQMultiTwoCorrect"));
      return;
    }
    const score = Number(newQuestionScore);
    if (!Number.isFinite(score) || score < 0.01) {
      setNewQuestionError(t("lessonEditor.errQScoreMin"));
      return;
    }

    setCreatingQuestion(true);
    try {
      const targetSetId = newQuestionSetId ? newQuestionSetId : undefined;
      const created = await createQuestionBankQuestion({
        content: trimmedContent,
        questionType: newQuestionType,
        defaultScore: score,
        ...(targetSetId ? { setId: targetSetId } : {}),
        choices,
      });
      setBankQuestions((prev) => [created, ...prev]);
      if (targetSetId) {
        setBankSets((prev) =>
          prev.map((s) =>
            s.id === targetSetId
              ? { ...s, questionCount: s.questionCount + 1 }
              : s
          )
        );
      }
      setChosenQuestions((prev) => [
        ...prev,
        {
          questionId: created.id,
          content: created.content,
          questionType: created.questionType,
          choices: created.choices.map((choice) => ({
            content: choice.content,
            isCorrect: choice.isCorrect,
          })),
          maxScore: String(score),
        },
      ]);
      setNewQuestionContent("");
      setNewQuestionType("SINGLE");
      setNewQuestionScore("1");
      setNewQuestionSetId("");
      setNewQuestionChoices([
        { content: "", isCorrect: true },
        { content: "", isCorrect: false },
      ]);
      setNewQuestionOpen(false);
      markDirty();
    } catch (err) {
      setNewQuestionError(formatQuizApiError(err, t("lessonEditor.errCreateQuestion")));
    } finally {
      setCreatingQuestion(false);
    }
  };

  const handleSaveQuiz = async (mode: "course" | "draft") => {
    setSubmitError("");
    if (quizLocked) {
      setSubmitError(t("lessonEditor.errQuizClosedLocked"));
      return;
    }

    const nextErrors: Record<string, string> = {};
    if (!title.trim()) nextErrors.title = t("lessonEditor.errQuizTitleRequired");
    else if (title.trim().length > 255) {
      nextErrors.title = t("lessonEditor.errQuizTitleMax");
    }

    const openDate = new Date(openAt);
    const dueDate = new Date(dueAt);
    if (Number.isNaN(openDate.getTime())) {
      nextErrors.openAt = t("lessonEditor.errQuizOpenRequired");
    }
    if (Number.isNaN(dueDate.getTime())) {
      nextErrors.dueAt = t("lessonEditor.errQuizDueRequired");
    }
    if (
      !Number.isNaN(openDate.getTime()) &&
      !Number.isNaN(dueDate.getTime()) &&
      dueDate <= openDate
    ) {
      nextErrors.dueAt = t("lessonEditor.errQuizDueAfterOpen");
    }

    const duration = quizDuration.trim() ? Number(quizDuration) : undefined;
    if (duration !== undefined && (!Number.isInteger(duration) || duration < 1)) {
      nextErrors.duration = t("lessonEditor.errDurationPositive");
    }
    const attempts = Number(quizMaxAttempts);
    if (!Number.isInteger(attempts) || attempts < 1) {
      nextErrors.maxAttempts = t("lessonEditor.errMaxAttemptsPositive");
    }

    const invalidScore = chosenQuestions.find((q) => {
      const score = Number(q.maxScore);
      return !Number.isFinite(score) || score < 0.01;
    });
    if (invalidScore) {
      nextErrors.scores = t("lessonEditor.errQuestionScoreMin");
    }
    if (mode === "course" && chosenQuestions.length === 0 && !quizEditPublished) {
      nextErrors.questions = t("lessonEditor.errQuizNeedQuestions");
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      if (nextErrors.questions || nextErrors.scores) setQuizTab("questions");
      return;
    }

    const targetMod = moduleId || targetModuleId;
    if (!targetMod) {
      setSubmitError(t("lessonEditor.errSelectTopic"));
      return;
    }

    const payload = {
      moduleId: targetMod,
      title: title.trim(),
      instructions: quizInstructions.trim(),
      openAt: openDate.toISOString(),
      dueAt: dueDate.toISOString(),
      durationMinutes: duration,
      maxAttempts: attempts,
      ...(quizEditPublished ? {} : { scoringEnabled: quizScoring }),
      answerReview: quizAnswerReview,
      allowResponseReview: quizAllowResponseReview,
      attemptGrading: quizAttemptGrading,
      shuffleQuestions: quizShuffleQuestions,
      shuffleChoices: quizShuffleChoices,
    };

    const saveQuizConfig = async (id: string) => {
      try {
        await updateQuiz(courseId, id, payload);
      } catch (err) {
        if (!isAnswersExposedError(err)) throw err;
        const ok = await confirm({
          tone: "warning",
          title: t("lessonEditor.answersExposedTitle"),
          message: t("lessonEditor.answersExposedUpdateMsg"),
          confirmText: t("lessonEditor.continueAnyway"),
          cancelText: t("lessonEditor.cancel"),
        });
        if (!ok) throw err;
        await updateQuiz(courseId, id, { ...payload, acknowledgeAnswerExposure: true });
      }
    };

    setSaving(mode);
    try {
      if (quizEditPublished && quizId) {
        await saveQuizConfig(quizId);
        toast.success(
          t("lessonEditor.toastQuizUpdatedTitle"),
          t("lessonEditor.toastQuizUpdatedMsg"),
        );
        setDirty(false);
        router.push(`${coursePath}/quizzes/${quizId}`);
        return;
      }

      let savedQuizId = quizId;
      if (savedQuizId) {
        await saveQuizConfig(savedQuizId);
      } else {
        const created = await createQuiz(courseId, payload);
        savedQuizId = created.id;
      }

      await replaceQuizQuestions(courseId, savedQuizId, {
        questions: chosenQuestions.map((question, index) => ({
          questionId: question.questionId,
          maxScore: roundScore(Number(question.maxScore)),
          orderIndex: index + 1,
        })),
      });

      if (mode === "course") {
        await publishQuiz(courseId, savedQuizId);
        toast.success(t("lessonEditor.toastQuizPublishedTitle"), t("lessonEditor.toastQuizPublishedMsg"));
      } else {
        toast.success(t("lessonEditor.toastQuizDraftTitle"), t("lessonEditor.toastQuizDraftMsg"));
      }

      setDirty(false);
      router.push(`${coursePath}#module-section-${targetMod}`);
    } catch (err) {
      setSubmitError(formatQuizApiError(err, t("lessonEditor.errSaveQuiz")));
    } finally {
      setSaving(null);
    }
  };

  const handleSave = async (mode: "course" | "draft") => {
    if (!type || type === "ASSIGNMENT" || type === "QUIZ" || !validate()) return;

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

    setSaving(mode);
    setSubmitError("");

    const targetStatus: LessonPayload["status"] = mode === "draft" ? "DRAFT" : visible ? "PUBLISHED" : "DRAFT";
    const isFileType = type === "FILE" || type === "FOLDER";
    const publishAfterUpload = !(isEdit && lessonId) && isFileType && targetStatus === "PUBLISHED";
    const payload: LessonPayload = {
      title: title.trim(),
      description,
      content: type === "PAGE" || type === "LABEL" ? content : undefined,
      externalUrl: type === "URL" ? externalUrl.trim() : undefined,
      settings,
      status: publishAfterUpload ? "DRAFT" : targetStatus,
    };
    const saveFiles = async (id: string, lessonPayload: LessonPayload, remove: string[]) => {
      setUploadProgress(0);
      await saveLessonFileContent(id, lessonPayload, pendingFiles, remove, setUploadProgress);
    };

    let createdId = newLessonDraftId.current;
    try {
      if (isEdit && lessonId) {
        if (isFileType && (pendingFiles.length || removedFileIds.length)) {
          await saveFiles(lessonId, payload, removedFileIds);
        } else {
          await updateLesson(lessonId, payload);
        }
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
      setDirty(false);

      if (mode === "draft") {
        toast.success(t("lessonEditor.toastDraftSavedTitle"), t("lessonEditor.toastDraftSavedMsg"));
      }
      router.push(`${coursePath}#module-section-${targetModuleId}`);
    } catch (err) {
      const message = (err as Error)?.message || t("lessonEditor.errSaveFallback");
      if (createdId) {
        setSubmitError(t("lessonEditor.errSaveRetrySuffix", { message }));
      } else {
        setSubmitError(message);
      }
      setUploadProgress(null);
      setSaving(null);
    }
  };

  const leaveTo = async (href: string) => {
    if (
      dirty &&
      !(await confirm({
        tone: "warning",
        title: t("lessonEditor.discardChangesTitle"),
        message: t("lessonEditor.discardChangesMsg"),
        confirmText: t("lessonEditor.discardConfirm"),
        cancelText: t("lessonEditor.keepEditing"),
      }))
    )
      return;
    setDirty(false);
    router.push(href);
  };
  const handleCancel = () => leaveTo(isEdit && lessonId ? `${coursePath}/lessons/${lessonId}` : backToCourse);

  const typeInfo =
    type === "ASSIGNMENT"
      ? ASSIGNMENT_ITEM
      : type === "QUIZ"
        ? QUIZ_ITEM
        : type
          ? CHOOSER_ITEMS.find((i) => i.type === type)
          : undefined;

  return (
    <CourseShell
      course={course}
      role="TEACHER"
      backHref="/teacher/content/courses"
      activeModuleId={targetModuleId}
      activeLessonId={lessonId}
    >
      <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
        <CourseHero
          eyebrow={{
            icon: meta?.icon,
            primary: course?.name ?? t("lessonEditor.courseFallback"),
            primaryHref: coursePath,
            secondary: targetModule?.title,
            secondaryHref: backToCourse,
          }}
          onNavigate={leaveTo}
          title={
            !type
              ? t("lessonEditor.addActivityHeading")
              : isEdit
                ? title || (isAssignment ? t("lessonEditor.editAssignFallback") : lesson?.title) || t("lessonEditor.editFallback")
                : t("lessonEditor.addNewPrefix", { label: meta?.label ?? "" })
          }
          stats={
            !type
              ? [
                  {
                    dot: "sky",
                    label: t("lessonEditor.intoTopicStat", { topic: targetModule?.title ?? "—" }),
                  },
                  {
                    dot: "amber",
                    label: t("lessonEditor.availableTypesStat", { count: CHOOSER_ITEMS.filter((i) => i.type).length }),
                  },
                ]
              : [
                  { dot: "sky", label: t("lessonEditor.intoTopicStat", { topic: targetModule?.title ?? "—" }) },
                  { dot: "amber", label: meta?.label ?? "" },
                  dirty
                    ? { dot: "rose", label: t("lessonEditor.unsavedChangesStat") }
                    : {
                        dot: "emerald",
                        label: isEdit ? t("lessonEditor.editingStat") : t("lessonEditor.newItemStat"),
                      },
                ]
          }
          brandTag={meta?.label ?? t("lessonEditor.activityFallback")}
          status={{
            caption: t("lessonEditor.modeCaption"),
            label: isEdit ? t("lessonEditor.editingStat") : t("lessonEditor.newItemStat"),
            tone: "sky",
          }}
          actions={
            isEdit && lesson ? (
              <HeroButton href={`${coursePath}/lessons/${lesson.id}`}>
                <Eye className="h-4 w-4" /> {t("lessonEditor.viewCurrentPage")}
              </HeroButton>
            ) : isEdit && quizId ? (
              <HeroButton href={`${coursePath}/quizzes/${quizId}`}>
                <Eye className="h-4 w-4" /> {t("lessonEditor.viewQuizBtn")}
              </HeroButton>
            ) : isEdit && assignmentId ? (
              <HeroButton href={`${coursePath}/assignments/${assignmentId}`}>
                <Eye className="h-4 w-4" /> {t("lessonEditor.viewAssignBtn")}
              </HeroButton>
            ) : type ? (
              <HeroButton href={`/teacher/content/courses/${courseId}/lessons/new?section=${targetModuleId}`}>
                <RefreshCw className="h-4 w-4" /> {t("lessonEditor.changeTypeBtn")}
              </HeroButton>
            ) : undefined
          }
        />
      </div>

      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
        {course?.status === "ARCHIVED" ? (
          <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-xs">
            <div className="grid h-16 w-16 place-items-center rounded-2xl bg-slate-100 text-slate-500">
              <Archive className="h-8 w-8" />
            </div>
            <p className="mt-4 text-[18px] font-bold text-slate-900">{t("lessonEditor.archivedHeading")}</p>
            <p className="mt-1 max-w-md text-[14px] text-slate-500">
              {t("lessonEditor.archivedBody")}
            </p>
            <button
              type="button"
              onClick={() => router.push(coursePath)}
              className="mt-5 rounded-xl bg-brand px-5 py-2.5 text-[14px] font-semibold text-white hover:bg-brand-hover"
            >
              {t("lessonEditor.backToCourseBtn")}
            </button>
          </div>
        ) : loadError ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">{loadError}</div>
        ) : isEdit && !isAssignment && !isQuiz && !lesson ? (
          <div className="grid place-items-center rounded-2xl bg-white py-20">
            <Loader2 className="h-6 w-6 animate-spin text-brand" />
          </div>
        ) : !type ? (
          <ActivityChooser
            onSelect={(selected) =>
              router.replace(`/teacher/content/courses/${courseId}/lessons/new?section=${targetModuleId}&type=${selected}`)
            }
            onSelectAssign={() =>
              router.replace(`/teacher/content/courses/${courseId}/lessons/new?section=${targetModuleId}&type=ASSIGNMENT`)
            }
            onSelectQuiz={() =>
              router.replace(`/teacher/content/courses/${courseId}/lessons/new?section=${targetModuleId}&type=QUIZ`)
            }
          />
        ) : (
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
            {isAssignment ? (
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveAssignment("course");
                }}
                className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
              >
                {assignmentStatus === "PUBLISHED" && (
                  <div className="flex items-start gap-3 border-b border-sky-200 bg-sky-50 px-6 py-3.5 text-[13.5px] text-sky-900">
                    <Eye className="mt-0.5 h-4.5 w-4.5 shrink-0 text-sky-600" />
                    <span>
                      {t("lessonEditor.publishedAssignBannerPrefix")}{" "}
                      <b>{t("lessonEditor.publishedAssignBannerStrong")}</b>{" "}
                      {t("lessonEditor.publishedAssignBannerSuffix")}
                    </span>
                  </div>
                )}
                <Fieldset title={t("lessonEditor.sectionGeneral")}>
                  <Field label={t("lessonEditor.assignNameLabel")} required error={errors.title}>
                    <input
                      value={title}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        setErrors((er) => ({ ...er, title: "" }));
                        markDirty();
                      }}
                      maxLength={255}
                      placeholder={t("lessonEditor.assignNamePlaceholder")}
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
                    />
                  </Field>

                  {course && (
                    <Field label={t("lessonEditor.topicLabel")} required>
                      <select
                        value={targetModuleId}
                        onChange={(e) => {
                          setModuleId(e.target.value);
                          markDirty();
                        }}
                        className={selectClass}
                      >
                        {course.modules.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.title}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}

                  <Field label={t("lessonEditor.descAndGuideLabel")}>
                    <RichTextEditor
                      value={description}
                      onChange={(html) => {
                        setDescription(html);
                        markDirty();
                      }}
                      onUploadImage={(file) => uploadContentImage(courseId, file)}
                      onUploadAttachment={(file) => uploadContentAttachment(courseId, file)}
                      placeholder={t("lessonEditor.assignDescPlaceholder")}
                      minHeight={180}
                    />
                  </Field>
                </Fieldset>

                <Fieldset title={t("lessonEditor.sectionTimeAndScore")}>
                  <Field
                    label={t("lessonEditor.maxScoreLabel")}
                    required
                    error={errors.maxScore}
                    hint={t("lessonEditor.maxScoreHint")}
                  >
                    <input
                      type="number"
                      step="any"
                      min="0.01"
                      value={maxScore}
                      onChange={(e) => {
                        setMaxScore(e.target.value);
                        setErrors((er) => ({ ...er, maxScore: "" }));
                        markDirty();
                      }}
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
                    />
                  </Field>

                  <Field label={t("lessonEditor.submissionWindowLabel")} required error={errors.openAt || errors.dueAt}>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block">
                        <span className="text-[13px] font-medium text-slate-600">{t("lessonEditor.openTimeLabel")}</span>
                        <input
                          type="datetime-local"
                          value={openAt}
                          onChange={(e) => {
                            setOpenAt(e.target.value);
                            setErrors((er) => ({ ...er, openAt: "" }));
                            markDirty();
                          }}
                          className={`mt-1.5 h-10 w-full rounded-lg border px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-blue-100 ${
                            errors.openAt ? "border-red-400" : "border-slate-300"
                          }`}
                        />
                        <span className="mt-1.5 block text-[12.5px] text-slate-500">{t("lessonEditor.openTimeHint")}</span>
                      </label>
                      <label className="block">
                        <span className="text-[13px] font-medium text-slate-600">{t("lessonEditor.dueTimeLabel")}</span>
                        <input
                          type="datetime-local"
                          value={dueAt}
                          onChange={(e) => {
                            setDueAt(e.target.value);
                            setErrors((er) => ({ ...er, dueAt: "" }));
                            markDirty();
                          }}
                          className={`mt-1.5 h-10 w-full rounded-lg border px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-blue-100 ${
                            errors.dueAt ? "border-red-400" : "border-slate-300"
                          }`}
                        />
                        <span className="mt-1.5 block text-[12.5px] text-slate-500">{t("lessonEditor.dueTimeHint")}</span>
                      </label>
                    </div>
                  </Field>
                </Fieldset>

                <Fieldset title={t("lessonEditor.sectionSubmissionOpts")}>
                  <Field
                    label={t("lessonEditor.submissionTypesLabel")}
                    required
                    error={errors.submissionTypes}
                  >
                    <p className="mb-2.5 text-[12.5px] text-slate-500">
                      {t("lessonEditor.submissionTypesLead")}
                    </p>
                    <div className="space-y-3">
                      <Checkbox
                        checked={allowTextSubmission}
                        onChange={(v) => {
                          setAllowTextSubmission(v);
                          setErrors((er) => ({ ...er, submissionTypes: "" }));
                          markDirty();
                        }}
                        label={t("lessonEditor.textSubLabel")}
                        hint={t("lessonEditor.textSubHint")}
                      />
                      <Checkbox
                        checked={allowFileSubmission}
                        onChange={(v) => {
                          setAllowFileSubmission(v);
                          setErrors((er) => ({ ...er, submissionTypes: "" }));
                          markDirty();
                        }}
                        label={t("lessonEditor.fileSubLabel")}
                        hint={t("lessonEditor.fileSubHint")}
                      />
                    </div>
                  </Field>

                  <Field label={t("lessonEditor.lateSubSectionLabel")}>
                    <Checkbox
                      checked={allowLateSubmission}
                      onChange={(v) => {
                        setAllowLateSubmission(v);
                        markDirty();
                      }}
                      label={t("lessonEditor.allowLateLabel")}
                      hint={t("lessonEditor.allowLateHint")}
                    />
                    {allowLateSubmission && (
                      <label className="mt-3 block max-w-sm">
                        <span className="text-[13px] font-medium text-slate-600">{t("lessonEditor.cutoffLabel")}</span>
                        <input
                          type="datetime-local"
                          value={cutoffAt}
                          min={dueAt || undefined}
                          onChange={(e) => {
                            setCutoffAt(e.target.value);
                            setErrors((er) => ({ ...er, cutoffAt: "" }));
                            markDirty();
                          }}
                          className={`mt-1.5 h-10 w-full rounded-lg border px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-blue-100 ${
                            errors.cutoffAt ? "border-red-400" : "border-slate-300"
                          }`}
                        />
                        <span className={`mt-1.5 block text-[12.5px] ${errors.cutoffAt ? "text-red-600" : "text-slate-500"}`}>
                          {errors.cutoffAt || t("lessonEditor.cutoffHint")}
                        </span>
                      </label>
                    )}
                  </Field>

                  <Field label={t("lessonEditor.gradeReleaseSection")}>
                    <Checkbox
                      checked={manualGradeRelease}
                      onChange={(v) => {
                        setManualGradeRelease(v);
                        markDirty();
                      }}
                      label={t("lessonEditor.manualReleaseLabel")}
                      hint={t("lessonEditor.manualReleaseHint")}
                    />
                  </Field>
                </Fieldset>

                <div className="flex flex-wrap items-center justify-center gap-2.5 border-t border-slate-200 bg-slate-50/70 px-6 py-4">
                  {submitError && (
                    <p className="mb-1 flex w-full items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">
                      <AlertCircle className="h-4 w-4 shrink-0" /> {submitError}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={!!saving}
                    className="flex items-center gap-2 rounded-lg bg-brand px-5 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover disabled:opacity-60"
                  >
                    {saving === "course" && <Loader2 className="h-4 w-4 animate-spin" />}
                    {isEdit ? t("lessonEditor.saveChangesBtn") : t("lessonEditor.saveAndPublishBtn")}
                  </button>
                  {!isEdit && (
                    <button
                      type="button"
                      disabled={!!saving}
                      onClick={() => void handleSaveAssignment("draft")}
                      title={t("lessonEditor.saveDraftTitle")}
                      className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-[14px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      {saving === "draft" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FilePen className="h-4 w-4" />}
                      {t("lessonEditor.saveDraftBtn")}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!!saving}
                    onClick={handleCancel}
                    className="rounded-lg px-5 py-2.5 text-[14px] font-semibold text-slate-600 hover:bg-slate-200/60 disabled:opacity-60"
                  >
                    {t("lessonEditor.cancel")}
                  </button>
                </div>
              </form>
            ) : isQuiz ? (
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveQuiz(quizEditDraft ? "draft" : "course");
                }}
                className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
              >
                {quizLocked && (
                  <div className="flex items-start gap-3 border-b border-amber-200 bg-amber-50 px-6 py-3.5 text-[13.5px] text-amber-900">
                    <AlertCircle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-amber-600" />
                    <span>{t("lessonEditor.quizClosedBanner")}</span>
                  </div>
                )}
                {quizEditPublished && (
                  <div className="flex items-start gap-3 border-b border-sky-200 bg-sky-50 px-6 py-3.5 text-[13.5px] text-sky-900">
                    <Eye className="mt-0.5 h-4.5 w-4.5 shrink-0 text-sky-600" />
                    <span>
                      {t("lessonEditor.quizPublishedBannerPrefix")}{" "}
                      <b>{t("lessonEditor.quizPublishedBannerStrong")}</b>{" "}
                      {t("lessonEditor.quizPublishedBannerSuffix")}
                    </span>
                  </div>
                )}

                <div className="flex gap-1 border-b border-slate-200 bg-slate-50/70 px-6 py-2.5">
                  {[
                    { key: "config" as const, label: t("lessonEditor.tabConfig"), icon: ClipboardList },
                    { key: "questions" as const, label: t("lessonEditor.tabQuestions", { count: chosenQuestions.length }), icon: ListChecks },
                  ].map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => {
                        setQuizTab(tab.key);
                        setErrors((er) => ({ ...er, questions: "", scores: "" }));
                      }}
                      className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13.5px] font-semibold transition ${
                        quizTab === tab.key
                          ? "bg-white text-brand shadow-xs"
                          : "text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      <tab.icon className="h-4 w-4" />
                      {tab.label}
                    </button>
                  ))}
                </div>

                {quizTab === "config" ? (
                  <>
                    <Fieldset title={t("lessonEditor.sectionGeneral")}>
                      <Field label={t("lessonEditor.quizNameLabel")} required error={errors.title}>
                        <input
                          value={title}
                          onChange={(e) => {
                            setTitle(e.target.value);
                            setErrors((er) => ({ ...er, title: "" }));
                            markDirty();
                          }}
                          maxLength={255}
                          disabled={quizLocked}
                          placeholder={t("lessonEditor.quizNamePlaceholder")}
                          className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-500"
                        />
                      </Field>

                      {course && (
                        <Field label={t("lessonEditor.topicLabel")} required>
                          <select
                            value={targetModuleId}
                            onChange={(e) => {
                              setModuleId(e.target.value);
                              markDirty();
                            }}
                            disabled={quizLocked}
                            className={selectClass}
                          >
                            {course.modules.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.title}
                              </option>
                            ))}
                          </select>
                        </Field>
                      )}

                      <Field label={t("lessonEditor.instructionsLabel")}>
                        <div className={quizLocked ? "pointer-events-none opacity-60" : ""}>
                          <RichTextEditor
                            value={quizInstructions}
                            onChange={(html) => {
                              setQuizInstructions(html);
                              markDirty();
                            }}
                            onUploadImage={(file) => uploadContentImage(courseId, file)}
                            onUploadAttachment={(file) => uploadContentAttachment(courseId, file)}
                            placeholder={t("lessonEditor.instructionsPlaceholder")}
                            minHeight={160}
                          />
                        </div>
                      </Field>
                    </Fieldset>

                    <Fieldset title={t("lessonEditor.sectionQuizTiming")}>
                      <Field label={t("lessonEditor.quizWindowLabel")} required error={errors.openAt || errors.dueAt}>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <label className="block">
                            <span className="text-[13px] font-medium text-slate-600">{t("lessonEditor.openTimeLabel")}</span>
                            <input
                              type="datetime-local"
                              value={openAt}
                              onChange={(e) => {
                                setOpenAt(e.target.value);
                                setErrors((er) => ({ ...er, openAt: "" }));
                                markDirty();
                              }}
                              disabled={quizLocked}
                              className={`mt-1.5 h-10 w-full rounded-lg border px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-500 ${
                                errors.openAt ? "border-red-400" : "border-slate-300"
                              }`}
                            />
                            <span className="mt-1.5 block text-[12.5px] text-slate-500">
                              {t("lessonEditor.quizOpenHint")}
                            </span>
                          </label>
                          <label className="block">
                            <span className="text-[13px] font-medium text-slate-600">{t("lessonEditor.quizCloseLabel")}</span>
                            <input
                              type="datetime-local"
                              value={dueAt}
                              onChange={(e) => {
                                setDueAt(e.target.value);
                                setErrors((er) => ({ ...er, dueAt: "" }));
                                markDirty();
                              }}
                              disabled={quizLocked}
                              className={`mt-1.5 h-10 w-full rounded-lg border px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-500 ${
                                errors.dueAt ? "border-red-400" : "border-slate-300"
                              }`}
                            />
                            <span className="mt-1.5 block text-[12.5px] text-slate-500">
                              {t("lessonEditor.quizCloseHint")}
                            </span>
                          </label>
                        </div>
                      </Field>

                      <Field
                        label={t("lessonEditor.durationLabel")}
                        error={errors.duration}
                        hint={t("lessonEditor.durationHint")}
                      >
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={quizDuration}
                          onChange={(e) => {
                            setQuizDuration(e.target.value);
                            setErrors((er) => ({ ...er, duration: "" }));
                            markDirty();
                          }}
                          disabled={quizLocked}
                          placeholder={t("lessonEditor.durationPlaceholder")}
                          className="h-10 w-full max-w-sm rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-500"
                        />
                      </Field>

                      <Field
                        label={t("lessonEditor.maxAttemptsLabel")}
                        required
                        error={errors.maxAttempts}
                        hint={t("lessonEditor.maxAttemptsHint")}
                      >
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={quizMaxAttempts}
                          onChange={(e) => {
                            setQuizMaxAttempts(e.target.value);
                            setErrors((er) => ({ ...er, maxAttempts: "" }));
                            markDirty();
                          }}
                          disabled={quizLocked}
                          className="h-10 w-full max-w-sm rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-500"
                        />
                      </Field>

                      {Number(quizMaxAttempts) >= 2 && (
                        <Field
                          label={t("lessonEditor.gradingMethodLabel")}
                          required
                          hint={t("lessonEditor.gradingMethodHint")}
                        >
                          <div className="grid gap-2 sm:grid-cols-3">
                            {ATTEMPT_GRADING_OPTIONS.map((opt) => {
                              const active = quizAttemptGrading === opt.value;
                              return (
                                <label
                                  key={opt.value}
                                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3.5 py-3 transition ${
                                    active ? "border-brand bg-blue-50/60 ring-2 ring-blue-100" : "border-slate-200 hover:border-slate-300"
                                  } ${quizLocked ? "cursor-not-allowed opacity-60" : ""}`}
                                >
                                  <input
                                    type="radio"
                                    name="attemptGrading"
                                    value={opt.value}
                                    checked={active}
                                    disabled={quizLocked}
                                    onChange={() => {
                                      setQuizAttemptGrading(opt.value);
                                      markDirty();
                                    }}
                                    className="mt-0.5 h-4 w-4 border-slate-300 text-brand focus:ring-brand"
                                  />
                                  <span>
                                    <span className="block text-[13.5px] font-semibold text-slate-800">{opt.label}</span>
                                    <span className="mt-0.5 block text-[12px] leading-snug text-slate-500">{opt.hint}</span>
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </Field>
                      )}
                    </Fieldset>

                    <Fieldset title={t("lessonEditor.sectionShuffle")}>
                      <Field
                        label={t("lessonEditor.antiCheatLabel")}
                        hint={t("lessonEditor.antiCheatHint")}
                      >
                        <div className="space-y-3">
                          <Checkbox
                            checked={quizShuffleQuestions}
                            onChange={(v) => {
                              setQuizShuffleQuestions(v);
                              markDirty();
                            }}
                            disabled={quizLocked}
                            label={t("lessonEditor.shuffleQuestionsLabel")}
                          />
                          <Checkbox
                            checked={quizShuffleChoices}
                            onChange={(v) => {
                              setQuizShuffleChoices(v);
                              markDirty();
                            }}
                            disabled={quizLocked}
                            label={t("lessonEditor.shuffleChoicesLabel")}
                          />
                        </div>
                      </Field>
                    </Fieldset>

                    <Fieldset title={t("lessonEditor.sectionScoringOpts")}>
                      <Field label={t("lessonEditor.scoringFieldLabel")}>
                        <div className="space-y-3">
                          <Checkbox
                            checked={quizScoring}
                            onChange={(v) => {
                              setQuizScoring(v);
                              markDirty();
                            }}
                            disabled={quizQuestionsLocked}
                            label={t("lessonEditor.syncGradebookLabel")}
                            hint={t("lessonEditor.syncGradebookHint")}
                          />
                          <Checkbox
                            checked={quizAllowResponseReview}
                            onChange={(v) => {
                              setQuizAllowResponseReview(v);
                              markDirty();
                            }}
                            disabled={quizLocked}
                            label={t("lessonEditor.allowResponseReviewLabel")}
                            hint={t("lessonEditor.allowResponseReviewHint")}
                          />
                          <label className="block">
                            <span className="text-[13px] font-medium text-slate-600">{t("lessonEditor.revealAnswersLabel")}</span>
                            <select
                              value={quizAnswerReview}
                              disabled={quizLocked}
                              onChange={(e) => {
                                setQuizAnswerReview(e.target.value as AnswerReviewMode);
                                markDirty();
                              }}
                              className="mt-1.5 h-10 w-full max-w-sm rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-blue-100 disabled:bg-slate-50"
                            >
                              {ANSWER_REVIEW_MODES.map((mode) => (
                                <option key={mode} value={mode}>
                                  {ANSWER_REVIEW_LABEL[mode]}
                                </option>
                              ))}
                            </select>
                            <span className="mt-1.5 block text-[12.5px] text-slate-500">
                              {t("lessonEditor.revealAnswersHint")}
                            </span>
                          </label>
                        </div>
                      </Field>
                    </Fieldset>
                  </>
                ) : (
                  <div className="space-y-5 px-6 py-5">
                    {(errors.questions || errors.scores) && (
                      <p className="flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        {errors.questions || errors.scores}
                      </p>
                    )}

                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-[15px] font-bold text-slate-900">
                          {t("lessonEditor.questionsInQuizHeading", { count: chosenQuestions.length })}
                        </p>
                        <p className="mt-0.5 text-[13px] text-slate-500">
                          {t("lessonEditor.totalScoreText")}{" "}
                          <span className="font-semibold text-slate-700">
                            {Number.isInteger(quizScoreTotal) ? quizScoreTotal : quizScoreTotal.toFixed(2)}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={quizQuestionsLocked}
                        onClick={() => {
                          setNewQuestionError("");
                          setNewQuestionSetId(
                            bankSetFilter !== "all" && bankSetFilter !== "unfiled"
                              ? bankSetFilter
                              : ""
                          );
                          setNewQuestionOpen(true);
                        }}
                        className="flex items-center gap-1.5 rounded-lg border border-brand bg-blue-50 px-3.5 py-2 text-[13.5px] font-semibold text-brand hover:bg-blue-100 disabled:opacity-50"
                      >
                        <Plus className="h-4 w-4" /> {t("lessonEditor.newQuestionBtn")}
                      </button>
                    </div>

                    {chosenQuestions.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-5 py-10 text-center">
                        <ListChecks className="mx-auto h-8 w-8 text-slate-400" />
                        <p className="mt-2 text-[14px] font-semibold text-slate-700">{t("lessonEditor.emptyQuizQuestionsTitle")}</p>
                        <p className="mt-1 text-[13px] text-slate-500">
                          {t("lessonEditor.emptyQuizQuestionsHint")}
                        </p>
                      </div>
                    ) : (
                      <ol className="space-y-3">
                        {chosenQuestions.map((question, index) => (
                          <li
                            key={question.questionId}
                            className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                          >
                            <div className="flex items-start gap-3">
                              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-[12.5px] font-bold text-slate-600">
                                {index + 1}
                              </span>
                              <div className="min-w-0 flex-1">
                                <QuestionContent content={question.content} className="text-[14px] font-semibold text-slate-900" />
                                <p className="mt-0.5 text-[12px] font-medium text-slate-600">
                                  {question.questionType === "MULTIPLE" ? t("lessonEditor.multipleCorrect") : t("lessonEditor.singleCorrect")}
                                </p>
                                <ul className="mt-2 space-y-1">
                                  {question.choices.map((choice, choiceIndex) => (
                                    <li
                                      key={`${question.questionId}-${choiceIndex}`}
                                      className="flex items-start gap-1.5 text-[13px] text-slate-600"
                                    >
                                      {choice.isCorrect ? (
                                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                      ) : (
                                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" />
                                      )}
                                      <span className={choice.isCorrect ? "font-medium text-slate-800" : ""}>
                                        {choice.content}
                                      </span>
                                      {choice.isCorrect && (
                                        <span className="ml-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-emerald-700">
                                          {t("lessonEditor.correctBadge")}
                                        </span>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                                {quizEditDraft && question.quizQuestionId && <QuizSkill
                                  courseId={courseId} questionId={question.quizQuestionId} skill={question.skill}
                                  catalog={skillCatalog} onSaved={(name) => {
                                    setSkillCatalog((old) => old.includes(name) ? old : [...old, name]);
                                    setChosenQuestions((old) => old.map((row) => row.questionId === question.questionId ? { ...row, skill: name } : row));
                                  }} />}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <label className="flex items-center gap-1.5 text-[12px] font-medium text-slate-500">
                                  {t("lessonEditor.scoreInputLabel")}
                                  <input
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    value={question.maxScore}
                                    disabled={quizQuestionsLocked}
                                    onChange={(e) => updateChosenScore(question.questionId, e.target.value)}
                                    onBlur={() => normalizeChosenScore(question.questionId)}
                                    className="h-9 w-20 rounded-lg border border-slate-300 px-2 text-[13px] text-slate-800 outline-none focus:border-brand focus:ring-4 focus:ring-blue-100 disabled:bg-slate-50"
                                  />
                                </label>
                                <button
                                  type="button"
                                  disabled={quizQuestionsLocked}
                                  onClick={() => removeChosenQuestion(question)}
                                  title={t("lessonEditor.removeFromQuizTitle")}
                                  className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}

                    {newQuestionOpen && (
                      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                          <div>
                            <p className="text-[15px] font-bold text-slate-900">{t("lessonEditor.newQModalHeading")}</p>
                            <p className="mt-0.5 text-[12.5px] text-slate-500">
                              {t("lessonEditor.newQModalSub")}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setNewQuestionOpen(false)}
                            aria-label={t("lessonEditor.closeFormAria")}
                            className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>

                        <label className="block">
                          <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
                            {t("lessonEditor.qContentLabel")} <span className="text-red-500">*</span>
                          </span>
                          <textarea
                            autoFocus
                            value={newQuestionContent}
                            onChange={(e) => {
                              setNewQuestionContent(e.target.value);
                              setNewQuestionError("");
                            }}
                            rows={3}
                            maxLength={5000}
                            placeholder={t("lessonEditor.qContentPlaceholder")}
                            className="w-full resize-y rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-[13.5px] leading-relaxed outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
                          />
                        </label>

                        <div className="grid gap-3 sm:grid-cols-3">
                          <label className="block">
                            <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
                              {t("lessonEditor.qTypeLabel")}
                            </span>
                            <select
                              value={newQuestionType}
                              onChange={(e) =>
                                changeNewQuestionType(e.target.value as QuestionTypeKey)
                              }
                              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] outline-none focus:border-brand"
                            >
                              <option value="SINGLE">{t("lessonEditor.qTypeSingle")}</option>
                              <option value="MULTIPLE">{t("lessonEditor.qTypeMultiple")}</option>
                            </select>
                          </label>
                          <label className="block">
                            <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
                              {t("lessonEditor.defaultScoreLabel")}
                            </span>
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={newQuestionScore}
                              onChange={(e) => {
                                setNewQuestionScore(e.target.value);
                                setNewQuestionError("");
                              }}
                              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
                            />
                          </label>
                          <label className="block">
                            <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
                              {t("lessonEditor.questionSetLabel")}
                            </span>
                            <select
                              value={newQuestionSetId}
                              onChange={(e) => setNewQuestionSetId(e.target.value)}
                              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] outline-none focus:border-brand"
                            >
                              <option value="">{t("lessonEditor.unfiledSet")}</option>
                              {bankSets.map((set) => (
                                <option key={set.id} value={set.id}>
                                  {set.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        <div>
                          <div className="mb-2 flex items-center justify-between gap-3">
                            <div>
                              <p className="text-[13px] font-semibold text-slate-700">
                                {t("lessonEditor.choicesLabel")} <span className="text-red-500">*</span>
                              </p>
                              <p className="mt-0.5 text-[12px] text-slate-500">
                                {newQuestionType === "SINGLE"
                                  ? t("lessonEditor.singleChoiceHint")
                                  : t("lessonEditor.multiChoiceHint")}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setNewQuestionChoices((prev) => [
                                  ...prev,
                                  { content: "", isCorrect: false },
                                ])
                              }
                              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-50"
                            >
                              <Plus className="h-3.5 w-3.5" /> {t("lessonEditor.addChoiceBtn")}
                            </button>
                          </div>

                          <div className="space-y-2">
                            {newQuestionChoices.map((choice, index) => {
                              const letter = String.fromCharCode(65 + index);
                              return (
                                <div
                                  key={index}
                                  className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2"
                                >
                                  <input
                                    type={newQuestionType === "SINGLE" ? "radio" : "checkbox"}
                                    name="new-quiz-question-choice"
                                    checked={choice.isCorrect}
                                    onChange={() => toggleNewQuestionCorrect(index)}
                                    title={t("lessonEditor.markCorrectTitle")}
                                    className="h-4 w-4 shrink-0 accent-brand"
                                  />
                                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-[11.5px] font-bold text-slate-500">
                                    {letter}
                                  </span>
                                  <input
                                    value={choice.content}
                                    onChange={(e) =>
                                      setNewQuestionChoices((prev) =>
                                        prev.map((item, choiceIndex) =>
                                          choiceIndex === index
                                            ? { ...item, content: e.target.value }
                                            : item,
                                        ),
                                      )
                                    }
                                    placeholder={t("lessonEditor.choicePlaceholder", { letter })}
                                    className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
                                  />
                                  {choice.isCorrect && (
                                    <span className="hidden shrink-0 items-center gap-1 text-[11.5px] font-semibold text-green-700 sm:flex">
                                      <Check className="h-3.5 w-3.5" /> {t("lessonEditor.correctShort")}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    disabled={newQuestionChoices.length <= 2}
                                    onClick={() =>
                                      setNewQuestionChoices((prev) =>
                                        prev.filter((_, choiceIndex) => choiceIndex !== index),
                                      )
                                    }
                                    title={t("lessonEditor.removeChoiceTitle")}
                                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                                  >
                                    <X className="h-4 w-4" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {newQuestionError && (
                          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">
                            {newQuestionError}
                          </p>
                        )}

                        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                          <button
                            type="button"
                            disabled={creatingQuestion}
                            onClick={() => setNewQuestionOpen(false)}
                            className="rounded-lg px-4 py-2 text-[13.5px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60"
                          >
                            {t("lessonEditor.cancel")}
                          </button>
                          <button
                            type="button"
                            disabled={creatingQuestion}
                            onClick={() => void createBankQuestion()}
                            className="flex items-center gap-2 rounded-lg bg-brand px-5 py-2 text-[13.5px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                          >
                            {creatingQuestion && <Loader2 className="h-4 w-4 animate-spin" />}
                            {t("lessonEditor.saveQuestionBtn")}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="border-t border-slate-200 pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[14px] font-bold text-slate-900">{t("lessonEditor.bankHeading")}</p>
                        <div className="flex w-full max-w-md flex-col gap-2 sm:flex-row">
                          <select
                            value={bankSetFilter}
                            onChange={(e) => setBankSetFilter(e.target.value)}
                            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-[13px] text-slate-700 outline-none focus:border-brand"
                          >
                            <option value="all">{t("lessonEditor.allSets")}</option>
                            <option value="unfiled">{t("lessonEditor.unfiledSet")}</option>
                            {bankSets.map((set) => (
                              <option key={set.id} value={set.id}>
                                {set.name} ({set.questionCount})
                              </option>
                            ))}
                          </select>
                          <div className="relative min-w-0 flex-1">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                            <input
                              value={bankSearch}
                              onChange={(e) => setBankSearch(e.target.value)}
                              placeholder={t("lessonEditor.searchBankPlaceholder")}
                              className="h-9 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="mt-3">
                        {bankLoading ? (
                          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-6 text-[13px] text-slate-500">
                            <Loader2 className="h-4 w-4 animate-spin text-brand" /> {t("lessonEditor.loadingBank")}
                          </div>
                        ) : filteredBankQuestions.length === 0 ? (
                          <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-6 text-center text-[13px] text-slate-500">
                            {bankQuestions.length === 0
                              ? t("lessonEditor.emptyBank")
                              : t("lessonEditor.noBankMatch")}
                          </p>
                        ) : (
                          <ul className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
                            {filteredBankQuestions.map((question) => {
                              const chosen = chosenQuestions.some((item) => item.questionId === question.id);
                              return (
                                <li
                                  key={question.id}
                                  className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3"
                                >
                                  <div className="min-w-0 flex-1">
                                    <QuestionContent content={question.content} className="text-[13.5px] font-medium text-slate-800" />
                                    <p className="mt-0.5 text-[12px] text-slate-500">
                                      {t("lessonEditor.bankItemMeta", {
                                        type: question.questionType === "MULTIPLE" ? t("lessonEditor.qTypeMultiple") : t("lessonEditor.qTypeSingle"),
                                        choices: question.choices.length,
                                        score: question.defaultScore,
                                      })}
                                      {question.setName ? ` · ${question.setName}` : ""}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={quizQuestionsLocked}
                                    onClick={() => toggleBankQuestion(question)}
                                    className={`shrink-0 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-40 ${
                                      chosen
                                        ? "border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
                                        : "bg-brand text-white hover:bg-brand-hover"
                                    }`}
                                  >
                                    {chosen ? t("lessonEditor.unselectBtn") : t("lessonEditor.addToQuizBtn")}
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2.5 border-t border-slate-200 bg-slate-50/70 px-6 py-4">
                  {submitError && (
                    <p className="mb-1 flex w-full items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">
                      <AlertCircle className="h-4 w-4 shrink-0" /> {submitError}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={!!saving || quizLocked}
                    className="flex items-center gap-2 rounded-lg bg-brand px-5 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover disabled:opacity-60"
                  >
                    {saving === (quizEditDraft ? "draft" : "course") && (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    )}
                    {isEdit ? t("lessonEditor.saveChangesBtn") : t("lessonEditor.saveAndPublishBtn")}
                  </button>
                  {(quizEditDraft || !isEdit) && (
                    <button
                      type="button"
                      disabled={!!saving || quizLocked}
                      onClick={() => void handleSaveQuiz(quizEditDraft ? "course" : "draft")}
                      title={
                        quizEditDraft
                          ? t("lessonEditor.publishQuizTitle")
                          : t("lessonEditor.saveDraftTitle")
                      }
                      className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-[14px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      {saving === (quizEditDraft ? "course" : "draft") ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : quizEditDraft ? (
                        <Eye className="h-4 w-4" />
                      ) : (
                        <FilePen className="h-4 w-4" />
                      )}
                      {quizEditDraft ? t("lessonEditor.publishQuizBtn") : t("lessonEditor.saveDraftBtn")}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!!saving}
                    onClick={handleCancel}
                    className="rounded-lg px-5 py-2.5 text-[14px] font-semibold text-slate-600 hover:bg-slate-200/60 disabled:opacity-60"
                  >
                    {t("lessonEditor.cancel")}
                  </button>
                </div>
              </form>
            ) : (
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSave("course");
                }}
                className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
              >
                <Fieldset title={t("lessonEditor.sectionGeneral")}>
                  {type !== "LABEL" && (
                    <Field label={t("lessonEditor.nameFieldLabel")} required error={errors.title}>
                      <input
                        value={title}
                        onChange={(e) => {
                          setTitle(e.target.value);
                          setErrors((er) => ({ ...er, title: "" }));
                          markDirty();
                        }}
                        maxLength={255}
                        placeholder={
                          type === "URL"
                            ? t("lessonEditor.urlNamePlaceholder")
                            : type === "FILE"
                              ? t("lessonEditor.fileNamePlaceholder")
                              : t("lessonEditor.pageNamePlaceholder")
                        }
                        className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
                      />
                    </Field>
                  )}

                  {type === "LABEL" ? (
                    <Field label={t("lessonEditor.labelContentField")} required error={errors.content}>
                      <ModeSwitch preview={previewContent} onChange={setPreviewContent} />
                      {previewContent ? (
                        <PreviewBox html={content} minHeight={260} />
                      ) : (
                        <RichTextEditor
                          value={content}
                          onChange={(html) => {
                            setContent(html);
                            setErrors((er) => ({ ...er, content: "" }));
                            markDirty();
                          }}
                          onUploadImage={(file) => uploadContentImage(courseId, file)}
                          onUploadAttachment={(file) => uploadContentAttachment(courseId, file)}
                          placeholder={t("lessonEditor.labelContentPlaceholder")}
                          minHeight={260}
                        />
                      )}
                    </Field>
                  ) : (
                    <Field label={t("lessonEditor.descFieldLabel")}>
                      <RichTextEditor
                        value={description}
                        onChange={(html) => {
                          setDescription(html);
                          markDirty();
                        }}
                        placeholder={t("lessonEditor.shortDescPlaceholder")}
                        minHeight={110}
                        compact
                      />
                      <div className="mt-2.5">
                        <Checkbox
                          checked={!!settings.showDescription}
                          onChange={(v) => updateSetting("showDescription", v)}
                          label={t("lessonEditor.showDescOnCourse")}
                        />
                      </div>
                    </Field>
                  )}
                </Fieldset>

                {type === "PAGE" && (
                  <Fieldset title={t("lessonEditor.sectionContent")}>
                    <Field label={t("lessonEditor.pageContentField")} required error={errors.content}>
                      <ModeSwitch preview={previewContent} onChange={setPreviewContent} />
                      {previewContent ? (
                        <PreviewBox html={content} minHeight={420} />
                      ) : (
                        <RichTextEditor
                          value={content}
                          onChange={(html) => {
                            setContent(html);
                            setErrors((er) => ({ ...er, content: "" }));
                            markDirty();
                          }}
                          onUploadImage={(file) => uploadContentImage(courseId, file)}
                          onUploadAttachment={(file) => uploadContentAttachment(courseId, file)}
                          placeholder={t("lessonEditor.pageContentPlaceholder")}
                          minHeight={520}
                        />
                      )}
                    </Field>
                  </Fieldset>
                )}

                {type === "URL" && (
                  <Fieldset title={t("lessonEditor.sectionUrl")}>
                    <Field
                      label={t("lessonEditor.externalUrlField")}
                      required
                      error={errors.externalUrl}
                      hint={t("lessonEditor.externalUrlHint")}
                    >
                      <div className="flex gap-2">
                        <input
                          value={externalUrl}
                          onChange={(e) => {
                            setExternalUrl(e.target.value);
                            setErrors((er) => ({ ...er, externalUrl: "" }));
                            markDirty();
                          }}
                          placeholder="https://..."
                          className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
                        />
                        <a
                          href={/^https?:\/\//i.test(externalUrl) ? externalUrl : `https://${externalUrl}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-disabled={!externalUrl.trim()}
                          className={`flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 ${
                            externalUrl.trim() ? "" : "pointer-events-none opacity-50"
                          }`}
                        >
                          <ExternalLink className="h-4 w-4" /> {t("lessonEditor.testOpenBtn")}
                        </a>
                      </div>
                    </Field>
                  </Fieldset>
                )}

                {(type === "FILE" || type === "FOLDER") && (
                  <Fieldset title={type === "FILE" ? t("lessonEditor.sectionPickFile") : t("lessonEditor.sectionFolderContent")}>
                    <Field
                      label={type === "FILE" ? t("lessonEditor.singleFileField") : t("lessonEditor.multiFilesField")}
                      required
                      error={errors.files}
                      hint={
                        type === "FILE"
                          ? t("lessonEditor.singleFileHint")
                          : t("lessonEditor.multiFilesHint")
                      }
                    >
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOver(true);
                        }}
                        onDragLeave={() => setDragOver(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragOver(false);
                          addFiles(e.dataTransfer.files);
                        }}
                        onClick={() => fileInputRef.current?.click()}
                        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition ${
                          dragOver
                            ? "border-brand bg-blue-50"
                            : "border-slate-300 bg-slate-50/50 hover:border-brand hover:bg-blue-50/40"
                        }`}
                      >
                        <UploadCloud className="h-9 w-9 text-brand" />
                        <p className="mt-2 text-[14px] font-semibold text-slate-800">
                          {t("lessonEditor.dropzoneTitle")}
                        </p>
                        <p className="mt-0.5 text-[12.5px] text-slate-500">
                          {t("lessonEditor.dropzoneHint", { maxMb: LESSON_FILE_MAX_MB })}
                        </p>
                        <input
                          ref={fileInputRef}
                          type="file"
                          hidden
                          multiple={type === "FOLDER"}
                          onChange={(e) => {
                            if (e.target.files) addFiles(e.target.files);
                            e.target.value = "";
                          }}
                        />
                      </div>

                      {(existingFiles.length > 0 || pendingFiles.length > 0) && (
                        <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
                          {existingFiles.map((r) => {
                            const replaced = type === "FILE" && pendingFiles.length > 0;
                            const removed = removedFileIds.includes(r.id);
                            return (
                              <li
                                key={r.id}
                                className={`flex items-center gap-3 px-4 py-2.5 ${replaced || removed ? "opacity-50" : ""}`}
                              >
                                <FileText className="h-5 w-5 shrink-0 text-sky-600" />
                                <span
                                  className={`min-w-0 flex-1 truncate text-[13.5px] ${replaced || removed ? "line-through" : ""}`}
                                >
                                  {r.fileName}
                                </span>
                                <span className="text-[12px] text-slate-600">{formatFileSize(r.fileSizeBytes)}</span>
                                {replaced ? (
                                  <span className="text-[11.5px] text-amber-600">{t("lessonEditor.willReplace")}</span>
                                ) : removed ? (
                                  <>
                                    <span className="text-[11.5px] text-red-600">{t("lessonEditor.willDeleteOnSave")}</span>
                                    <button
                                      type="button"
                                      onClick={() => undoRemoveFile(r)}
                                      className="text-[11.5px] font-semibold text-brand hover:underline"
                                    >
                                      {t("lessonEditor.undo")}
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => removeExistingFile(r)}
                                    aria-label={t("lessonEditor.deleteFileAria", { name: r.fileName })}
                                    className="grid h-7 w-7 place-items-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </li>
                            );
                          })}
                          {pendingFiles.map((f, i) => (
                            <li key={`${f.name}-${i}`} className="flex items-center gap-3 bg-blue-50/40 px-4 py-2.5">
                              <FileText className="h-5 w-5 shrink-0 text-brand" />
                              <span className="min-w-0 flex-1 truncate text-[13.5px]">{f.name}</span>
                              <span className="text-[12px] text-slate-600">{formatFileSize(f.size)}</span>
                              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                                {t("lessonEditor.newFileBadge")}
                              </span>
                              <button
                                type="button"
                                onClick={() => setPendingFiles((prev) => prev.filter((_, idx) => idx !== i))}
                                aria-label={t("lessonEditor.removePendingAria", { name: f.name })}
                                className="grid h-7 w-7 place-items-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </Field>
                  </Fieldset>
                )}

                {(type === "FILE" || type === "URL") && (
                  <Fieldset title={t("lessonEditor.sectionAppearance")} defaultOpen={false}>
                    <Field
                      label={t("lessonEditor.displayModeField")}
                      hint={t("lessonEditor.displayModeHint")}
                    >
                      <select
                        value={settings.display ?? "AUTO"}
                        onChange={(e) => updateSetting("display", e.target.value as LessonDisplayMode)}
                        className={selectClass}
                      >
                        {DISPLAY_OPTIONS[type].map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    {type === "FILE" && (
                      <Field label={t("lessonEditor.fileMetaField")}>
                        <div className="space-y-2 pt-2">
                          <Checkbox
                            checked={settings.showSize !== false}
                            onChange={(v) => updateSetting("showSize", v)}
                            label={t("lessonEditor.showFileSize")}
                          />
                          <Checkbox
                            checked={settings.showType !== false}
                            onChange={(v) => updateSetting("showType", v)}
                            label={t("lessonEditor.showFileType")}
                          />
                        </div>
                      </Field>
                    )}
                  </Fieldset>
                )}
                {type === "FOLDER" && (
                  <Fieldset title={t("lessonEditor.sectionAppearance")} defaultOpen={false}>
                    <Field label={t("lessonEditor.folderDisplayField")}>
                      <select
                        value={settings.folderDisplay ?? "PAGE"}
                        onChange={(e) => updateSetting("folderDisplay", e.target.value as "PAGE" | "INLINE")}
                        className={selectClass}
                      >
                        <option value="PAGE">{t("lessonEditor.folderOnSeparatePage")}</option>
                        <option value="INLINE">{t("lessonEditor.folderInlineOnCourse")}</option>
                      </select>
                    </Field>
                  </Fieldset>
                )}

                <Fieldset title={t("lessonEditor.sectionCommonSettings")}>
                  <Field label={t("lessonEditor.visibilityField")}>
                    <select
                      value={visible ? "show" : "hide"}
                      onChange={(e) => {
                        setVisible(e.target.value === "show");
                        markDirty();
                      }}
                      className={selectClass}
                    >
                      <option value="show">{t("lessonEditor.visibleToStudents")}</option>
                      <option value="hide">{t("lessonEditor.hiddenFromStudents")}</option>
                    </select>
                  </Field>
                  {!isEdit && course && (
                    <Field label={t("lessonEditor.topicLabel")}>
                      <select
                        value={targetModuleId}
                        onChange={(e) => setModuleId(e.target.value)}
                        className={selectClass}
                      >
                        {course.modules.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.title}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}
                </Fieldset>

                <div className="flex flex-wrap items-center justify-center gap-2.5 border-t border-slate-200 bg-slate-50/70 px-6 py-4">
                  {submitError && (
                    <p className="mb-1 flex w-full items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">
                      <AlertCircle className="h-4 w-4 shrink-0" /> {submitError}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={!!saving}
                    className="flex items-center gap-2 rounded-lg bg-brand px-5 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover disabled:opacity-60"
                  >
                    {saving === "course" && <Loader2 className="h-4 w-4 animate-spin" />}
                    {t("lessonEditor.saveAndReturnBtn")}
                  </button>
                  <button
                    type="button"
                    disabled={!!saving}
                    onClick={() => handleSave("draft")}
                    title={t("lessonEditor.saveDraftTitle")}
                    className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-[14px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    {saving === "draft" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FilePen className="h-4 w-4" />}
                    {t("lessonEditor.saveDraftBtn")}
                  </button>
                  <button
                    type="button"
                    disabled={!!saving}
                    onClick={handleCancel}
                    className="rounded-lg px-5 py-2.5 text-[14px] font-semibold text-slate-600 hover:bg-slate-200/60 disabled:opacity-60"
                  >
                    {t("lessonEditor.cancel")}
                  </button>
                  {saving && pendingFiles.length > 0 && (
                    <span className="flex items-center gap-2 text-[12.5px] text-slate-500" role="status">
                      {t("lessonEditor.uploadingFilesStatus", { count: pendingFiles.length })}
                      {uploadProgress !== null && (
                        <>
                          <span className="inline-block h-1.5 w-28 overflow-hidden rounded-full bg-slate-200">
                            <span
                              className="block h-full bg-brand transition-all"
                              style={{ width: `${Math.round(uploadProgress * 100)}%` }}
                            />
                          </span>
                          {Math.round(uploadProgress * 100)}%
                        </>
                      )}
                    </span>
                  )}
                </div>
              </form>
            )}

            <aside className="space-y-4 xl:sticky xl:top-20">
              {typeInfo && (
                <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
                  <div className="flex items-center gap-3">
                    <div className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${typeInfo.iconClass}`}>
                      <typeInfo.icon className="h-6 w-6" />
                    </div>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                        {typeInfo.category === "activity" ? t("lessonEditor.categoryActivity") : t("lessonEditor.categoryResource")}
                      </p>
                      <p className="text-[16px] font-bold text-slate-900">{typeInfo.label}</p>
                    </div>
                  </div>
                  <p className="mt-3 text-[13px] leading-relaxed text-slate-600">{typeInfo.summary}</p>
                </section>
              )}

              {type && (
                <section className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-5">
                  <p className="flex items-center gap-2 text-[13.5px] font-bold text-amber-900">
                    <Lightbulb className="h-4 w-4" /> {t("lessonEditor.tipsHeading")}
                  </p>
                  <ul className="mt-2.5 space-y-2">
                    {getTypeTips(t, type).map((tip) => (
                      <li key={tip} className="flex gap-2 text-[12.5px] leading-relaxed text-amber-900/80">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                        {tip}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
                <p className="text-[13.5px] font-bold text-slate-800">{t("lessonEditor.sideSaveHeading")}</p>
                {isQuiz ? (
                  <>
                    <p className="text-[12.5px] text-slate-500">
                      {quizLocked
                        ? t("lessonEditor.sideQuizClosed")
                        : quizEditPublished
                          ? t("lessonEditor.sideQuizPublished")
                          : isEdit
                            ? t("lessonEditor.sideQuizEditDraft")
                            : t("lessonEditor.sideQuizCreate")}
                    </p>
                    <button
                      type="button"
                      disabled={!!saving || quizLocked}
                      onClick={() => void handleSaveQuiz(quizEditDraft ? "draft" : "course")}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                    >
                      {saving === (quizEditDraft ? "draft" : "course") ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      {isEdit ? t("lessonEditor.saveChangesBtn") : t("lessonEditor.saveAndPublishBtn")}
                    </button>
                    {(quizEditDraft || !isEdit) && (
                      <button
                        type="button"
                        disabled={!!saving || quizLocked}
                        onClick={() => void handleSaveQuiz(quizEditDraft ? "course" : "draft")}
                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-[14px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        {saving === (quizEditDraft ? "course" : "draft") ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : quizEditDraft ? (
                          <Eye className="h-4 w-4" />
                        ) : (
                          <FilePen className="h-4 w-4" />
                        )}
                        {quizEditDraft ? t("lessonEditor.publishQuizBtn") : t("lessonEditor.saveDraftBtn")}
                      </button>
                    )}
                  </>
                ) : isAssignment ? (
                  <>
                    <p className="text-[12.5px] text-slate-500">
                      {isEdit
                        ? t("lessonEditor.sideAssignEdit")
                        : t("lessonEditor.sideAssignCreate")}
                    </p>
                    <button
                      type="button"
                      disabled={!!saving}
                      onClick={() => void handleSaveAssignment("course")}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                    >
                      {saving === "course" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                      {isEdit ? t("lessonEditor.saveChangesBtn") : t("lessonEditor.saveAndPublishBtn")}
                    </button>
                    {!isEdit && (
                      <button
                        type="button"
                        disabled={!!saving}
                        onClick={() => void handleSaveAssignment("draft")}
                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-[14px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        {saving === "draft" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FilePen className="h-4 w-4" />}
                        {t("lessonEditor.saveDraftBtn")}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-[12.5px] text-slate-500">
                      {visible
                        ? t("lessonEditor.sideLessonVisible")
                        : t("lessonEditor.sideLessonHidden")}
                    </p>
                    <button
                      type="button"
                      disabled={!!saving}
                      onClick={() => handleSave("course")}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                    >
                      {saving === "course" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                      {t("lessonEditor.saveAndReturnBtn")}
                    </button>
                    <button
                      type="button"
                      disabled={!!saving}
                      onClick={() => handleSave("draft")}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-[14px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      {saving === "draft" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FilePen className="h-4 w-4" />}
                      {t("lessonEditor.saveDraftBtn")}
                    </button>
                    <p className="flex items-start gap-1.5 text-[12px] leading-relaxed text-slate-600">
                      <EyeOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {t("lessonEditor.draftSideNote")}
                    </p>
                  </>
                )}
                {submitError && (
                  <p className="flex items-start gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-[12.5px] font-medium text-red-700">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {submitError}
                  </p>
                )}
              </section>
            </aside>
          </div>
        )}
      </main>
    </CourseShell>
  );
}
