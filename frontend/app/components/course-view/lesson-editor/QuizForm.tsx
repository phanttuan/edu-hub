"use client";

import { useId } from "react";
import { ClipboardList, ListChecks } from "lucide-react";
import type { ModuleDto } from "@/lib/types/learning-content";
import { TabPanel, Tabs } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { FormBanner } from "./editor-shared";
import FormFooter from "./FormFooter";
import QuizConfigTab from "./QuizConfigTab";
import QuizQuestionsTab from "./QuizQuestionsTab";
import type { EditorCore } from "./useEditorCore";
import type { QuizEditor } from "./useQuizEditor";

/** Form soạn đề kiểm tra: tab Cấu hình / Câu hỏi */
export default function QuizForm({
  courseId,
  core,
  quiz,
  modules,
  moduleValue,
  isEdit,
  onCancel,
}: {
  courseId: string;
  core: EditorCore;
  quiz: QuizEditor;
  modules: ModuleDto[] | null;
  moduleValue: string;
  isEdit: boolean;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const tabsId = useId();
  const switchTab = (tab: "config" | "questions") => {
    quiz.setTab(tab);
    core.clearError("questions", "scores");
  };
  const hasConfigError = Boolean(
    core.errors.title || core.errors.openAt || core.errors.dueAt || core.errors.duration || core.errors.maxAttempts,
  );
  const hasQuestionError = Boolean(core.errors.questions || core.errors.scores);

  return (
    <form
      data-quiz-form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void quiz.save(quiz.primaryMode);
      }}
      className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
    >
      {quiz.locked && <FormBanner tone="warning">{t("lessonEditor.quizClosedBanner")}</FormBanner>}
      {quiz.editPublished && (
        <FormBanner tone="info">
          {t("lessonEditor.quizPublishedBannerPrefix")} <b>{t("lessonEditor.quizPublishedBannerStrong")}</b>{" "}
          {t("lessonEditor.quizPublishedBannerSuffix")}
        </FormBanner>
      )}

      <div className="border-b border-slate-200 bg-slate-50/70 px-6 pt-1.5">
        <Tabs
          label={t("lessonEditor.quizTabsAria")}
          idBase={tabsId}
          value={quiz.tab}
          onChange={switchTab}
          className="border-b-0"
          items={[
            {
              key: "config",
              label: (
                <span className="flex items-center gap-1.5">
                  <ClipboardList className="h-4 w-4" aria-hidden /> {t("lessonEditor.tabConfig")}
                  {hasConfigError && <span className="h-2 w-2 rounded-full bg-red-600" aria-hidden />}
                </span>
              ),
            },
            {
              key: "questions",
              label: (
                <span className="flex items-center gap-1.5">
                  <ListChecks className="h-4 w-4" aria-hidden /> {t("lessonEditor.tabQuestions", { count: quiz.chosen.length })}
                  {hasQuestionError && <span className="h-2 w-2 rounded-full bg-red-600" aria-hidden />}
                </span>
              ),
            },
          ]}
        />
      </div>

      <TabPanel idBase={tabsId} tabKey="config" active={quiz.tab === "config"}>
        <QuizConfigTab courseId={courseId} core={core} quiz={quiz} modules={modules} moduleValue={moduleValue} />
      </TabPanel>
      <TabPanel idBase={tabsId} tabKey="questions" active={quiz.tab === "questions"}>
        <QuizQuestionsTab courseId={courseId} quiz={quiz} errors={core.errors} />
      </TabPanel>

      <FormFooter
        saving={core.saving}
        submitError={core.submitError}
        primaryMode={quiz.primaryMode}
        primaryLabel={isEdit ? t("lessonEditor.saveChangesBtn") : t("lessonEditor.saveAndPublishBtn")}
        disabled={quiz.locked}
        secondary={
          quiz.editDraft || !isEdit
            ? {
                mode: quiz.secondaryMode,
                label: quiz.editDraft ? t("lessonEditor.publishQuizBtn") : t("lessonEditor.saveDraftBtn"),
                title: quiz.editDraft ? t("lessonEditor.publishQuizTitle") : t("lessonEditor.saveDraftTitle"),
                publish: quiz.editDraft,
                onClick: () => void quiz.save(quiz.secondaryMode),
              }
            : undefined
        }
        onCancel={onCancel}
      />
    </form>
  );
}
