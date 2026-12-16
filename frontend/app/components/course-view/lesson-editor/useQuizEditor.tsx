"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AnswerReviewMode, AttemptGradingMethod, QuestionBankQuestionDto, QuestionSetDto, QuizQuestionDto, QuizStatus } from "@/lib/types/quiz";
import {
  createQuiz,
  fetchQuestionBankPage,
  fetchQuestionSets,
  fetchQuizDetail,
  formatQuizApiError,
  isAnswersExposedError,
  publishQuiz,
  replaceQuizQuestions,
  updateQuiz,
} from "@/lib/api/quiz-api";
import { useConfirm } from "@/components/ui";
import { uploadContentImage } from "@/lib/api/learning-content-api";
import { resolvePendingImages } from "@/lib/editor/pending-images";
import { toast } from "@/components/ui/Toast";
import { translate, useI18n } from "@/lib/i18n";
import { requestLearning } from "../QuizLearningTools";
import { roundScore, toDatetimeLocalValue, type ChosenQuizQuestion, type FieldErrors, type SaveMode } from "./editor-shared";
import type { EditorCore } from "./useEditorCore";

const fromBankQuestion = (question: QuestionBankQuestionDto, maxScore?: string): ChosenQuizQuestion => ({
  questionId: question.id,
  content: question.content,
  questionType: question.questionType,
  choices: question.choices.map((choice) => ({ content: choice.content, isCorrect: choice.isCorrect })),
  maxScore: maxScore ?? String(Number(question.defaultScore) || question.defaultScore),
});

/**
 * Soạn đề kiểm tra: cấu hình đề, chọn câu hỏi từ ngân hàng (tải khi mở tab Câu hỏi), lưu nháp / công bố.
 * Đề đã công bố chỉ sửa được cấu hình; đề đã đóng khóa toàn bộ.
 */
