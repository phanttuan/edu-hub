"use client";

import QuestionContent from "@/components/content/QuestionContent";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CalendarClock,
  CalendarDays,
  CheckSquare,
  Clock,
  Eye,
  FileText,
  Info,
  ListChecks,
  Loader2,
  Lock,
  BarChart3,
  Pencil,
  Play,
  Repeat,
  Shuffle,
  Timer,
  Trash2,
  Undo2,
  UserCog,
  Users,
  Wrench,
} from "lucide-react";
import {
  ANSWER_REVIEW_LABEL,
  type QuizDto,
  type QuizQuestionDto,
  type MyQuizAttemptsResponse,
  type RegradeMode,
  type TeacherAttemptListResponse,
  type TeacherAttemptRowDto,
  type AttemptSummaryDto,
} from "@/lib/types/quiz";
import {
  deleteQuiz,
  deleteQuizAttempt,
  deleteQuizOverride,
  fetchMyQuizAttempts,
  fetchQuizAttempts,
  fetchQuizDetail,
  formatQuizApiError,
  isAnswersExposedError,
  regradeQuizQuestion,
  saveQuizOverride,
  startQuizAttempt,
  unpublishQuiz,
} from "@/lib/api/quiz-api";
import { isForbiddenError } from "@/lib/api/http-client";
import { formatScore } from "@/lib/assignment-utils";
import { formatDateTime } from "@/lib/format-date";
import AccessDenied from "@/app/components/common/AccessDenied";
import Modal from "@/app/teacher/components/Modal";
import {
  ATTEMPT_BLOCK_TEXT,
  ATTEMPT_GRADING_LABEL,
  ATTEMPT_STATUS_LABEL,
  attemptDuration,
  formatCountdown,
  formatMinutes,
  scoreToneClass,
} from "@/lib/quiz-utils";
import { toast } from "@/app/components/common/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import RichContent from "@/components/content/RichContent";
import CourseShell, { coursePathOf, useCourseContent, type CourseRole } from "./CourseShell";
import CourseHero, { HeroButton, type HeroStat } from "./CourseHero";
import { StudentAdjustedGradeNotice, TeacherGradeHistoryModal } from "./ActivityGradeHistory";
import { Badge, Card, InfoRow, PAGE_SIZE, Pagination, StatTile } from "./shared";

interface QuizViewProps {
  courseId: string;
  quizId: string;
  role: CourseRole;
  backHref: string;
}

/** "12 phút 30 giây", "1 giờ 5 phút" — thời gian còn lại để cảnh báo trước khi bắt đầu lượt */
function describeRemaining(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return m ? `${h} giờ ${m} phút` : `${h} giờ`;
  if (m > 0) return s ? `${m} phút ${s} giây` : `${m} phút`;
  return `${s} giây`;
}

/** Đếm ngược tới hạn chót của lượt đang dở (hiển thị trên nút "Tiếp tục") */
function Countdown({ deadlineAt, offsetMs }: { deadlineAt: string; offsetMs: number }) {
  const [now, setNow] = useState(() => Date.now() + offsetMs);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() + offsetMs), 1000);
    return () => window.clearInterval(id);
  }, [offsetMs]);
  const remain = new Date(deadlineAt).getTime() - now;
  return <span className="font-mono tabular-nums">{formatCountdown(remain)}</span>;
}

