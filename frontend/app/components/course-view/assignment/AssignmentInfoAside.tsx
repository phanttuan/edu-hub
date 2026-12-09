"use client";

import { Award, CalendarClock, CalendarDays, ClipboardList, Clock, FileUp, Info, Megaphone, ShieldCheck } from "lucide-react";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { SubmissionFileRulesDto } from "@/lib/types/submission";
import { formatDateTime, formatScore, submissionTypesLabel } from "@/lib/assignment-utils";
import { formatFileSize } from "@/lib/format-number";
import { useI18n } from "@/lib/i18n";
import type { CourseRole } from "../CourseShell";
import { Card, InfoRow } from "./assignment-ui";

/** Cột phải trang bài tập: thông tin bài tập + quy tắc tệp nộp (tách từ AssignmentView — NC-C3) */
export default function AssignmentInfoAside({
  assignment,
  role,
  topicTitle,
  rules,
}: {
  assignment: AssignmentDto;
  role: CourseRole;
  topicTitle?: string;
  /** Có (học viên, bài cho nộp tệp) → hiện thẻ quy tắc tệp */
  rules?: SubmissionFileRulesDto | null;
}) {
  const { t } = useI18n();
  return (
    <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
      <Card title={t("assignmentView.infoCard")} icon={Info}>
        <div className="py-2">
          <InfoRow icon={CalendarDays} label={t("assignmentView.infoOpenAt")} value={formatDateTime(assignment.openAt)} />
          <InfoRow
            icon={CalendarClock}
            label={assignment.hasPersonalDeadline ? t("assignmentView.infoPersonalDue") : t("assignmentView.dueRow")}
            value={formatDateTime(assignment.dueAt)}
          />
          {assignment.allowLateSubmission && assignment.cutoffAt && (
            <InfoRow icon={CalendarClock} label={t("assignmentView.lateCutoffRow")} value={formatDateTime(assignment.cutoffAt)} />
          )}
          {role === "TEACHER" && assignment.manualGradeRelease && (
            <InfoRow
              icon={Megaphone}
              label={t("assignmentView.infoGradeRelease")}
              value={
                assignment.gradesReleasedAt ? (
                  <span className="text-success">{t("assignmentView.infoReleasedAt", { date: formatDateTime(assignment.gradesReleasedAt) })}</span>
                ) : (
                  <span className="text-amber-700">{t("assignmentView.infoManualHidden")}</span>
                )
              }
            />
          )}
          <InfoRow icon={Award} label={t("assignmentView.infoMaxScore")} value={t("assignmentView.statPoints", { score: formatScore(assignment.maxScore) })} />
          <InfoRow icon={FileUp} label={t("assignmentView.infoSubmissionType")} value={submissionTypesLabel(assignment)} />
          <InfoRow
            icon={Clock}
            label={t("assignmentView.infoLatePolicy")}
            value={
              assignment.allowLateSubmission ? (
                <span className="text-success">
                  {assignment.cutoffAt
                    ? t("assignmentView.infoLateAllowedCutoff", { date: formatDateTime(assignment.cutoffAt) })
                    : t("assignmentView.infoLateAllowed")}
                </span>
              ) : (
                <span className="text-slate-700">{t("assignmentView.infoLateDisallowed")}</span>
              )
            }
          />
          {topicTitle && <InfoRow icon={ClipboardList} label={t("assignmentView.infoTopic")} value={topicTitle} />}
        </div>
      </Card>

      {rules && (
        <Card title={t("assignmentView.fileRulesCard")} icon={ShieldCheck}>
          <ul className="space-y-2 px-5 py-4 text-[13px] text-slate-600">
            {[
              t("assignmentView.fileRuleSingle"),
              t("assignmentView.fileRuleMaxSize", { size: formatFileSize(rules.maxFileBytes) }),
              t("assignmentView.fileRuleBlocked", { exts: rules.blockedExtensions.slice(0, 6).join(", ") }),
              t("assignmentView.fileRulePrivate"),
            ].map((rule, i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" aria-hidden />
                <span>{rule}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </aside>
  );
}