export function useQuizEditor(
  core: EditorCore,
  opts: { courseId: string; quizId?: string; enabled: boolean; isEdit: boolean; coursePath: string; fallbackModuleId: string },
) {
  const { courseId, quizId, enabled, isEdit, coursePath } = opts;
  const { t } = useI18n();
  const router = useRouter();
  const confirm = useConfirm();

  const [status, setStatus] = useState<QuizStatus | null>(null);
  const [instructions, setInstructions] = useState("");
  const [duration, setDuration] = useState("45");
  const [maxAttempts, setMaxAttempts] = useState("1");
  const [scoring, setScoring] = useState(true);
  const [answerReview, setAnswerReview] = useState<AnswerReviewMode>("NEVER");
  const [allowResponseReview, setAllowResponseReview] = useState(true);
  const [attemptGrading, setAttemptGrading] = useState<AttemptGradingMethod>("HIGHEST");
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [shuffleChoices, setShuffleChoices] = useState(false);
  const [tab, setTab] = useState<"config" | "questions">("config");
  const [skillCatalog, setSkillCatalog] = useState<string[]>([]);
  const [chosen, setChosen] = useState<ChosenQuizQuestion[]>([]);
  const [bankQuestions, setBankQuestions] = useState<QuestionBankQuestionDto[]>([]);
  const [bankSets, setBankSets] = useState<QuestionSetDto[]>([]);
  const [bankSetsLoaded, setBankSetsLoaded] = useState(false);
  const [bankLoading, setBankLoading] = useState(false);
  const [bankSearch, setBankSearchState] = useState("");
  const [debouncedBankSearch, setDebouncedBankSearch] = useState("");
  const [bankSetFilter, setBankSetFilterState] = useState("all");
  const [bankPage, setBankPage] = useState(1);
  const [bankTotalPages, setBankTotalPages] = useState(1);
  const [bankTotal, setBankTotal] = useState(0);
  const [loadError, setLoadError] = useState("");

  const setBankSearch = (val: string) => {
    setBankSearchState(val);
    setBankPage(1);
  };
  const setBankSetFilter = (val: string) => {
    setBankSetFilterState(val);
    setBankPage(1);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedBankSearch(bankSearch.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [bankSearch]);

  const { setModuleId, setTitle, setOpenAt, setDueAt, setVisible, setSubmitError, markDirty } = core;

  // Danh mục kỹ năng (gắn kỹ năng cho câu hỏi của đề nháp) — tải khi mở tab Câu hỏi
  useEffect(() => {
    if (!quizId || tab !== "questions") return;
    let active = true;
    requestLearning<string[]>(courseId, "skills")
      .then((skills) => active && setSkillCatalog(skills))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [courseId, quizId, tab]);

  useEffect(() => {
    if (!quizId) return;
    let active = true;
    fetchQuizDetail(courseId, quizId)
      .then((quiz) => {
        if (!active) return;
        setModuleId(quiz.moduleId);
        setTitle(quiz.title);
        setInstructions(quiz.instructions ?? "");
        setOpenAt(toDatetimeLocalValue(quiz.openAt));
        setDueAt(toDatetimeLocalValue(quiz.dueAt));
        setDuration(quiz.durationMinutes ? String(quiz.durationMinutes) : "");
        setMaxAttempts(String(quiz.maxAttempts ?? 1));
        setScoring(quiz.scoringEnabled);
        setAnswerReview(quiz.answerReview ?? "NEVER");
        setAllowResponseReview(quiz.allowResponseReview ?? true);
        setAttemptGrading(quiz.attemptGrading ?? "HIGHEST");
        setShuffleQuestions(quiz.shuffleQuestions ?? false);
        setShuffleChoices(quiz.shuffleChoices ?? false);
        setStatus(quiz.status);
        setVisible(quiz.status === "PUBLISHED");
        setChosen(
          (quiz.questions ?? []).map((question: QuizQuestionDto) => ({
            quizQuestionId: question.id,
            skill: question.questionSnapshot.skill?.name,
            questionId: question.questionId,
            content: question.questionSnapshot.content,
            questionType: question.questionSnapshot.questionType,
            choices: (question.questionSnapshot.choices ?? []).map((choice) => ({ content: choice.content, isCorrect: choice.isCorrect })),
            maxScore: String(Number(question.maxScore) || question.maxScore),
          })),
        );
      })
      .catch((err) => active && setLoadError((err as Error)?.message || translate("lessonEditor.errLoadQuiz")));
    return () => {
      active = false;
    };
  }, [courseId, quizId, setModuleId, setTitle, setOpenAt, setDueAt, setVisible]);

  // Danh sách bộ câu hỏi: tải một lần khi mở tab Câu hỏi
  useEffect(() => {
    if (!enabled || bankSetsLoaded || tab !== "questions") return;
    let active = true;
    fetchQuestionSets()
      .then((sets) => {
        if (!active) return;
        setBankSets(sets);
        setBankSetsLoaded(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [enabled, bankSetsLoaded, tab]);

  // Ngân hàng câu hỏi: phân trang & lọc trực tiếp phía máy chủ (20 câu / trang)
  useEffect(() => {
    if (!enabled || tab !== "questions") return;
    const controller = new AbortController();
    let active = true;
    void Promise.resolve().then(() => active && setBankLoading(true));
    const filters =
      bankSetFilter === "unfiled"
        ? { unfiled: true }
        : bankSetFilter !== "all"
          ? { setId: bankSetFilter }
          : undefined;
    fetchQuestionBankPage(debouncedBankSearch || undefined, undefined, filters, bankPage, 20, controller.signal)
      .then((res) => {
        if (!active) return;
        setBankQuestions(res.items);
        setBankTotalPages(Math.max(1, res.meta.totalPages));
        setBankTotal(res.meta.total);
      })
      .catch((err) => {
        if (!active || (err as { name?: string })?.name === "AbortError") return;
        setSubmitError(formatQuizApiError(err, translate("lessonEditor.errLoadBank")));
      })
      .finally(() => active && setBankLoading(false));
    return () => {
      active = false;
      controller.abort();
    };
  }, [enabled, tab, debouncedBankSearch, bankSetFilter, bankPage, setSubmitError]);

  const locked = enabled && status === "CLOSED";
  const questionsLocked = enabled && status !== null && status !== "DRAFT";
  const editPublished = isEdit && enabled && status === "PUBLISHED";
  const editDraft = isEdit && enabled && status === "DRAFT";
  const scoreTotal = chosen.reduce((sum, q) => {
    const score = Number(q.maxScore);
    return sum + (Number.isFinite(score) ? score : 0);
  }, 0);
  const filteredBank = bankQuestions;

  const toggleBankQuestion = (question: QuestionBankQuestionDto) => {
    setChosen((prev) => (prev.some((q) => q.questionId === question.id) ? prev.filter((q) => q.questionId !== question.id) : [...prev, fromBankQuestion(question)]));
    markDirty();
  };

  const updateScore = (questionId: string, value: string) => {
    setChosen((prev) => prev.map((q) => (q.questionId === questionId ? { ...q, maxScore: value } : q)));
    markDirty();
  };

  const normalizeScore = (questionId: string) => {
    setChosen((prev) =>
      prev.map((q) => {
        if (q.questionId !== questionId) return q;
        const score = Number(q.maxScore);
        if (!Number.isFinite(score) || score < 0.01) return q;
        const rounded = roundScore(score);
        return rounded === score ? q : { ...q, maxScore: String(rounded) };
      }),
    );
  };

  const removeQuestion = (question: ChosenQuizQuestion) => {
    setChosen((prev) => prev.filter((q) => q.questionId !== question.questionId));
    markDirty();
  };

  /** Câu hỏi vừa tạo trong form "Câu hỏi mới": thêm vào ngân hàng và chọn luôn vào đề */
  const onQuestionCreated = (created: QuestionBankQuestionDto, score: number, setId?: string) => {
    setBankQuestions((prev) => [created, ...prev]);
    if (setId) setBankSets((prev) => prev.map((s) => (s.id === setId ? { ...s, questionCount: s.questionCount + 1 } : s)));
    setChosen((prev) => [...prev, fromBankQuestion(created, String(score))]);
    markDirty();
  };

  const onSkillSaved = (questionId: string, name: string) => {
    setSkillCatalog((old) => (old.includes(name) ? old : [...old, name]));
    setChosen((old) => old.map((row) => (row.questionId === questionId ? { ...row, skill: name } : row)));
  };

  const validate = (mode: SaveMode): FieldErrors => {
    const next: FieldErrors = {};
    const title = core.title.trim();
    if (!title) next.title = t("lessonEditor.errQuizTitleRequired");
    else if (title.length > 255) next.title = t("lessonEditor.errQuizTitleMax");
    const openDate = new Date(core.openAt);
    const dueDate = new Date(core.dueAt);
    if (Number.isNaN(openDate.getTime())) next.openAt = t("lessonEditor.errQuizOpenRequired");
    if (Number.isNaN(dueDate.getTime())) next.dueAt = t("lessonEditor.errQuizDueRequired");
    if (!Number.isNaN(openDate.getTime()) && !Number.isNaN(dueDate.getTime()) && dueDate <= openDate) {
      next.dueAt = t("lessonEditor.errQuizDueAfterOpen");
    }
    const minutes = duration.trim() ? Number(duration) : undefined;
    if (minutes !== undefined && (!Number.isInteger(minutes) || minutes < 1)) next.duration = t("lessonEditor.errDurationPositive");
    const attempts = Number(maxAttempts);
    if (!Number.isInteger(attempts) || attempts < 1) next.maxAttempts = t("lessonEditor.errMaxAttemptsPositive");
    if (chosen.some((q) => !Number.isFinite(Number(q.maxScore)) || Number(q.maxScore) < 0.01)) next.scores = t("lessonEditor.errQuestionScoreMin");
    if (mode === "course" && chosen.length === 0 && !editPublished) next.questions = t("lessonEditor.errQuizNeedQuestions");
    return next;
  };

  const save = async (mode: SaveMode) => {
    core.setSubmitError("");
    if (locked) {
      core.setSubmitError(t("lessonEditor.errQuizClosedLocked"));
      return;
    }
    const nextErrors = validate(mode);
    if (Object.keys(nextErrors).length > 0) {
      core.setErrors(nextErrors);
      const hasConfigError = Boolean(
        nextErrors.title || nextErrors.openAt || nextErrors.dueAt || nextErrors.duration || nextErrors.maxAttempts,
      );
      const hasQuestionError = Boolean(nextErrors.questions || nextErrors.scores);
      if (hasConfigError) setTab("config");
      else if (hasQuestionError) setTab("questions");
      window.setTimeout(() => {
        const target = document.querySelector<HTMLElement>('[data-quiz-form] [role="alert"]');
        target?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 50);
      return;
    }
    const targetMod = core.moduleId || opts.fallbackModuleId;
    if (!targetMod) {
      core.setSubmitError(t("lessonEditor.errSelectTopic"));
      return;
    }

    core.setSaving(mode);
    try {
      const resolvedInstructions = await resolvePendingImages(instructions, (file) => uploadContentImage(courseId, file));
      const payload = {
        moduleId: targetMod,
        title: core.title.trim(),
        instructions: resolvedInstructions.trim(),
        openAt: new Date(core.openAt).toISOString(),
        dueAt: new Date(core.dueAt).toISOString(),
        durationMinutes: duration.trim() ? Number(duration) : undefined,
        maxAttempts: Number(maxAttempts),
        ...(editPublished ? {} : { scoringEnabled: scoring }),
        answerReview,
        allowResponseReview,
        attemptGrading,
        shuffleQuestions,
        shuffleChoices,
      };

      // Đề đã có học viên xem đáp án → máy chủ hỏi lại trước khi đổi cấu hình
      const saveConfig = async (id: string) => {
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

      if (editPublished && quizId) {
        await saveConfig(quizId);
        toast.success(t("lessonEditor.toastQuizUpdatedTitle"), t("lessonEditor.toastQuizUpdatedMsg"));
        core.setDirty(false);
        router.push(`${coursePath}/quizzes/${quizId}`);
        return;
      }
      let savedQuizId = quizId;
      if (savedQuizId) await saveConfig(savedQuizId);
      else savedQuizId = (await createQuiz(courseId, payload)).id;

      await replaceQuizQuestions(courseId, savedQuizId, {
        questions: chosen.map((question, index) => ({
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
      core.setDirty(false);
      router.push(`${coursePath}#module-section-${targetMod}`);
    } catch (err) {
      core.setSubmitError(formatQuizApiError(err, t("lessonEditor.errSaveQuiz")));
    } finally {
      core.setSaving(null);
    }
  };

  /** Nút chính / phụ của form đề: sửa đề nháp → chính là "Lưu", phụ là "Công bố" */
  const primaryMode: SaveMode = editDraft ? "draft" : "course";
  const secondaryMode: SaveMode = editDraft ? "course" : "draft";

  return {
    status,
    instructions,
    setInstructions,
    duration,
    setDuration,
    maxAttempts,
    setMaxAttempts,
    scoring,
    setScoring,
    answerReview,
    setAnswerReview,
    allowResponseReview,
    setAllowResponseReview,
    attemptGrading,
    setAttemptGrading,
    shuffleQuestions,
    setShuffleQuestions,
    shuffleChoices,
    setShuffleChoices,
    tab,
    setTab,
    skillCatalog,
    chosen,
    bankQuestions,
    bankSets,
    bankLoading,
    bankSearch,
    setBankSearch,
    bankSetFilter,
    setBankSetFilter,
    bankPage,
    setBankPage,
    bankTotalPages,
    bankTotal,
    filteredBank,
    scoreTotal,
    locked,
    questionsLocked,
    editPublished,
    editDraft,
    primaryMode,
    secondaryMode,
    loadError,
    toggleBankQuestion,
    updateScore,
    normalizeScore,
    removeQuestion,
    onQuestionCreated,
    onSkillSaved,
    save,
  };
}

export type QuizEditor = ReturnType<typeof useQuizEditor>;
