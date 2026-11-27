"use client";

import { useEffect, useMemo, useState } from "react";
import { useDialogFocus } from "@/components/ui/useDialogFocus";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  Award,
  Calculator,
  CheckSquare,
  ChevronDown,
  ClipboardList,
  Clock,
  ExternalLink,
  History,
  Loader2,
  MessageSquareText,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { isForbiddenError } from "@/lib/api/http-client";
import AccessDenied from "@/app/components/common/AccessDenied";
import { fetchMyCourseGrades } from "@/lib/api/gradebook-api";
import type { GradeHistoryEntryDto, MyCourseGradeItemDto, MyCourseGradesResponse } from "@/lib/types/gradebook";
import { formatDateTime } from "@/lib/assignment-utils";
import RichContent from "@/components/content/RichContent";

interface StudentGradesViewProps {
  courseId: string;
  /** Đường dẫn trang khóa học của học viên để liên kết tới bài tập / đề kiểm tra */
  coursePath: string;
}

// =============================================================================
// Tiện ích hiển thị điểm (đồng bộ màu với sổ điểm giáo viên)
// =============================================================================

function scoreToneClass(scoreOn10?: string | null): string {
  if (!scoreOn10) return "text-slate-400";
  const v = Number(scoreOn10);
  if (v >= 8) return "text-emerald-700";
  if (v >= 5) return "text-slate-800";
  return "text-rose-600";
}