export default function QuizView({ courseId, quizId, role, backHref }: QuizViewProps) {
  const router = useRouter();
  const confirm = useConfirm();
  const coursePath = coursePathOf(role, courseId);
  const { course } = useCourseContent(courseId);

  const [quiz, setQuiz] = useState<QuizDto | null>(null);
  const [mine, setMine] = useState<MyQuizAttemptsResponse | null>(null);
  const [teacherData, setTeacherData] = useState<TeacherAttemptListResponse | null>(null);
  const [error, setError] = useState("");
  // CS-51: 403 → khối "Không có quyền" tại chỗ thay vì chuyển trang
  const [forbidden, setForbidden] = useState(false);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  // CS-11: câu đang được chấm lại; CS-15: học viên đang được quản lý ngoại lệ / hủy lượt
  const [regrading, setRegrading] = useState<QuizQuestionDto | null>(null);
  const [managing, setManaging] = useState<TeacherAttemptRowDto | null>(null);
  const [filter, setFilter] = useState<"all" | "attempted" | "inProgress" | "missing">("all");
  const [page, setPage] = useState(1);
  // Giáo viên bấm vào điểm sổ → xem lịch sử điểm của học viên đó
  const [historyFor, setHistoryFor] = useState<{ id: string; fullName: string } | null>(null);
  // Lệch đồng hồ giữa máy người dùng và máy chủ (tính lúc nhận dữ liệu) → nhãn trạng thái / đếm ngược chính xác
  const [offsetMs, setOffsetMs] = useState(0);
  // "Bây giờ" theo giờ máy chủ; cập nhật lại ngay khi biết offset
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(
    () =>
      Promise.all([
        fetchQuizDetail(courseId, quizId),
        role === "STUDENT" ? fetchMyQuizAttempts(courseId, quizId) : fetchQuizAttempts(courseId, quizId),
      ])
        .then(([q, extra]) => {
          setQuiz(q);
          let serverTime: string | undefined;
          if (role === "STUDENT") {
            const my = extra as MyQuizAttemptsResponse;
            setMine(my);
            serverTime = my.serverTime;
          } else {
            const teacher = extra as TeacherAttemptListResponse;
            setTeacherData(teacher);
            serverTime = teacher.serverTime;
          }
          if (serverTime) {
            const offset = new Date(serverTime).getTime() - Date.now();
            setOffsetMs(offset);
            setNow(Date.now() + offset);
          }
          setError("");
        })
        .catch((err) => {
          setForbidden(isForbiddenError(err));
          setError(formatQuizApiError(err, "Không tải được đề kiểm tra"));
        }),
    [courseId, quizId, role],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() + offsetMs), 60_000);
    return () => window.clearInterval(id);
  }, [offsetMs]);

  const topic = course?.modules.find((m) => m.id === quiz?.moduleId);
  const isArchived = course?.status === "ARCHIVED";

  const attemptHref = (attemptId: string) => `${coursePath}/quizzes/${quizId}/attempts/${attemptId}`;
  const resultHref = (attemptId: string) => (role === "STUDENT" ? `${attemptHref(attemptId)}/result` : attemptHref(attemptId));

  const handleStart = async () => {
    if (!quiz || !mine) return;
    const resuming = Boolean(mine.window.inProgressAttemptId);
    if (!resuming) {
      // Hạn thật của lượt = min(thời lượng, thời gian còn lại tới hạn đóng đề) — bắt đầu sát hạn chỉ còn vài phút
      // CS-15: hạn riêng / phút thêm của học viên (nếu giáo viên cấp ngoại lệ)
      const dueAt = mine.window.dueAt ?? quiz.dueAt;
      const minutes = quiz.durationMinutes ? quiz.durationMinutes + (mine.override?.extraMinutes ?? 0) : null;
      const untilDueMs = new Date(dueAt).getTime() - (Date.now() + offsetMs);
      const durationMs = minutes ? minutes * 60_000 : null;
      const effectiveMs = durationMs === null ? untilDueMs : Math.min(durationMs, untilDueMs);
      const cutShort = durationMs !== null && untilDueMs < durationMs;
      const ok = await confirm({
        title: "Bắt đầu làm bài?",
        message: (
          <>
            {minutes ? (
              <>
                Thời gian làm bài <b>{formatMinutes(minutes)}</b>, hết giờ hệ thống tự nộp.
              </>
            ) : (
              <>Không giới hạn thời gian, cần nộp trước hạn đóng đề.</>
            )}
            {cutShort && (
              <>
                <br />
                <span className="font-semibold text-amber-700">
                  Lưu ý: đề đóng lúc {formatDateTime(dueAt)} nên bạn chỉ còn <b>{describeRemaining(effectiveMs)}</b> để làm bài.
                </span>
              </>
            )}
            {!minutes && untilDueMs < 60 * 60_000 && (
              <>
                <br />
                <span className="font-semibold text-amber-700">Lưu ý: chỉ còn {describeRemaining(untilDueMs)} tới hạn đóng đề.</span>
              </>
            )}
            <br />
            Đây là lượt <b>{mine.window.attemptsUsed + 1}/{mine.window.maxAttempts ?? quiz.maxAttempts}</b> của bạn.
          </>
        ),
        confirmText: "Bắt đầu",
        tone: cutShort ? "warning" : "primary",
      });
      if (!ok) return;
    }
    setStarting(true);
    try {
      const attempt = await startQuizAttempt(courseId, quizId);
      router.push(attemptHref(attempt.id));
    } catch (err) {
      toast.error("Không thể bắt đầu làm bài", formatQuizApiError(err, "Vui lòng tải lại trang và thử lại."));
      void load();
    } finally {
      setStarting(false);
    }
  };

  const totalAttempts = teacherData ? teacherData.rows.reduce((sum, r) => sum + r.attemptCount, 0) : 0;

  const handleUnpublish = async () => {
    if (!quiz) return;
    const ok = await confirm({
      title: "Gỡ công bố đề kiểm tra?",
      message: "Đề trở về bản nháp, học viên không còn thấy đề và thông báo \"đề mới\" đã gửi sẽ được thu hồi. Bạn có thể chỉnh sửa rồi xuất bản lại.",
      confirmText: "Gỡ công bố",
      tone: "warning",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await unpublishQuiz(courseId, quizId);
      toast.success("Đã gỡ công bố", "Đề kiểm tra đã trở về bản nháp.");
      await load();
    } catch (err) {
      toast.error("Không thể gỡ công bố", formatQuizApiError(err));
      void load();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!quiz) return;
    const ok = await confirm({
      title: "Xóa đề kiểm tra?",
      message: `Đề "${quiz.title}" và cột điểm của đề sẽ bị xóa vĩnh viễn. Chỉ xóa được khi chưa có học viên nào làm bài.`,
      confirmText: "Xóa đề",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteQuiz(courseId, quizId);
      toast.success("Đã xóa đề kiểm tra");
      router.push(`${coursePath}#module-section-${quiz.moduleId}`);
    } catch (err) {
      toast.error("Không thể xóa đề", formatQuizApiError(err));
      void load();
    } finally {
      setBusy(false);
    }
  };

  // ===================== Banner =====================
  const heroStats = (): HeroStat[] => {
    if (!quiz) return [];
    const stats: HeroStat[] = [
      { dot: "amber", label: `Hạn làm ${formatDateTime(quiz.dueAt)}` },
      { dot: "violet", label: `${quiz.questionCount} câu · ${formatScore(quiz.totalMaxScore)} điểm` },
      { dot: "sky", label: quiz.durationMinutes ? formatMinutes(quiz.durationMinutes) : "Không giới hạn giờ" },
      { dot: "slate", label: quiz.maxAttempts > 1 ? `${quiz.maxAttempts} lượt · ${ATTEMPT_GRADING_LABEL[quiz.attemptGrading]}` : "1 lượt" },
    ];
    if (role === "STUDENT" && mine?.gradeScore !== null && mine?.gradeScore !== undefined) {
      stats.push({
        icon: Award,
        highlight: true,
        label: `Điểm: ${formatScore(mine.gradeScore)}/${formatScore(quiz.totalMaxScore)}${mine.gradeOverridden ? " (giáo viên đã điều chỉnh)" : ""}`,
      });
    }
    if (role === "TEACHER" && teacherData) {
      stats.push({ dot: "emerald", label: `${teacherData.summary.attempted}/${teacherData.summary.enrolled} đã làm` });
    }
    if (isArchived) stats.push({ dot: "slate", label: role === "TEACHER" ? "Khóa học đã lưu trữ (chỉ đọc)" : "Khóa học đã lưu trữ" });
    return stats;
  };

  const heroStatus = (() => {
    if (!quiz) return undefined;
    const caption = "Trạng thái đề";
    if (quiz.status === "DRAFT") return { caption, label: "Bản nháp", tone: "amber" as const };
    if (quiz.status === "CLOSED") return { caption, label: "Đã đóng", tone: "slate" as const };
    if (role === "STUDENT" && mine?.window.reason === "COURSE_CLOSED") {
      return { caption, label: "Khóa học đã kết thúc", tone: "slate" as const };
    }
    if (new Date(quiz.openAt).getTime() > now) return { caption, label: "Chưa mở", tone: "amber" as const };
    if (new Date(quiz.dueAt).getTime() < now) return { caption, label: "Đã hết hạn", tone: "slate" as const };
    return { caption, label: "Đang mở", tone: "emerald" as const };
  })();

  const heroActions =
    role === "TEACHER" ? (
      <>
        {quiz && quiz.status !== "CLOSED" && !isArchived && (
          <HeroButton variant="solid" href={`/teacher/content/courses/${courseId}/lessons/new?section=${quiz.moduleId}&type=QUIZ&quizId=${quiz.id}`}>
            <Pencil className="h-4 w-4" /> Chỉnh sửa
          </HeroButton>
        )}
        {quiz && quiz.status !== "DRAFT" && (
          <HeroButton href={`/teacher/content/courses/${courseId}/quizzes/${quiz.id}/analysis`}>
            <BarChart3 className="h-4 w-4" /> Phân tích đề
          </HeroButton>
        )}
        {/* CS-13: chưa ai làm → gỡ công bố về nháp / xóa đề (máy chủ vẫn kiểm tra lại) */}
        {quiz && teacherData && totalAttempts === 0 && !isArchived && quiz.status === "PUBLISHED" && (
          <HeroButton onClick={handleUnpublish} disabled={busy}>
            <Undo2 className="h-4 w-4" /> Gỡ công bố
          </HeroButton>
        )}
        {quiz && teacherData && totalAttempts === 0 && !isArchived && (
          <HeroButton onClick={handleDelete} disabled={busy}>
            <Trash2 className="h-4 w-4" /> Xóa đề
          </HeroButton>
        )}
        <HeroButton href={`${coursePath}#module-section-${quiz?.moduleId ?? ""}`}>
          <ArrowLeft className="h-4 w-4" /> Về trang khóa học
        </HeroButton>
      </>
    ) : (
      <HeroButton href={`${coursePath}#module-section-${quiz?.moduleId ?? ""}`}>
        <ArrowLeft className="h-4 w-4" /> Về trang khóa học
      </HeroButton>
    );

  // ===================== Học viên =====================
  const renderAttemptRow = (a: AttemptSummaryDto) => {
    const st = ATTEMPT_STATUS_LABEL[a.status];
    return (
      <tr key={a.id} className="align-middle">
        <td className="px-5 py-3 text-center font-semibold text-slate-800">{a.attemptNumber}</td>
        <td className="px-3 py-3 text-center">
          <Badge tone={st.tone} fixed>
            {st.label}
          </Badge>
        </td>
        <td className="whitespace-nowrap px-3 py-3 text-center tabular-nums text-slate-700">{formatDateTime(a.startedAt)}</td>
        <td className="whitespace-nowrap px-3 py-3 text-center tabular-nums text-slate-700">{a.submittedAt ? formatDateTime(a.submittedAt) : "—"}</td>
        <td className="px-3 py-3 text-center text-slate-700">{attemptDuration(a)}</td>
        <td className={`px-3 py-3 text-center font-bold ${scoreToneClass(a.totalScore, quiz?.totalMaxScore)}`}>
          {a.totalScore !== null ? `${formatScore(a.totalScore)}/${formatScore(quiz?.totalMaxScore)}` : "—"}
        </td>
        <td className="px-5 py-3 text-center">
          {a.status === "IN_PROGRESS" ? (
            <button
              type="button"
              onClick={() => router.push(attemptHref(a.id))}
              className="inline-flex h-9 w-[124px] items-center justify-center gap-1.5 rounded-lg bg-brand text-[12.5px] font-semibold text-white hover:bg-brand-hover"
            >
              <Play className="h-3.5 w-3.5" /> Tiếp tục
            </button>
          ) : (
            <button
              type="button"
              onClick={() => router.push(resultHref(a.id))}
              className="inline-flex h-9 w-[124px] items-center justify-center gap-1.5 rounded-lg border border-brand/40 bg-white text-[12.5px] font-semibold text-brand hover:bg-blue-50"
            >
              <Eye className="h-3.5 w-3.5" /> Xem kết quả
            </button>
          )}
        </td>
      </tr>
    );
  };

  const renderStudentActions = () => {
    if (!quiz || !mine) return null;
    const { window } = mine;
    if (window.inProgressAttemptId) {
      return (
        <div className="flex flex-col items-center gap-3">
          {mine.inProgressDeadlineAt && (
            <p className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13.5px] text-amber-900">
              <Timer className="h-4 w-4 text-amber-600" />
              Bạn đang có một lượt dở — còn <Countdown deadlineAt={mine.inProgressDeadlineAt} offsetMs={offsetMs} />
            </p>
          )}
          <button
            type="button"
            disabled={starting}
            onClick={handleStart}
            className="inline-flex items-center gap-2 rounded-xl bg-brand px-6 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover disabled:opacity-60"
          >
            {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Tiếp tục làm bài
          </button>
        </div>
      );
    }
    if (!window.canStart) {
      return (
        <div className="flex items-start justify-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-[13.5px] text-slate-700">
          <Lock className="mt-0.5 h-4.5 w-4.5 shrink-0 text-slate-500" />
          <span>{window.reason ? ATTEMPT_BLOCK_TEXT[window.reason] : "Hiện không thể làm bài."}</span>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center gap-2">
        <button
          type="button"
          disabled={starting}
          onClick={handleStart}
          className="inline-flex items-center gap-2 rounded-xl bg-brand px-6 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover disabled:opacity-60"
        >
          {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          {window.attemptsUsed > 0 ? "Làm lại" : "Bắt đầu làm bài"}
        </button>
        <p className="text-[12.5px] text-slate-500">
          Còn <b>{window.attemptsLeft}</b>/{window.maxAttempts ?? quiz.maxAttempts} lượt
          {quiz.durationMinutes ? ` · ${formatMinutes(quiz.durationMinutes + (mine.override?.extraMinutes ?? 0))} mỗi lượt` : ""}
          {window.isPastDue ? "" : ` · hạn ${formatDateTime(window.dueAt ?? quiz.dueAt)}`}
        </p>
      </div>
    );
  };

  const renderStudentBody = () => {
    if (!quiz || !mine) return null;
    return (
      <Card title="Lượt làm bài của bạn" icon={ListChecks}>
        {mine.attempts.length === 0 ? (
          <p className="px-5 py-8 text-center text-[13.5px] text-slate-500">Bạn chưa làm đề kiểm tra này.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[13px]">
              <thead className="bg-slate-50 text-[11.5px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-2.5 text-center font-semibold">Lượt</th>
                  <th className="px-3 py-2.5 text-center font-semibold">Trạng thái</th>
                  <th className="px-3 py-2.5 text-center font-semibold">Bắt đầu</th>
                  <th className="px-3 py-2.5 text-center font-semibold">Nộp lúc</th>
                  <th className="px-3 py-2.5 text-center font-semibold">Thời gian làm</th>
                  <th className="px-3 py-2.5 text-center font-semibold">Điểm</th>
                  <th className="px-5 py-2.5 text-center font-semibold">Xem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">{mine.attempts.map(renderAttemptRow)}</tbody>
            </table>
          </div>
        )}
        {/* Điểm sổ đã được giáo viên sửa → giải thích + xem lịch sử ngay tại đây */}
        {mine.gradeOverridden && mine.gradeScore !== null && quiz && (
          <div className="border-t border-slate-100 px-5 py-4">
            <StudentAdjustedGradeNotice courseId={courseId} quizId={quizId} gradeScore={mine.gradeScore} maxScore={quiz.totalMaxScore} />
          </div>
        )}
        {/* CS-15: ngoại lệ giáo viên cấp riêng cho học viên này */}
        {mine.override && (
          <p className="flex items-start gap-2 border-t border-slate-100 bg-blue-50/60 px-5 py-3 text-[13px] text-slate-700">
            <UserCog className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
            <span>
              Giáo viên đã cấp riêng cho bạn:{" "}
              {[
                mine.override.extraAttempts ? `thêm ${mine.override.extraAttempts} lượt` : null,
                mine.override.extraMinutes ? `thêm ${mine.override.extraMinutes} phút mỗi lượt` : null,
                mine.override.dueAt ? `hạn riêng ${formatDateTime(mine.override.dueAt)}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </p>
        )}
        {mine.answerVisibility === "PENDING" && mine.attempts.length > 0 && (
          <p className="flex items-start gap-2 border-t border-slate-100 px-5 py-3 text-[13px] text-slate-600">
            <Eye className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            {mine.answerReview === "AFTER_CLOSE"
              ? "Đáp án đúng sẽ được công bố sau khi đề đóng."
              : "Đáp án đúng sẽ được công bố sau lượt làm cuối cùng của bạn (hoặc khi đề đóng)."}
          </p>
        )}
        <div className="border-t border-slate-100 px-5 py-4">{renderStudentActions()}</div>
      </Card>
    );
  };

  // ===================== Giáo viên =====================
  const renderTeacherBody = () => {
    if (!quiz || !teacherData) return null;
    const { summary, rows } = teacherData;
    const filters: { key: typeof filter; label: string; count: number }[] = [
      { key: "all", label: "Tất cả", count: rows.length },
      { key: "attempted", label: "Đã làm", count: summary.attempted },
      { key: "inProgress", label: "Đang làm", count: summary.inProgress },
      { key: "missing", label: "Chưa làm", count: summary.notAttempted },
    ];
    const visible = rows.filter((r) => {
      if (filter === "attempted") return r.attemptCount > 0;
      if (filter === "inProgress") return r.inProgress;
      if (filter === "missing") return r.attemptCount === 0;
      return true;
    });
    const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
    const current = Math.min(page, pageCount);
    const paged = visible.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
    const max = formatScore(quiz.totalMaxScore);

    return (
      <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <StatTile label="Học viên" value={summary.enrolled} tone="slate" />
          <StatTile label="Đã làm" value={summary.attempted} tone="emerald" />
          <StatTile label="Đang làm" value={summary.inProgress} tone="amber" />
          <StatTile label="Chưa làm" value={summary.notAttempted} tone="red" />
          <StatTile label="Điểm TB" value={summary.averageScore !== null ? formatScore(summary.averageScore) : "—"} tone="violet" />
        </div>

        <Card title="Kết quả theo học viên" icon={Users} centerTitle>
          {rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-[13.5px] text-slate-500">Khóa học chưa có học viên nào.</p>
          ) : (
            <div className="overflow-x-auto">
              <div className="flex flex-wrap gap-1.5 border-b border-slate-100 px-4 py-2.5">
                {filters.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => {
                      setFilter(f.key);
                      setPage(1);
                    }}
                    className={`rounded-full px-3 py-1 text-[12.5px] font-semibold transition ${
                      filter === f.key ? "bg-brand text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {f.label} <span className={filter === f.key ? "text-blue-100" : "text-slate-400"}>{f.count}</span>
                  </button>
                ))}
              </div>
              <table className="w-full min-w-[1000px] text-left text-[13px]">
                <thead className="bg-slate-50 text-[11.5px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5 font-semibold">Học viên</th>
                    <th className="px-3 py-2.5 text-center font-semibold">Trạng thái</th>
                    <th className="px-3 py-2.5 text-center font-semibold">Số lượt</th>
                    <th className="px-3 py-2.5 text-center font-semibold">Cao nhất</th>
                    <th className="px-3 py-2.5 text-center font-semibold">Gần nhất</th>
                    <th className="px-3 py-2.5 text-center font-semibold">Điểm sổ</th>
                    <th className="px-3 py-2.5 text-center font-semibold">Các lượt</th>
                    <th className="px-5 py-2.5 text-center font-semibold">Ngoại lệ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paged.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-5 py-8 text-center text-[13px] text-slate-400">
                        Không có học viên nào trong bộ lọc này.
                      </td>
                    </tr>
                  )}
                  {paged.map((r) => (
                    <tr key={r.student.id} className={`align-middle ${r.inProgress ? "bg-amber-50/40" : ""}`}>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          {/* eslint-disable-next-line @next/next/no-img-element -- avatar từ Cloudinary / ảnh tĩnh */}
                          <img src={r.student.avatarUrl || "/images/student.webp"} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-slate-200" />
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-slate-800">{r.student.fullName}</span>
                            <span className="block truncate text-[11.5px] text-slate-500">{r.student.email}</span>
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center">
                        {r.inProgress ? (
                          <Badge tone="warning" fixed>
                            <Clock className="h-3.5 w-3.5" /> Đang làm
                          </Badge>
                        ) : r.attemptCount > 0 ? (
                          <Badge tone="success" fixed>
                            <CheckSquare className="h-3.5 w-3.5" /> Đã làm
                          </Badge>
                        ) : (
                          <Badge tone={teacherData.window.isPastDue ? "danger" : "neutral"} fixed>
                            {teacherData.window.isPastDue ? <AlertTriangle className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                            {teacherData.window.isPastDue ? "Chưa làm (quá hạn)" : "Chưa làm"}
                          </Badge>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center text-slate-700">
                        {r.attemptCount}/{quiz.maxAttempts + (r.override?.extraAttempts ?? 0)}
                      </td>
                      <td className={`px-3 py-3 text-center font-semibold ${scoreToneClass(r.bestScore, quiz.totalMaxScore)}`}>{r.bestScore !== null ? `${formatScore(r.bestScore)}/${max}` : "—"}</td>
                      <td className={`px-3 py-3 text-center font-semibold ${scoreToneClass(r.latestScore, quiz.totalMaxScore)}`}>{r.latestScore !== null ? `${formatScore(r.latestScore)}/${max}` : "—"}</td>
                      <td className={`px-3 py-3 text-center font-bold ${scoreToneClass(r.gradeScore, quiz.totalMaxScore)}`}>
                        {r.gradeScore !== null && quiz.gradeItemId ? (
                          // Bấm để xem lịch sử điểm; chấm cam = đã sửa tay trong sổ điểm (cùng ký hiệu với Sổ điểm)
                          <button
                            type="button"
                            onClick={() => setHistoryFor({ id: r.student.id, fullName: r.student.fullName })}
                            title={r.gradeOverridden ? "Đã sửa trong Sổ điểm — bấm để xem lịch sử điểm" : "Bấm để xem lịch sử điểm"}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 underline decoration-dotted decoration-slate-300 underline-offset-4 transition hover:bg-slate-100"
                          >
                            {r.gradeOverridden && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
                            {formatScore(r.gradeScore)}/{max}
                          </button>
                        ) : r.gradeScore !== null ? (
                          `${formatScore(r.gradeScore)}/${max}`
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-5 py-3 text-center">
                        {r.attempts.length ? (
                          <div className="inline-flex flex-wrap justify-center gap-1">
                            {r.attempts.map((a) => (
                              <button
                                key={a.id}
                                type="button"
                                disabled={a.status === "IN_PROGRESS"}
                                onClick={() => router.push(resultHref(a.id))}
                                title={a.status === "IN_PROGRESS" ? "Đang làm" : `Lượt ${a.attemptNumber}: ${formatScore(a.totalScore)}/${max}`}
                                className={`inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg border px-2 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                                  a.status === "IN_PROGRESS"
                                    ? "border-amber-200 bg-amber-50 text-amber-700"
                                    : "border-brand/40 bg-white text-brand hover:bg-blue-50"
                                }`}
                              >
                                <Eye className="h-3.5 w-3.5" /> {a.attemptNumber}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-center">
                        <button
                          type="button"
                          disabled={isArchived}
                          onClick={() => setManaging(r)}
                          title="Thêm lượt, thêm giờ, hạn riêng hoặc hủy lượt làm của học viên này"
                          className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                            r.override ? "border-brand bg-blue-50 text-brand" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          <UserCog className="h-3.5 w-3.5" /> {r.override ? "Đã cấp" : "Quản lý"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {teacherData.rows.some((r) => r.gradeOverridden) && (
                <p className="flex items-center gap-1.5 border-t border-slate-100 px-5 py-2.5 text-[12px] text-slate-500">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Điểm sổ đã được giáo viên sửa trong Sổ điểm · bấm vào điểm sổ để xem lịch sử
                </p>
              )}
              {visible.length > PAGE_SIZE && (
                <Pagination
                  page={current}
                  pageCount={pageCount}
                  from={(current - 1) * PAGE_SIZE + 1}
                  to={Math.min(current * PAGE_SIZE, visible.length)}
                  total={visible.length}
                  onChange={setPage}
                />
              )}
            </div>
          )}
        </Card>
      </>
    );
  };

  return (
    <CourseShell course={course} courseId={courseId} role={role} backHref={backHref} activeModuleId={quiz?.moduleId} pageTitle={quiz?.title}>
      <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
        <CourseHero
          eyebrow={{
            icon: CheckSquare,
            primary: course?.name ?? "Khóa học",
            primaryHref: coursePath,
            secondary: topic?.title,
            secondaryHref: topic ? `${coursePath}#module-section-${topic.id}` : undefined,
          }}
          title={quiz?.title ?? "Đề kiểm tra"}
          stats={heroStats()}
          brandTag="Đề kiểm tra"
          status={heroStatus}
          actions={heroActions}
        />
      </div>

      <main className="page-enter mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
        {error && forbidden ? (
          <AccessDenied variant="inline" message={error} backHref={coursePath} backLabel="Về trang khóa học" />
        ) : error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">{error}</div>
        ) : !quiz ? (
          <div className="grid place-items-center rounded-2xl bg-white py-20">
            <Loader2 className="h-6 w-6 animate-spin text-brand" />
          </div>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-5">
              <Card title="Hướng dẫn làm bài" icon={FileText}>
                {quiz.instructions ? (
                  <RichContent html={quiz.instructions} className="px-5 py-4 !text-[14.5px] text-slate-700" />
                ) : (
                  <p className="px-5 py-6 text-[13.5px] italic text-slate-400">Giáo viên chưa thêm hướng dẫn cho đề này.</p>
                )}
              </Card>
              {role === "STUDENT" ? renderStudentBody() : renderTeacherBody()}
              {regrading && (
                <RegradeModal
                  courseId={courseId}
                  quizId={quizId}
                  question={regrading}
                  onClose={() => setRegrading(null)}
                  onDone={() => {
                    setRegrading(null);
                    void load();
                  }}
                />
              )}
              {managing && (
                <StudentExceptionModal
                  courseId={courseId}
                  quiz={quiz}
                  row={managing}
                  onClose={() => setManaging(null)}
                  onChanged={() => {
                    setManaging(null);
                    void load();
                  }}
                />
              )}
              {historyFor && quiz.gradeItemId && (
                <TeacherGradeHistoryModal
                  courseId={courseId}
                  gradeItemId={quiz.gradeItemId}
                  category="QUIZ"
                  student={historyFor}
                  activityTitle={quiz.title}
                  editHref={`${coursePath}?tab=grades`}
                  onClose={() => setHistoryFor(null)}
                />
              )}
            </div>

            <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
              <Card title="Thông tin đề" icon={Info}>
                <div className="py-2">
                  <InfoRow icon={CalendarDays} label="Mở đề" value={formatDateTime(quiz.openAt)} />
                  <InfoRow icon={CalendarClock} label="Hạn đóng" value={formatDateTime(quiz.dueAt)} />
                  <InfoRow icon={Timer} label="Thời lượng" value={formatMinutes(quiz.durationMinutes)} />
                  <InfoRow icon={Repeat} label="Số lượt" value={`${quiz.maxAttempts} lượt`} />
                  {quiz.maxAttempts > 1 && <InfoRow icon={Award} label="Cách tính điểm" value={ATTEMPT_GRADING_LABEL[quiz.attemptGrading]} />}
                  <InfoRow icon={ListChecks} label="Câu hỏi" value={`${quiz.questionCount} câu · ${formatScore(quiz.totalMaxScore)} điểm`} />
                  {/* Cài đặt chống chép bài — chỉ có ý nghĩa với giáo viên */}
                  {role === "TEACHER" && (
                    <InfoRow
                      icon={Shuffle}
                      label="Trộn đề"
                      value={
                        quiz.shuffleQuestions || quiz.shuffleChoices
                          ? [quiz.shuffleQuestions && "câu hỏi", quiz.shuffleChoices && "đáp án"].filter(Boolean).join(" và ")
                          : "Không"
                      }
                    />
                  )}
                  <InfoRow
                    icon={Eye}
                    label="Đáp án"
                    value={
                      quiz.answerReview && quiz.answerReview !== "NEVER" ? (
                        <span className="text-emerald-700">Hiện {ANSWER_REVIEW_LABEL[quiz.answerReview].toLowerCase()}</span>
                      ) : (
                        "Không hiện đáp án"
                      )
                    }
                  />
                  <InfoRow
                    icon={ListChecks}
                    label="Xem lại bài"
                    value={quiz.allowResponseReview ? "Học viên xem lại được lựa chọn của mình" : "Chỉ xem điểm"}
                  />
                  <InfoRow
                    icon={Award}
                    label="Sổ điểm"
                    value={quiz.scoringEnabled ? "Có tính vào sổ điểm" : <span className="text-slate-600">Không tính điểm <span className="whitespace-nowrap">(luyện tập)</span></span>}
                  />
                </div>
              </Card>
              {role === "TEACHER" && quiz.questions && quiz.questions.length > 0 && (
                <Card title={`Câu hỏi trong đề (${quiz.questions.length})`} icon={ListChecks}>
                  <ol className="max-h-[40vh] divide-y divide-slate-100 overflow-y-auto">
                    {quiz.questions.map((q) => (
                      <li key={q.id} className="flex gap-2.5 px-4 py-2.5 text-[13px]">
                        <span className="w-5 shrink-0 text-right text-[11.5px] font-semibold text-slate-400">{q.orderIndex}</span>
                        <span className="min-w-0 flex-1 truncate text-slate-700" title={q.questionSnapshot.content}>
                          {q.questionSnapshot.content}
                        </span>
                        <span className="shrink-0 text-[11.5px] font-semibold text-slate-500">
                          {Number(q.maxScore) === 0 ? "Đã loại" : `${formatScore(q.maxScore)} đ`}
                          {q.creditAll ? " · cho điểm tất cả" : ""}
                        </span>
                        {/* CS-11: chấm lại câu của đề đã công bố / đã đóng */}
                        {quiz.status !== "DRAFT" && !isArchived && (
                          <button
                            type="button"
                            onClick={() => setRegrading(q)}
                            title="Chấm lại câu này: đổi đáp án đúng, cho điểm tất cả hoặc loại câu"
                            className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-blue-50 hover:text-brand"
                          >
                            <Wrench className="h-3.5 w-3.5" />
                            <span className="sr-only">Chấm lại câu {q.orderIndex}</span>
                          </button>
                        )}
                      </li>
                    ))}
                  </ol>
                </Card>
              )}
            </aside>
          </div>
        )}
      </main>
    </CourseShell>
  );
}

// =========================================================================
// CS-11: chấm lại một câu hỏi
// =========================================================================

const REGRADE_OPTIONS: { value: RegradeMode; label: string; hint: string }[] = [
  { value: "CHANGE_ANSWER", label: "Đổi đáp án đúng", hint: "Sửa đáp án đánh nhầm; mọi lượt đã nộp được chấm lại theo đáp án mới." },
  { value: "CREDIT_ALL", label: "Cho điểm tất cả", hint: "Mọi lượt đều được trọn điểm câu này (câu sai đề, gây hiểu nhầm)." },
  { value: "DROP", label: "Loại câu", hint: "Câu không tính điểm nữa; tổng điểm của đề giảm tương ứng." },
];

function RegradeModal({
  courseId,
  quizId,
  question,
  onClose,
  onDone,
}: {
  courseId: string;
  quizId: string;
  question: QuizQuestionDto;
  onClose: () => void;
  onDone: () => void;
}) {
  const confirm = useConfirm();
  const snapshot = question.questionSnapshot;
  const [mode, setMode] = useState<RegradeMode>("CHANGE_ANSWER");
  const [correct, setCorrect] = useState<string[]>(() => snapshot.choices.filter((c) => c.isCorrect).map((c) => c.id));
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const single = snapshot.questionType === "SINGLE";
  const choices = [...snapshot.choices].sort((a, b) => a.orderIndex - b.orderIndex);

  const toggle = (id: string) =>
    setCorrect((prev) => (single ? [id] : prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const submit = async () => {
    const label = REGRADE_OPTIONS.find((o) => o.value === mode)!.label.toLowerCase();
    const ok = await confirm({
      title: "Chấm lại câu hỏi?",
      message: `Mọi lượt làm đã nộp sẽ được chấm lại (${label}) và điểm sổ tự động được cập nhật kèm lịch sử "Chấm lại". Điểm bạn đã sửa tay trong sổ điểm được giữ nguyên.`,
      confirmText: "Chấm lại",
      tone: "warning",
    });
    if (!ok) return;
    setSaving(true);
    try {
      const result = await regradeQuizQuestion(courseId, quizId, question.id, {
        mode,
        ...(mode === "CHANGE_ANSWER" ? { correctChoiceIds: correct } : {}),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      toast.success(
        "Đã chấm lại câu hỏi",
        `${result.regradedAttempts} lượt được chấm lại, ${result.changedAttempts} lượt đổi điểm${
          result.manualGradesKept ? ` · giữ nguyên ${result.manualGradesKept} điểm đã sửa tay` : ""
        }.`,
      );
      onDone();
    } catch (err) {
      toast.error("Không thể chấm lại", formatQuizApiError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Chấm lại câu ${question.orderIndex}`} widthClass="max-w-[600px]">
      <div className="space-y-4 px-5 py-4 text-[13.5px]">
        <QuestionContent content={snapshot.content} className="rounded-lg bg-slate-50 px-3 py-2 text-slate-700" />
        <fieldset className="space-y-2">
          <legend className="mb-1 font-semibold text-slate-800">Cách chấm lại</legend>
          {REGRADE_OPTIONS.map((o) => (
            <label key={o.value} className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50">
              <input type="radio" name="regrade-mode" className="mt-1" checked={mode === o.value} onChange={() => setMode(o.value)} />
              <span>
                <span className="font-semibold text-slate-800">{o.label}</span>
                <span className="block text-[12.5px] text-slate-500">{o.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {mode === "CHANGE_ANSWER" && (
          <fieldset className="space-y-1.5">
            <legend className="mb-1 font-semibold text-slate-800">
              Đáp án đúng mới {single ? "(chọn một)" : "(chọn một hoặc nhiều, chừa ít nhất một lựa chọn sai)"}
            </legend>
            {choices.map((c, i) => (
              <label key={c.id} className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50">
                <input
                  type={single ? "radio" : "checkbox"}
                  name="regrade-correct"
                  className="mt-1"
                  checked={correct.includes(c.id)}
                  onChange={() => toggle(c.id)}
                />
                <span className="text-slate-700">
                  <b className="mr-1">{String.fromCharCode(65 + i)}.</b>
                  {c.content}
                  {c.isCorrect && <span className="ml-1.5 text-[11.5px] font-semibold text-emerald-700">(đáp án hiện tại)</span>}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <label className="block">
          <span className="mb-1 block font-semibold text-slate-800">Ghi chú (không bắt buộc)</span>
          <input
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ví dụ: đánh nhầm đáp án câu 5"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-brand"
          />
        </label>
        <p className="text-[12px] text-slate-500">
          Chấm lại chỉ sửa câu trong đề này. Hãy sửa cả câu gốc trong ngân hàng câu hỏi nếu muốn dùng lại cho đề khác.
        </p>
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
        <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-50">
          Hủy
        </button>
        <button
          type="button"
          disabled={saving || (mode === "CHANGE_ANSWER" && correct.length === 0)}
          onClick={submit}
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-[13px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Chấm lại
        </button>
      </div>
    </Modal>
  );
}

// =========================================================================
// CS-15: ngoại lệ theo học viên + hủy lượt
// =========================================================================

/** ISO → giá trị cho <input type="datetime-local"> theo giờ máy */
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function StudentExceptionModal({
  courseId,
  quiz,
  row,
  onClose,
  onChanged,
}: {
  courseId: string;
  quiz: QuizDto;
  row: TeacherAttemptRowDto;
  onClose: () => void;
  onChanged: () => void;
}) {
  const confirm = useConfirm();
  const [extraAttempts, setExtraAttempts] = useState(String(row.override?.extraAttempts ?? 0));
  const [extraMinutes, setExtraMinutes] = useState(String(row.override?.extraMinutes ?? 0));
  const [dueAt, setDueAt] = useState(toLocalInput(row.override?.dueAt));
  const [saving, setSaving] = useState(false);

  const confirmExposure = async (action: (acknowledged: boolean) => Promise<unknown>) => {
    try {
      await action(false);
    } catch (err) {
      if (!isAnswersExposedError(err)) throw err;
      const confirmed = await confirm({
        title: "Cho làm lại sau khi đáp án đã hiển thị?",
        message: formatQuizApiError(err),
        confirmText: "Vẫn tiếp tục",
        tone: "warning",
      });
      if (!confirmed) return false;
      await action(true);
    }
    return true;
  };

  const save = async () => {
    const attempts = Number(extraAttempts) || 0;
    const minutes = Number(extraMinutes) || 0;
    if (attempts < 0 || attempts > 20 || minutes < 0 || minutes > 1440) {
      toast.error("Giá trị không hợp lệ", "Số lượt thêm từ 0 đến 20, số phút thêm từ 0 đến 1440.");
      return;
    }
    const payload = { extraAttempts: attempts, extraMinutes: minutes, dueAt: dueAt ? new Date(dueAt).toISOString() : null };
    setSaving(true);
    try {
      const saved = await confirmExposure((acknowledgeAnswerExposure) =>
        saveQuizOverride(courseId, quiz.id, row.student.id, { ...payload, acknowledgeAnswerExposure }),
      );
      if (!saved) return;
      toast.success("Đã lưu ngoại lệ", row.student.fullName);
      onChanged();
    } catch (err) {
      toast.error("Không lưu được ngoại lệ", formatQuizApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const removeOverride = async () => {
    setSaving(true);
    try {
      if (!(await confirmExposure((ack) => deleteQuizOverride(courseId, quiz.id, row.student.id, ack)))) return;
      toast.success("Đã bỏ ngoại lệ", row.student.fullName);
      onChanged();
    } catch (err) {
      toast.error("Không bỏ được ngoại lệ", formatQuizApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const cancelAttempt = async (a: AttemptSummaryDto) => {
    const ok = await confirm({
      title: `Hủy lượt ${a.attemptNumber} của ${row.student.fullName}?`,
      message:
        "Lượt làm bị xóa và trả lại cho học viên (vd. rớt mạng bị tự nộp). Điểm của lượt được lưu vào nhật ký hệ thống; điểm sổ được tính lại từ các lượt còn lại.",
      confirmText: "Hủy lượt",
      tone: "danger",
    });
    if (!ok) return;
    setSaving(true);
    try {
      if (!(await confirmExposure((ack) => deleteQuizAttempt(courseId, quiz.id, a.id, ack)))) return;
      toast.success("Đã hủy lượt làm bài");
      onChanged();
    } catch (err) {
      toast.error("Không hủy được lượt", formatQuizApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const inputCls = "w-full rounded-lg border border-slate-300 px-3 py-2 text-[13.5px] outline-none focus:border-brand";
  return (
    <Modal open onClose={onClose} title={`Ngoại lệ: ${row.student.fullName}`} widthClass="max-w-[560px]">
      <div className="space-y-4 px-5 py-4 text-[13.5px]">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-800">Thêm lượt</span>
            <input type="number" min={0} max={20} value={extraAttempts} onChange={(e) => setExtraAttempts(e.target.value)} className={inputCls} />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-800">Thêm phút</span>
            <input
              type="number"
              min={0}
              max={1440}
              value={extraMinutes}
              disabled={!quiz.durationMinutes}
              onChange={(e) => setExtraMinutes(e.target.value)}
              className={`${inputCls} disabled:bg-slate-50`}
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-800">Hạn riêng</span>
            <input type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} className={inputCls} />
          </label>
        </div>
        <p className="text-[12px] text-slate-500">
          Đề: {quiz.maxAttempts} lượt{quiz.durationMinutes ? ` · ${formatMinutes(quiz.durationMinutes)} mỗi lượt` : " · không giới hạn giờ"} · hạn{" "}
          {formatDateTime(quiz.dueAt)}. Lượt đang làm dở được nới hạn ngay theo ngoại lệ mới.
        </p>
        <div>
          <p className="mb-1.5 font-semibold text-slate-800">Các lượt đã làm</p>
          {row.attempts.length === 0 ? (
            <p className="text-[12.5px] text-slate-500">Học viên chưa làm lượt nào.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {row.attempts.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-slate-700">
                    Lượt {a.attemptNumber} · {ATTEMPT_STATUS_LABEL[a.status].label}
                    {a.totalScore !== null ? ` · ${formatScore(a.totalScore)}/${formatScore(quiz.totalMaxScore)}` : ""}
                  </span>
                  <button
                    type="button"
                    disabled={saving || a.status === "IN_PROGRESS"}
                    onClick={() => cancelAttempt(a)}
                    title={a.status === "IN_PROGRESS" ? "Chờ học viên nộp bài rồi mới hủy được" : "Hủy lượt này và trả lại lượt cho học viên"}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Hủy lượt
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 px-5 py-3">
        <div>
          {row.override && (
            <button type="button" disabled={saving} onClick={removeOverride} className="rounded-lg px-3 py-2 text-[13px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60">
              Bỏ ngoại lệ
            </button>
          )}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-50">
            Đóng
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={save}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-[13px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Lưu ngoại lệ
          </button>
        </div>
      </div>
    </Modal>
  );
}