/** Xếp loại theo thang 10 */
function rankOf(score?: string | null): { label: string; cls: string } | null {
  if (!score) return null;
  const v = Number(score);
  if (v >= 9) return { label: "Xuất sắc", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  if (v >= 8) return { label: "Giỏi", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  if (v >= 6.5) return { label: "Khá", cls: "bg-blue-50 text-brand border-blue-200" };
  if (v >= 5) return { label: "Trung bình", cls: "bg-amber-50 text-amber-700 border-amber-200" };
  return { label: "Chưa đạt", cls: "bg-rose-50 text-rose-700 border-rose-200" };
}

const plainText = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

const fmt2 = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
/** Phần trăm gọn: 50 → "50%", 33.333 → "33.33%" */
const fmtPct = (n: number) => `${Number(fmt2(n))}%`;

/** Tình trạng hạn của đầu điểm theo thời điểm xem (bài đã qua hạn không còn là "Đang mở") */
const windowLabel = (item: MyCourseGradeItemDto, now: number) =>
  item.status === "CLOSED" ? "Đã đóng" : new Date(item.dueAt).getTime() < now ? "Đã hết hạn" : "Đang mở";

export type DetailTab = "feedback" | "history";

/** Trọng số thực tế của từng đầu điểm (chia đều trọng số nhóm cho các đầu điểm đã chấm) */
export function computeGradeWeights(data: MyCourseGradesResponse) {
  const { summary, config } = data;
  const wA = Number(config.assignmentWeight);
  const wQ = Number(config.quizWeight);
  const hasA = summary.assignmentAvg !== null;
  const hasQ = summary.quizAvg !== null;
  // Một nhóm chưa có điểm → nhóm còn lại được chuẩn hóa về 100% (khớp cách tính ở máy chủ)
  const effA = hasA && hasQ ? wA : hasA && wA > 0 ? 100 : 0;
  const effQ = hasA && hasQ ? wQ : hasQ && wQ > 0 ? 100 : 0;
  const map = new Map<string, { weight: number }>();
  for (const item of data.items) {
    if (!item.grade) continue;
    const isA = item.category === "ASSIGNMENT";
    const count = isA ? summary.assignmentGradedCount : summary.quizGradedCount;
    const eff = isA ? effA : effQ;
    if (count === 0 || eff === 0) continue;
    map.set(item.id, { weight: eff / count });
  }
  return { effA, effQ, map };
}
type GroupKey = "ASSIGNMENT" | "QUIZ";

// =============================================================================
// Thành phần chính
// =============================================================================

/** Báo cáo điểm cá nhân của học viên trong một khóa học (tab "Điểm số") */
export default function StudentGradesView({ courseId, coursePath }: StudentGradesViewProps) {
  const [data, setData] = useState<MyCourseGradesResponse | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<{ item: MyCourseGradeItemDto; tab: DetailTab } | null>(null);
  const [formulaOpen, setFormulaOpen] = useState(false);
  // Mốc thời gian lúc mở tab — dùng để biết đầu điểm nào đã hết hạn
  const [now] = useState(() => Date.now());
  // Nhóm đầu điểm đang thu gọn (bấm vào dòng nhóm để mở / thu gọn)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<GroupKey>>(() => new Set());
  const toggleGroup = (key: GroupKey) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => {
        if (!active) return null;
        setLoading(true);
        setError("");
        return fetchMyCourseGrades(courseId);
      })
      .then((res) => {
        if (active && res) setData(res);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setForbidden(isForbiddenError(err));
        setError(err instanceof Error ? err.message : "Không tải được điểm của bạn");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [courseId]);

  const weights = useMemo(() => (data ? computeGradeWeights(data) : null), [data]);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200/90 bg-white p-12 text-center shadow-xs">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-brand" />
        <p className="text-sm font-medium text-slate-600">Đang tải điểm số của bạn...</p>
      </div>
    );
  }
  if (error && forbidden) {
    return <AccessDenied variant="inline" message={error} backHref={coursePath} backLabel="Về trang khóa học" />;
  }
  if (error || !data || !weights) {
    return (
      <div className="rounded-xl border border-slate-200/90 bg-white p-8 text-center shadow-xs">
        <p className="font-semibold text-rose-600">{error || "Không thể hiển thị điểm số"}</p>
      </div>
    );
  }

  const { summary, classAverages, config } = data;
  const assignmentItems = data.items.filter((i) => i.category === "ASSIGNMENT");
  const quizItems = data.items.filter((i) => i.category === "QUIZ");
  // Lớp quá ít học viên có điểm → mọi TB lớp đều bị ẩn → bỏ hẳn cột cho gọn
  const showClassAvg = classAverages.finalScore !== null || data.items.some((i) => i.classAverageOn10 !== null);
  const colCount = showClassAvg ? 6 : 5;
  const rank = rankOf(summary.finalScore);
  const provisional = summary.finalScore !== null && summary.gradedCount < summary.itemCount;
  const finalDiff =
    summary.finalScore !== null && classAverages.finalScore !== null ? Number(summary.finalScore) - Number(classAverages.finalScore) : null;
  const gradedPct = summary.itemCount ? Math.round((summary.gradedCount / summary.itemCount) * 100) : 0;

  const hrefOf = (item: MyCourseGradeItemDto) =>
    item.category === "ASSIGNMENT" ? `${coursePath}/assignments/${item.sourceId}` : `${coursePath}/quizzes/${item.sourceId}`;

  const renderRows = (items: MyCourseGradeItemDto[]) =>
    items.map((item) => {
      const w = weights.map.get(item.id);
      const feedback = item.grade?.feedback ? plainText(item.grade.feedback) : "";
      return (
        <tr
          key={item.id}
          onClick={() => setDetail({ item, tab: feedback ? "feedback" : "history" })}
          className="cursor-pointer transition hover:bg-slate-50/90"
        >
          <td className="border-r border-slate-100 px-4 py-3">
            <Link
              href={hrefOf(item)}
              onClick={(e) => e.stopPropagation()}
              className="font-semibold text-brand hover:underline"
            >
              {item.title}
            </Link>
            <span className="mt-0.5 block text-[11.5px] text-slate-600">
              {windowLabel(item, now)} · hạn {formatDateTime(item.dueAt)}
            </span>
            {feedback && (
              <span className="mt-1 flex items-start gap-1.5 text-[12px] text-slate-500">
                <MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
                <span className="line-clamp-1 italic">{feedback}</span>
              </span>
            )}
          </td>
          <td className="border-r border-slate-100 px-3 py-3 text-right tabular-nums text-slate-600">
            {w ? fmtPct(w.weight) : <span className="text-slate-300">-</span>}
          </td>
          <td className="border-r border-slate-100 px-3 py-3 text-right tabular-nums">
            {item.grade ? (
              <>
                <span className={`font-semibold ${scoreToneClass(item.grade.scoreOn10)}`}>{item.grade.score}</span>
                <span className="text-[11px] text-slate-600"> / {Number(item.maxScore)}</span>
              </>
            ) : item.gradeHidden ? (
              // CS-05: giáo viên chưa công bố điểm
              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11.5px] font-medium text-slate-500">
                <Clock className="h-3 w-3" /> Chờ công bố
              </span>
            ) : item.missing ? (
              // CS-01: quá hạn / đã đóng mà chưa có điểm
              <span
                className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-[11.5px] font-semibold text-rose-700"
                title={config.missingAsZero ? "Được tính 0 điểm trong điểm tổng kết chính thức" : "Chưa tính vào điểm tổng kết"}
              >
                Thiếu bài{config.missingAsZero ? " · tính 0" : ""}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11.5px] font-medium text-slate-500">
                <Clock className="h-3 w-3" /> Chưa chấm
              </span>
            )}
          </td>
          <td className="border-r border-slate-100 px-3 py-3 text-right font-semibold tabular-nums">
            {item.grade ? <span className={scoreToneClass(item.grade.scoreOn10)}>{item.grade.scoreOn10}</span> : <span className="font-normal text-slate-300">-</span>}
          </td>
          {showClassAvg && (
            <td
              className="border-r border-slate-100 px-3 py-3 text-right tabular-nums text-slate-500"
              title={
                item.classAverage
                  ? `Trung bình lớp: ${item.classAverage} / ${item.maxScore}`
                  : item.classAverageHidden
                    ? `Chỉ hiển thị khi có từ ${data.classAverages.minGradedStudents} học viên có điểm`
                    : undefined
              }
            >
              {item.classAverageOn10 ?? <span className="text-slate-300">-</span>}
            </td>
          )}
          <td className="px-3 py-3">
            <div className="flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
              <IconAction
                icon={MessageSquareText}
                label={feedback ? "Xem nhận xét" : "Không có nhận xét"}
                disabled={!feedback}
                onClick={() => setDetail({ item, tab: "feedback" })}
                tone="blue"
              />
              <IconAction
                icon={History}
                label={item.history.length ? `Lịch sử điểm (${item.history.length})` : "Chưa có lịch sử"}
                disabled={item.history.length === 0}
                onClick={() => setDetail({ item, tab: "history" })}
                tone="slate"
              />
            </div>
          </td>
        </tr>
      );
    });

  /** Dòng nhóm (Bài tập / Đề kiểm tra): bấm để thu gọn / mở các đầu điểm bên trong */
  const groupRow = (
    key: GroupKey,
    label: string,
    Icon: LucideIcon,
    count: number,
    weight: string,
    eff: number,
    avg: string | null,
    classAvg: string | null,
    cls: string,
  ) => {
    const isCollapsed = collapsedGroups.has(key);
    return (
    <tr
      className={`cursor-pointer select-none border-y border-slate-200 text-[12.5px] font-bold transition hover:brightness-[0.98] ${cls}`}
      onClick={() => toggleGroup(key)}
      aria-expanded={!isCollapsed}
    >
      <td className="border-r border-slate-200 px-4 py-2.5">
        <span className="inline-flex items-center gap-1.5">
          <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${isCollapsed ? "-rotate-90" : ""}`} />
          <Icon className="h-3.5 w-3.5" />
          {label}
          <span className="font-medium opacity-70">({count})</span>
        </span>
      </td>
      <td className="border-r border-slate-200 px-3 py-2.5 text-right tabular-nums" title={Number(weight) !== eff ? `Cấu hình ${fmtPct(Number(weight))} — đang chuẩn hóa` : undefined}>
        {fmtPct(eff)}
      </td>
      <td className="border-r border-slate-200 px-3 py-2.5" />
      <td className="border-r border-slate-200 px-3 py-2.5 text-right tabular-nums">{avg ?? <span className="font-normal opacity-60">-</span>}</td>
      {showClassAvg && <td className="border-r border-slate-200 px-3 py-2.5 text-right tabular-nums font-semibold opacity-80">{classAvg ?? "-"}</td>}
      <td className="px-3 py-2.5 text-center text-[11.5px] font-medium opacity-70">{isCollapsed ? "Mở" : "Thu gọn"}</td>
    </tr>
    );
  };

  // Khóa chưa có đầu điểm nào → một thông báo gọn thay vì các thẻ "–", "0/0" và bảng rỗng
  if (data.items.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex items-center gap-2 border-b border-slate-200 pb-4">
          <Award className="h-5 w-5 text-brand" />
          <h3 className="text-[18px] font-bold text-slate-900">Báo cáo điểm cá nhân</h3>
        </div>
        <div className="mt-4 rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center">
          <p className="text-[14px] font-semibold text-slate-700">Khóa học chưa có đầu điểm nào</p>
          <p className="mt-1 text-[13px] text-slate-500">Điểm sẽ hiện ở đây khi giáo viên công bố bài tập hoặc đề kiểm tra.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
      {/* Thanh tiêu đề (đồng bộ với "Báo cáo sổ điểm" của giáo viên) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        {/* Tên khóa, giáo viên, trạng thái đã có ở banner khóa học phía trên → không lặp lại */}
        <div className="flex items-center gap-2">
          <Award className="h-5 w-5 text-brand" />
          <h3 className="text-[18px] font-bold text-slate-900">Báo cáo điểm cá nhân</h3>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFormulaOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-brand bg-white px-3 text-[13px] font-semibold text-brand transition hover:bg-blue-50"
          >
            <Calculator className="h-4 w-4" />
            Cách tính điểm
          </button>
        </div>
      </div>

      {/* Tổng quan */}
      {/* Khóa chỉ có một loại đầu điểm → bỏ thẻ của nhóm trống (không hiện "0/0 đã chấm") */}
      <div
        className={`mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 ${
          summary.assignmentItemCount > 0 && summary.quizItemCount > 0 ? "lg:grid-cols-[1.35fr_1fr_1fr_1fr]" : "lg:grid-cols-[1.35fr_1fr_1fr]"
        }`}
      >
        <div className="flex items-center gap-4 rounded-xl border border-blue-200 bg-gradient-to-br from-blue-50 to-white p-4">
          <div className="grid h-[72px] w-[72px] shrink-0 place-items-center rounded-full border-4 border-brand/15 bg-white">
            <span className={`text-[22px] font-extrabold tabular-nums ${summary.finalScore ? "text-brand" : "text-slate-300"}`}>
              {summary.finalScore ?? "–"}
            </span>
          </div>
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-slate-500">
              {config.missingAsZero ? "Điểm tổng kết chính thức (thang 10)" : "Điểm tổng kết (thang 10)"}
            </p>
            {config.missingAsZero && summary.provisional && (
              <p className="text-[12px] text-slate-500" title="Chỉ tính các bài đã có điểm">
                Tạm tính (chỉ bài đã chấm): <b className="tabular-nums">{summary.provisional.finalScore ?? "–"}</b>
              </p>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {rank ? (
                <span className={`rounded-md border px-2 py-0.5 text-[12px] font-bold ${rank.cls}`}>{rank.label}</span>
              ) : (
                <span className="text-[12.5px] text-slate-600">Chưa có điểm</span>
              )}
              {provisional && (
                <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11.5px] font-semibold text-amber-700" title="Còn đầu điểm chưa chấm, điểm có thể thay đổi">
                  Tạm tính
                </span>
              )}
            </div>
            {finalDiff !== null && (
              <p className={`mt-1 flex items-center gap-1 text-[12px] font-medium ${finalDiff >= 0 ? "text-emerald-700" : "text-rose-600"}`}>
                {finalDiff >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                {finalDiff >= 0 ? "+" : ""}
                {fmt2(finalDiff)} so với TB lớp ({classAverages.finalScore})
              </p>
            )}
          </div>
        </div>

        {summary.assignmentItemCount > 0 && (
          <SummaryTile
            icon={ClipboardList}
            iconCls="bg-pink-50 text-pink-600"
            label={`TB bài tập · ${fmtPct(weights.effA)}`}
            value={summary.assignmentAvg}
            sub={`${summary.assignmentGradedCount}/${summary.assignmentItemCount} đã chấm${classAverages.assignmentAvg ? ` · lớp ${classAverages.assignmentAvg}` : ""}`}
          />
        )}
        {summary.quizItemCount > 0 && (
          <SummaryTile
            icon={CheckSquare}
            iconCls="bg-violet-50 text-violet-600"
            label={`TB kiểm tra · ${fmtPct(weights.effQ)}`}
            value={summary.quizAvg}
            sub={`${summary.quizGradedCount}/${summary.quizItemCount} đã chấm${classAverages.quizAvg ? ` · lớp ${classAverages.quizAvg}` : ""}`}
          />
        )}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-[12.5px] font-semibold text-slate-500">Tiến độ chấm điểm</p>
          <p className="mt-1 text-[22px] font-extrabold tabular-nums text-slate-900">
            {summary.gradedCount}
            <span className="text-[14px] font-semibold text-slate-400">/{summary.itemCount} đầu điểm</span>
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${gradedPct}%` }} />
          </div>
        </div>
      </div>


      {/* Điện thoại / máy tính bảng: danh sách thẻ — điểm nằm ngay cạnh tên, không phải vuốt ngang bảng */}
      <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 lg:hidden">
        {data.items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-slate-400">Khóa học chưa có bài tập hoặc đề kiểm tra nào được công bố.</p>
        ) : (
          <>
            {(
              [
                ["ASSIGNMENT", "Bài tập", ClipboardList, assignmentItems, weights.effA, summary.assignmentAvg, "bg-pink-50/60 text-pink-800"],
                ["QUIZ", "Đề kiểm tra", CheckSquare, quizItems, weights.effQ, summary.quizAvg, "bg-violet-50/60 text-violet-800"],
              ] as const
            ).map(([key, label, Icon, items, eff, avg, cls]) =>
              items.length === 0 ? null : (
                <div key={key}>
                  <button
                    type="button"
                    onClick={() => toggleGroup(key)}
                    aria-expanded={!collapsedGroups.has(key)}
                    className={`flex w-full items-center gap-1.5 border-b border-slate-200 px-3.5 py-2.5 text-left text-[13px] font-bold ${cls}`}
                  >
                    <ChevronDown className={`h-4 w-4 transition-transform ${collapsedGroups.has(key) ? "-rotate-90" : ""}`} />
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                    <span className="font-medium opacity-70">· {fmtPct(eff)}</span>
                    <span className="ml-auto tabular-nums">{avg ?? "-"}</span>
                  </button>
                  {!collapsedGroups.has(key) && (
                    <ul className="divide-y divide-slate-100">
                      {items.map((item) => {
                        const feedback = item.grade?.feedback ? plainText(item.grade.feedback) : "";
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => setDetail({ item, tab: feedback ? "feedback" : "history" })}
                              className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition active:bg-slate-50"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block text-[13.5px] font-semibold leading-snug text-slate-800">{item.title}</span>
                                <span className="mt-0.5 block text-[11.5px] text-slate-600">
                                  {windowLabel(item, now)} · hạn {formatDateTime(item.dueAt)}
                                </span>
                                {feedback && (
                                  <span className="mt-1 flex items-center gap-1 text-[11.5px] font-medium text-brand">
                                    <MessageSquareText className="h-3.5 w-3.5" /> Có nhận xét
                                  </span>
                                )}
                              </span>
                              {item.grade ? (
                                <span className="shrink-0 text-right">
                                  <span className={`block text-[16px] font-extrabold tabular-nums ${scoreToneClass(item.grade.scoreOn10)}`}>
                                    {item.grade.score}
                                    <span className="text-[11px] font-semibold text-slate-600">/{Number(item.maxScore)}</span>
                                  </span>
                                  {Number(item.maxScore) !== 10 && (
                                    <span className="block text-[11px] tabular-nums text-slate-600">thang 10: {item.grade.scoreOn10}</span>
                                  )}
                                </span>
                              ) : (
                                <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[11.5px] font-medium text-slate-500">Chưa chấm</span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ),
            )}
            <div className="flex items-center gap-1.5 border-t-2 border-slate-200 bg-blue-50/60 px-3.5 py-3 text-[13.5px] font-bold text-brand">
              <Award className="h-4 w-4" /> Tổng kết khóa học
              <span className="ml-auto text-[15px] tabular-nums">{summary.finalScore ?? "-"}</span>
            </div>
          </>
        )}
      </div>

      {/* Bảng báo cáo điểm kiểu Moodle User report (từ màn hình laptop trở lên) */}
      <div className="mt-4 hidden overflow-x-auto rounded-xl border border-slate-200 lg:block">
        <table className="w-full min-w-[860px] border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
              <th className="min-w-[300px] border-r border-slate-200 px-4 py-3">Đầu điểm</th>
              <th className="border-r border-slate-200 px-3 py-3 text-right">Trọng số</th>
              <th className="border-r border-slate-200 px-3 py-3 text-right">Điểm</th>
              <th className="border-r border-slate-200 px-3 py-3 text-right">Thang 10</th>
              {showClassAvg && <th className="border-r border-slate-200 px-3 py-3 text-right">TB lớp</th>}
              <th className="px-3 py-3 text-center">Chi tiết</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.items.length === 0 ? (
              <tr>
                <td colSpan={colCount} className="px-4 py-10 text-center text-sm text-slate-400">
                  Khóa học chưa có bài tập hoặc đề kiểm tra nào được công bố.
                </td>
              </tr>
            ) : (
              <>
                {assignmentItems.length > 0 &&
                  groupRow("ASSIGNMENT", "Bài tập", ClipboardList, assignmentItems.length, config.assignmentWeight, weights.effA, summary.assignmentAvg, classAverages.assignmentAvg, "bg-pink-50/50 text-pink-800")}
                {!collapsedGroups.has("ASSIGNMENT") && renderRows(assignmentItems)}
                {quizItems.length > 0 &&
                  groupRow("QUIZ", "Đề kiểm tra", CheckSquare, quizItems.length, config.quizWeight, weights.effQ, summary.quizAvg, classAverages.quizAvg, "bg-violet-50/50 text-violet-800")}
                {!collapsedGroups.has("QUIZ") && renderRows(quizItems)}
              </>
            )}
          </tbody>
          {data.items.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-blue-50/60 font-bold text-brand">
                <td className="border-r border-slate-200 px-4 py-3">
                  <span className="inline-flex items-center gap-1.5">
                    <Award className="h-4 w-4" /> Tổng kết khóa học
                  </span>
                </td>
                <td className="border-r border-slate-200 px-3 py-3 text-right tabular-nums">{summary.finalScore ? "100%" : "-"}</td>
                <td className="border-r border-slate-200 px-3 py-3" />
                <td className="border-r border-slate-200 px-3 py-3 text-right text-[14px] tabular-nums">{summary.finalScore ?? "-"}</td>
                {showClassAvg && (
                  <td className="border-r border-slate-200 px-3 py-3 text-right tabular-nums font-semibold text-slate-600">{classAverages.finalScore ?? "-"}</td>
                )}
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {detail && (
        <GradeItemModal
          item={detail.item}
          initialTab={detail.tab}
          href={hrefOf(detail.item)}
          weight={weights.map.get(detail.item.id) ?? null}
          now={now}
          onClose={() => setDetail(null)}
        />
      )}

      {formulaOpen && (
        <FormulaModal data={data} effA={weights.effA} effQ={weights.effQ} onClose={() => setFormulaOpen(false)} />
      )}
    </div>
  );
}

// =============================================================================
// Thành phần phụ
// =============================================================================

function SummaryTile({ icon: Icon, iconCls, label, value, sub }: { icon: LucideIcon; iconCls: string; label: string; value: string | null; sub: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center gap-2">
        <span className={`grid h-7 w-7 place-items-center rounded-lg ${iconCls}`}>
          <Icon className="h-4 w-4" />
        </span>
        <p className="text-[12.5px] font-semibold text-slate-500">{label}</p>
      </div>
      <p className={`mt-1.5 text-[22px] font-extrabold tabular-nums ${value ? scoreToneClass(value) : "text-slate-300"}`}>{value ?? "–"}</p>
      <p className="text-[11.5px] text-slate-600">{sub}</p>
    </div>
  );
}

function IconAction({
  icon: Icon,
  label,
  disabled,
  onClick,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  disabled: boolean;
  onClick: () => void;
  tone: "blue" | "slate";
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`grid h-8 w-8 place-items-center rounded-lg transition disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-transparent ${
        tone === "blue" ? "text-brand hover:bg-blue-50" : "text-slate-600 hover:bg-slate-100"
      }`}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

/** Khung popup dùng chung: portal, nền mờ, Esc để đóng, khóa cuộn trang (cùng phong cách hộp xác nhận của hệ thống) */
export function GradeModal({
  icon: Icon,
  iconCls,
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = "max-w-xl",
}: {
  icon: LucideIcon;
  iconCls: string;
  title: string;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: string;
}) {
  // Bàn phím: focus vào popup khi mở, Tab chạy vòng trong popup, đóng thì trả focus về chỗ cũ
  const dialogRef = useDialogFocus();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Đóng"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 animate-[confirmFade_150ms_ease-out] cursor-default bg-slate-900/50 backdrop-blur-[3px]"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        className={`relative flex max-h-[88vh] w-full ${width} animate-[confirmPop_180ms_cubic-bezier(0.16,1,0.3,1)] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl shadow-slate-900/25`}
      >
        <div className="flex items-start gap-3 border-b border-slate-100 px-6 py-4">
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${iconCls}`}>
            <Icon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h4 className="text-[16px] font-bold leading-snug text-slate-900">{title}</h4>
            {subtitle && <div className="mt-0.5 text-[12.5px] text-slate-500">{subtitle}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-3">
          {footer}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Chi tiết một đầu điểm: điểm, so sánh lớp, người chấm + tab Nhận xét / Lịch sử điểm */
export function GradeItemModal({
  item,
  initialTab,
  href,
  weight,
  now,
  onClose,
}: {
  item: MyCourseGradeItemDto;
  initialTab: DetailTab;
  /** Bỏ trống khi đang đứng ở chính trang hoạt động (không cần link quay lại) */
  href?: string;
  weight: { weight: number } | null;
  now: number;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<DetailTab>(initialTab);
  const g = item.grade;
  const isQuiz = item.category === "QUIZ";
  const diff = g && item.classAverageOn10 ? Number(g.scoreOn10) - Number(item.classAverageOn10) : null;

  return (
    <GradeModal
      icon={isQuiz ? CheckSquare : ClipboardList}
      iconCls={isQuiz ? "bg-violet-50 text-violet-600" : "bg-pink-50 text-pink-600"}
      title={item.title}
      subtitle={
        <>
          {isQuiz ? "Đề kiểm tra" : "Bài tập"} · {windowLabel(item, now)} · hạn {formatDateTime(item.dueAt)}
        </>
      }
      onClose={onClose}
      footer={
        href && (
          <Link
            href={href}
            className="mr-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-semibold text-brand transition hover:bg-blue-50"
          >
            <ExternalLink className="h-4 w-4" />
            {isQuiz ? "Mở đề kiểm tra" : "Mở bài tập"}
          </Link>
        )
      }
    >
      {/* Thẻ điểm */}
      <div className={`grid gap-2 sm:gap-3 ${item.classAverageOn10 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
        <InfoCell label="Điểm">
          {g ? (
            <>
              <span className={`text-[20px] font-extrabold ${scoreToneClass(g.scoreOn10)}`}>{g.score}</span>
              <span className="text-[12px] text-slate-600"> / {Number(item.maxScore)}</span>
            </>
          ) : (
            <span className="text-[14px] font-semibold text-slate-400">Chưa chấm</span>
          )}
        </InfoCell>
        <InfoCell label="Thang 10">
          <span className={`text-[20px] font-extrabold ${g ? scoreToneClass(g.scoreOn10) : "text-slate-300"}`}>{g?.scoreOn10 ?? "–"}</span>
        </InfoCell>
        {/* Chưa đủ học viên có điểm → không hiện ô TB lớp thay vì để trống "–" */}
        {item.classAverageOn10 && (
          <InfoCell label="TB lớp (thang 10)">
            <span className="text-[20px] font-extrabold text-slate-700">{item.classAverageOn10}</span>
            {diff !== null && (
              <span className={`ml-1 text-[11.5px] font-semibold ${diff >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                {diff >= 0 ? "+" : ""}
                {fmt2(diff)}
              </span>
            )}
          </InfoCell>
        )}
        <InfoCell label="Trọng số">
          <span className="text-[20px] font-extrabold text-brand">{weight ? fmtPct(weight.weight) : "–"}</span>
        </InfoCell>
      </div>

      {g && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-[12.5px] text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            {g.gradingMethod === "AUTO" ? <Sparkles className="h-3.5 w-3.5 text-violet-500" /> : <UserRound className="h-3.5 w-3.5 text-brand" />}
            {g.gradingMethod === "AUTO" ? "Chấm tự động" : `Chấm bởi ${g.gradedBy ?? "giáo viên"}`}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-slate-400" /> {formatDateTime(g.gradedAt)}
          </span>
          {g.overridden && (
            <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11.5px] font-semibold text-amber-700">
              Giáo viên đã điều chỉnh điểm tự động
            </span>
          )}
        </div>
      )}

      {/* Tab */}
      <div className="mt-4 flex gap-1 border-b border-slate-200">
        {(
          [
            ["feedback", "Nhận xét", MessageSquareText],
            ["history", `Lịch sử điểm (${item.history.length})`, History],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-[13px] font-semibold transition ${
              tab === key ? "border-brand text-brand" : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      <div className="pt-4">
        {tab === "feedback" ? (
          g?.feedback ? (
            <div className="rounded-xl border border-slate-200 border-l-4 border-l-brand bg-white p-4">
              <RichContent html={g.feedback} className="!text-[13.5px] leading-relaxed text-slate-700" />
              <p className="mt-3 flex items-center gap-1.5 border-t border-slate-100 pt-2 text-[12px] text-slate-600">
                <UserRound className="h-3.5 w-3.5" />
                {g.gradedBy ?? (g.gradingMethod === "AUTO" ? "Hệ thống" : "Giáo viên")} · {formatDateTime(g.gradedAt)}
              </p>
            </div>
          ) : (
            <EmptyNote icon={MessageSquareText} text={g ? "Giáo viên chưa để lại nhận xét cho đầu điểm này." : "Đầu điểm chưa được chấm."} />
          )
        ) : (
          <HistoryTimeline entries={item.history} />
        )}
      </div>
    </GradeModal>
  );
}

function InfoCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 px-3 py-2.5">
      <p className="text-[11.5px] font-semibold text-slate-500">{label}</p>
      <p className="mt-0.5 tabular-nums">{children}</p>
    </div>
  );
}

function EmptyNote({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
      <span className="grid h-10 w-10 place-items-center rounded-full bg-slate-100 text-slate-400">
        <Icon className="h-5 w-5" />
      </span>
      <p className="mt-2 text-[13px] text-slate-500">{text}</p>
    </div>
  );
}

/** Dòng thời gian thay đổi điểm: mới nhất ở trên, có chênh lệch và người thực hiện */
export function HistoryTimeline({ entries }: { entries: GradeHistoryEntryDto[] }) {
  if (entries.length === 0) return <EmptyNote icon={History} text="Chưa có thay đổi điểm nào." />;
  return (
    <ol className="relative ml-2 space-y-3 border-l-2 border-slate-100 pl-5">
      {entries.map((h, idx) => {
        const removed = h.newScore === null;
        const first = h.oldScore === null;
        const delta = first || removed ? null : Number(h.newScore) - Number(h.oldScore);
        const feedbackChanged = (h.oldFeedback ?? "") !== (h.newFeedback ?? "");
        const isSystem = h.actorType === "SYSTEM";
        return (
          <li key={h.id} className="relative">
            <span
              className={`absolute -left-[27px] top-3 h-3 w-3 rounded-full border-2 border-white ring-2 ${
                idx === 0 ? "bg-brand ring-blue-100" : "bg-slate-300 ring-slate-100"
              }`}
            />
            <div className="rounded-xl border border-slate-200 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[13.5px] font-bold tabular-nums text-slate-800">
                  {removed ? (
                    <>
                      <span className="text-slate-400 line-through decoration-slate-300">{h.oldScore}</span>
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600">Đã xóa điểm</span>
                    </>
                  ) : first ? (
                    <>Chấm lần đầu: {h.newScore}</>
                  ) : (
                    <>
                      <span className="text-slate-400 line-through decoration-slate-300">{h.oldScore}</span>
                      <span className="text-slate-300">→</span>
                      {h.newScore}
                    </>
                  )}
                  {delta !== null && delta !== 0 && (
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                        delta > 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {delta > 0 ? "+" : ""}
                      {fmt2(delta)}
                    </span>
                  )}
                  {/* Dòng mới nhất là điểm hiện tại — trừ khi đó là lần xóa điểm */}
                  {idx === 0 && !removed && (
                    <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-brand">Hiện tại</span>
                  )}
                </span>
                <span className="text-[12px] tabular-nums text-slate-600">{formatDateTime(h.changedAt)}</span>
              </div>
              {h.actorName && (
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-slate-500">
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold ${
                    isSystem ? "bg-violet-50 text-violet-700" : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {isSystem ? <Sparkles className="h-3 w-3" /> : <UserRound className="h-3 w-3" />}
                  {h.actorName}
                </span>
                {h.reason && <span>{h.reason}</span>}
                {feedbackChanged && !first && <span className="text-brand">· cập nhật nhận xét</span>}
              </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Giải thích cách tính điểm tổng kết bằng chính số liệu của học viên */
function FormulaModal({ data, effA, effQ, onClose }: { data: MyCourseGradesResponse; effA: number; effQ: number; onClose: () => void }) {
  const { summary, config } = data;
  const a = summary.assignmentAvg;
  const q = summary.quizAvg;
  const parts: string[] = [];
  if (a !== null && effA > 0) parts.push(`${a} × ${fmtPct(effA)}`);
  if (q !== null && effQ > 0) parts.push(`${q} × ${fmtPct(effQ)}`);

  return (
    <GradeModal icon={Calculator} iconCls="bg-blue-50 text-brand" title="Cách tính điểm tổng kết" subtitle={data.course.name} onClose={onClose} width="max-w-lg">
      <ol className="space-y-3 text-[13.5px] text-slate-700">
        <Step n={1} title="Quy đổi từng đầu điểm về thang 10">
          Điểm thang 10 = Điểm đạt ÷ Thang điểm × 10. Ví dụ 88/100 → 8.80.
        </Step>
        <Step n={2} title="Tính điểm từng nhóm">
          {config.aggregation === "TOTAL_POINTS" ? (
            <>
              Điểm nhóm = <strong>tổng điểm đạt ÷ tổng điểm tối đa × 10</strong> (bài nhiều điểm có ảnh hưởng lớn hơn).
            </>
          ) : (
            <>
              Trung bình cộng điểm thang 10 của các đầu điểm trong nhóm (mỗi bài có ảnh hưởng như nhau).
            </>
          )}{" "}
          {config.missingAsZero
            ? "Hoạt động đã quá hạn hoặc đã đóng mà chưa có điểm được tính 0 (điểm chính thức); điểm tạm tính chỉ gồm bài đã chấm."
            : "Đầu điểm chưa chấm chưa được tính."}
        </Step>
        <Step n={3} title="Nhân trọng số do giáo viên cấu hình">
          Bài tập <strong>{fmtPct(Number(config.assignmentWeight))}</strong> · Đề kiểm tra <strong>{fmtPct(Number(config.quizWeight))}</strong>. Nếu một nhóm chưa có điểm, nhóm còn lại tạm tính
          100%.
        </Step>
      </ol>

      <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/60 p-4">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">Điểm của bạn</p>
        {summary.finalScore ? (
          <p className="mt-1 text-[15px] font-semibold tabular-nums text-slate-800">
            {parts.join(" + ")} = <span className="text-[20px] font-extrabold text-brand">{summary.finalScore}</span>
          </p>
        ) : (
          <p className="mt-1 text-[13.5px] text-slate-500">Chưa có đầu điểm nào được chấm.</p>
        )}
        {summary.gradedCount < summary.itemCount && summary.finalScore && (
          <p className="mt-1 text-[12px] text-amber-700">
            Còn {summary.itemCount - summary.gradedCount} đầu điểm chưa chấm — điểm tổng kết hiện là tạm tính.
          </p>
        )}
      </div>
    </GradeModal>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand text-[12px] font-bold text-white">{n}</span>
      <div>
        <p className="font-semibold text-slate-900">{title}</p>
        <p className="mt-0.5 text-[13px] text-slate-600">{children}</p>
      </div>
    </li>
  );
}
