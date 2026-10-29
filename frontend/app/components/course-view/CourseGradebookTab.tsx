"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  ArrowUpDown,
  Award,
  CheckCircle2,
  CheckSquare,
  ClipboardList,
  Download,
  Info,
  Loader2,
  Search,
  Settings,
  X,
} from "lucide-react";
import {
  fetchCourseGradebook,
  updateCourseGradeConfig,
} from "@/lib/api/gradebook-api";
import type {
  GradebookItemDto,
  GradebookMatrixResponse,
  GradebookStudentRowDto,
} from "@/lib/types/gradebook";

interface CourseGradebookTabProps {
  courseId: string;
  coursePath: string;
  isArchived: boolean;
  onToast: (msg: string) => void;
}

type CategoryFilter = "ALL" | "ASSIGNMENT" | "QUIZ";

function scoreToneClass(scoreOn10Str: string | null | undefined): string {
  if (!scoreOn10Str) return "text-slate-400";
  const val = Number(scoreOn10Str);
  if (Number.isNaN(val)) return "text-slate-700";
  if (val >= 8) return "text-emerald-700";
  if (val >= 5) return "text-slate-800";
  return "text-rose-600";
}

function finalBadgeClass(scoreOn10Str: string | null | undefined): string {
  if (!scoreOn10Str) return "text-slate-400";
  const val = Number(scoreOn10Str);
  if (Number.isNaN(val)) return "bg-slate-100 text-slate-700";
  if (val >= 8) return "bg-emerald-50 text-emerald-700 border border-emerald-200";
  if (val >= 5) return "bg-blue-50 text-[#0f6cbf] border border-blue-200";
  return "bg-rose-50 text-rose-700 border border-rose-200";
}

export default function CourseGradebookTab({
  courseId,
  coursePath,
  isArchived,
  onToast,
}: CourseGradebookTabProps) {
  const [data, setData] = useState<GradebookMatrixResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Thanh công cụ kiểu Moodle 5.3 Grader Report
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("ALL");
  const [sortAsc, setSortAsc] = useState(true);

  // Modal cấu hình trọng số GradeConfig
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [assignmentWeightInput, setAssignmentWeightInput] = useState("50");
  const [quizWeightInput, setQuizWeightInput] = useState("50");
  const [configError, setConfigError] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);

  const loadGradebook = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetchCourseGradebook(courseId);
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không tải được sổ điểm khóa học",
      );
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    void loadGradebook();
  }, [loadGradebook]);

  const openConfigModal = () => {
    if (!data) return;
    setAssignmentWeightInput(data.config.assignmentWeight);
    setQuizWeightInput(data.config.quizWeight);
    setConfigError("");
    setConfigModalOpen(true);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const wA = Number(assignmentWeightInput);
    const wQ = Number(quizWeightInput);
    if (!Number.isFinite(wA) || !Number.isFinite(wQ) || wA < 0 || wQ < 0) {
      setConfigError("Trọng số phải là số không âm hợp lệ.");
      return;
    }
    const sum = Math.round((wA + wQ) * 100) / 100;
    if (sum !== 100) {
      setConfigError(
        `Tổng trọng số hiện tại là ${sum.toFixed(2)}% — bắt buộc phải bằng đúng 100%.`,
      );
      return;
    }

    setSavingConfig(true);
    setConfigError("");
    try {
      await updateCourseGradeConfig(courseId, {
        assignmentWeight: wA,
        quizWeight: wQ,
      });
      setConfigModalOpen(false);
      onToast("Đã cập nhật cấu hình trọng số và tính lại điểm tổng kết");
      await loadGradebook();
    } catch (err) {
      setConfigError(
        err instanceof Error
          ? err.message
          : "Không thể lưu cấu hình trọng số điểm",
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const assignmentItems = useMemo(
    () => (data?.items ?? []).filter((i) => i.category === "ASSIGNMENT"),
    [data],
  );
  const quizItems = useMemo(
    () => (data?.items ?? []).filter((i) => i.category === "QUIZ"),
    [data],
  );

  const showAssignments =
    categoryFilter === "ALL" || categoryFilter === "ASSIGNMENT";
  const showQuizzes = categoryFilter === "ALL" || categoryFilter === "QUIZ";

  const filteredRows = useMemo(() => {
    const rows = [...(data?.rows ?? [])];
    const q = searchQuery.trim().toLowerCase();
    const matched = q
      ? rows.filter(
          (r) =>
            r.student.fullName.toLowerCase().includes(q) ||
            r.student.email.toLowerCase().includes(q),
        )
      : rows;

    matched.sort((a, b) => {
      const cmp = a.student.fullName.localeCompare(b.student.fullName, "vi");
      return sortAsc ? cmp : -cmp;
    });
    return matched;
  }, [data, searchQuery, sortAsc]);

  const handleExportCsv = () => {
    if (!data) return;
    const itemHeaders = data.items.map(
      (i) => `"${i.title.replace(/"/g, '""')} (/${i.maxScore})"`,
    );
    const header = [
      "Họ và tên",
      "Email",
      ...itemHeaders,
      `TB Bài tập (${data.config.assignmentWeight}%)`,
      `TB Kiểm tra (${data.config.quizWeight}%)`,
      "Điểm tổng kết (Thang 10)",
    ].join(",");

    const lines = filteredRows.map((row) => {
      const itemValues = data.items.map((i) => row.grades[i.id]?.score ?? "-");
      return [
        `"${row.student.fullName.replace(/"/g, '""')}"`,
        `"${row.student.email.replace(/"/g, '""')}"`,
        ...itemValues,
        row.assignmentAvg ?? "-",
        row.quizAvg ?? "-",
        row.finalScore ?? "-",
      ].join(",");
    });

    const blob = new Blob(["\uFEFF" + [header, ...lines].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `so-diem-${data.course.courseCode}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`Đã xuất ${filteredRows.length} dòng điểm ra CSV`);
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200/90 bg-white p-12 text-center shadow-xs">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-[#0f6cbf]" />
        <p className="text-sm font-medium text-slate-600">
          Đang tải dữ liệu sổ điểm khóa học...
        </p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-slate-200/90 bg-white p-8 text-center shadow-xs">
        <p className="font-semibold text-rose-600">
          {error || "Không thể hiển thị sổ điểm"}
        </p>
        <button
          type="button"
          onClick={() => void loadGradebook()}
          className="mt-3 rounded-lg bg-[#0f6cbf] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c599e]"
        >
          Thử lại
        </button>
      </div>
    );
  }

  const renderItemLink = (item: GradebookItemDto) => {
    const href =
      item.category === "ASSIGNMENT"
        ? `${coursePath}/assignments/${item.sourceId}`
        : `${coursePath}/quizzes/${item.sourceId}`;
    return (
      <Link
        href={href}
        className="line-clamp-1 font-semibold text-[#0f6cbf] hover:underline"
        title={item.title}
      >
        {item.title}
      </Link>
    );
  };

  const liveSum =
    Math.round(
      ((Number(assignmentWeightInput) || 0) + (Number(quizWeightInput) || 0)) *
        100,
    ) / 100;

  return (
    <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
      {/* Thanh công cụ cảm hứng từ Moodle 5.3 Grader Report */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-[#0f6cbf]" />
            <h3 className="text-[18px] font-bold text-slate-900">
              Báo cáo sổ điểm
            </h3>
          </div>

          <div className="relative min-w-[230px] sm:min-w-[260px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm học viên theo tên hoặc email..."
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-[13px] text-slate-800 outline-none transition focus:border-[#0f6cbf] focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as CategoryFilter)
            }
            aria-label="Lọc nhóm đầu điểm"
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-medium text-slate-700 outline-none focus:border-[#0f6cbf]"
          >
            <option value="ALL">Tất cả đầu điểm</option>
            <option value="ASSIGNMENT">
              Chỉ Bài tập ({assignmentItems.length})
            </option>
            <option value="QUIZ">Chỉ Đề kiểm tra ({quizItems.length})</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[12.5px] text-slate-700">
            <span>
              Trọng số:{" "}
              <strong className="text-pink-700">
                Bài tập {data.config.assignmentWeight}%
              </strong>{" "}
              ·{" "}
              <strong className="text-violet-700">
                Kiểm tra {data.config.quizWeight}%
              </strong>
            </span>
          </div>

          <button
            type="button"
            onClick={openConfigModal}
            disabled={isArchived}
            title={
              isArchived
                ? "Khóa học đã lưu trữ, không thể đổi trọng số"
                : "Cấu hình trọng số điểm"
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0f6cbf] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#0f6cbf] transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Settings className="h-4 w-4" />
            <span>Cấu hình trọng số</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6cbf] px-3.5 py-1.5 text-[13px] font-semibold text-white transition hover:bg-[#0c599e]"
          >
            <Download className="h-4 w-4" />
            <span>Xuất CSV</span>
          </button>
        </div>
      </div>

      {/* Chú thích quy tắc tính điểm chuẩn hóa */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3.5 py-2 text-[12px] text-slate-600">
        <span className="flex items-center gap-1.5">
          <Info className="h-3.5 w-3.5 shrink-0 text-[#0f6cbf]" />
          <span>
            Điểm trung bình nhóm và Điểm tổng kết được quy đổi về{" "}
            <strong>thang 10</strong> (làm tròn 2 chữ số thập phân), chỉ tính
            các đầu điểm đã chấm. Khi một nhóm chưa có điểm, trọng số nhóm còn
            lại tự động chuẩn hóa về 100%.
          </span>
        </span>
        <span className="font-medium text-slate-500">
          Sĩ số: <strong className="text-slate-800">{data.summary.studentCount}</strong> học viên
        </span>
      </div>

      {/* Bảng Ma trận Sổ điểm kiểu Moodle 5.3 Grader Report */}
      <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[860px] border-collapse text-left text-[13px]">
          <thead>
            {/* Tầng 1: Nhóm danh mục (Category Header như Moodle) */}
            <tr className="border-b border-slate-200 bg-slate-100/80 text-[12px] font-bold text-slate-700">
              <th
                colSpan={2}
                className="border-r border-slate-200 px-4 py-2.5 text-slate-600"
              >
                Học viên ({filteredRows.length})
              </th>
              {showAssignments && (
                <th
                  colSpan={assignmentItems.length + 1}
                  className="border-r border-slate-200 bg-pink-50/50 px-3 py-2.5 text-pink-800"
                >
                  <div className="flex items-center gap-1.5">
                    <ClipboardList className="h-3.5 w-3.5 text-pink-600" />
                    <span>
                      Bài tập (Assignment — {data.config.assignmentWeight}%)
                    </span>
                  </div>
                </th>
              )}
              {showQuizzes && (
                <th
                  colSpan={quizItems.length + 1}
                  className="border-r border-slate-200 bg-violet-50/50 px-3 py-2.5 text-violet-800"
                >
                  <div className="flex items-center gap-1.5">
                    <CheckSquare className="h-3.5 w-3.5 text-violet-600" />
                    <span>
                      Đề kiểm tra (Quiz — {data.config.quizWeight}%)
                    </span>
                  </div>
                </th>
              )}
              <th className="bg-blue-50/60 px-4 py-2.5 text-right text-[#0f6cbf]">
                {data.course.name}
              </th>
            </tr>

            {/* Tầng 2: Từng cột đầu điểm & cột tổng hợp */}
            <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
              <th className="sticky left-0 z-10 min-w-[210px] border-r border-slate-200 bg-slate-50 px-4 py-3">
                <button
                  type="button"
                  onClick={() => setSortAsc((prev) => !prev)}
                  className="inline-flex items-center gap-1 font-bold text-slate-700 hover:text-[#0f6cbf]"
                >
                  <span>Họ và tên</span>
                  <ArrowUpDown className="h-3.5 w-3.5 text-[#0f6cbf]" />
                </button>
              </th>
              <th className="min-w-[180px] border-r border-slate-200 px-4 py-3">
                Địa chỉ Email
              </th>

              {showAssignments && (
                <>
                  {assignmentItems.map((item) => (
                    <th
                      key={item.id}
                      className="min-w-[140px] border-r border-slate-200 px-3 py-2.5 text-right"
                    >
                      {renderItemLink(item)}
                      <span className="mt-0.5 block text-[11px] font-normal text-slate-400">
                        Thang {item.maxScore}
                      </span>
                    </th>
                  ))}
                  <th className="min-w-[130px] border-r border-slate-200 bg-pink-50/30 px-3 py-2.5 text-right font-bold text-pink-800">
                    <span className="block">∑ TB Bài tập</span>
                    <span className="mt-0.5 block text-[11px] font-normal text-pink-600/80">
                      Thang 10 ({data.config.assignmentWeight}%)
                    </span>
                  </th>
                </>
              )}

              {showQuizzes && (
                <>
                  {quizItems.map((item) => (
                    <th
                      key={item.id}
                      className="min-w-[140px] border-r border-slate-200 px-3 py-2.5 text-right"
                    >
                      {renderItemLink(item)}
                      <span className="mt-0.5 block text-[11px] font-normal text-slate-400">
                        Thang {item.maxScore}
                      </span>
                    </th>
                  ))}
                  <th className="min-w-[130px] border-r border-slate-200 bg-violet-50/30 px-3 py-2.5 text-right font-bold text-violet-800">
                    <span className="block">∑ TB Kiểm tra</span>
                    <span className="mt-0.5 block text-[11px] font-normal text-violet-600/80">
                      Thang 10 ({data.config.quizWeight}%)
                    </span>
                  </th>
                </>
              )}

              <th className="sticky right-0 z-10 min-w-[155px] bg-blue-50/40 px-4 py-2.5 text-right font-bold text-[#0f6cbf]">
                <span className="block">∑ Điểm tổng kết</span>
                <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
                  Course total (Thang 10)
                </span>
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200/80">
            {filteredRows.length === 0 ? (
              <tr>
                <td
                  colSpan={
                    3 +
                    (showAssignments ? assignmentItems.length + 1 : 0) +
                    (showQuizzes ? quizItems.length + 1 : 0)
                  }
                  className="px-4 py-10 text-center text-sm text-slate-400"
                >
                  {searchQuery.trim()
                    ? "Không tìm thấy học viên nào khớp với từ khóa."
                    : "Chưa có học viên nào đang tham gia khóa học."}
                </td>
              </tr>
            ) : (
              filteredRows.map((row: GradebookStudentRowDto) => (
                <tr
                  key={row.student.id}
                  className="transition hover:bg-slate-50/90"
                >
                  {/* Họ và tên (sticky trái giống Moodle) */}
                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-slate-200 text-xs font-bold text-slate-700">
                        {row.student.avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={row.student.avatarUrl}
                            alt={row.student.fullName}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          row.student.fullName.slice(0, 2).toUpperCase()
                        )}
                      </div>
                      <span className="font-semibold text-[#0f6cbf]">
                        {row.student.fullName}
                      </span>
                    </div>
                  </td>

                  {/* Email */}
                  <td className="border-r border-slate-200 px-4 py-3 text-slate-600">
                    {row.student.email}
                  </td>

                  {/* Các cột Assignment */}
                  {showAssignments && (
                    <>
                      {assignmentItems.map((item) => {
                        const cell = row.grades[item.id];
                        return (
                          <td
                            key={item.id}
                            className="border-r border-slate-100 px-3 py-3 text-right tabular-nums"
                          >
                            {cell ? (
                              <div>
                                <span
                                  className={`font-semibold ${scoreToneClass(cell.scoreOn10)}`}
                                >
                                  {cell.score}
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  {" "}
                                  / {item.maxScore}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="border-r border-slate-200 bg-pink-50/20 px-3 py-3 text-right font-bold tabular-nums">
                        {row.assignmentAvg ? (
                          <span className={scoreToneClass(row.assignmentAvg)}>
                            {row.assignmentAvg}
                          </span>
                        ) : (
                          <span className="font-normal text-slate-400">-</span>
                        )}
                      </td>
                    </>
                  )}

                  {/* Các cột Quiz */}
                  {showQuizzes && (
                    <>
                      {quizItems.map((item) => {
                        const cell = row.grades[item.id];
                        return (
                          <td
                            key={item.id}
                            className="border-r border-slate-100 px-3 py-3 text-right tabular-nums"
                          >
                            {cell ? (
                              <div>
                                <span
                                  className={`font-semibold ${scoreToneClass(cell.scoreOn10)}`}
                                >
                                  {cell.score}
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  {" "}
                                  / {item.maxScore}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="border-r border-slate-200 bg-violet-50/20 px-3 py-3 text-right font-bold tabular-nums">
                        {row.quizAvg ? (
                          <span className={scoreToneClass(row.quizAvg)}>
                            {row.quizAvg}
                          </span>
                        ) : (
                          <span className="font-normal text-slate-400">-</span>
                        )}
                      </td>
                    </>
                  )}

                  {/* Điểm tổng kết khóa học (sticky phải) */}
                  <td className="sticky right-0 z-10 bg-white px-4 py-3 text-right tabular-nums">
                    {row.finalScore ? (
                      <div className="inline-flex flex-col items-end">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[13px] font-bold ${finalBadgeClass(row.finalScore)}`}
                        >
                          {row.finalScore}
                        </span>
                        {row.weightNormalized && (
                          <span
                            title="Một nhóm đầu điểm chưa có điểm nên nhóm còn lại được chuẩn hóa trọng số về 100%"
                            className="mt-0.5 text-[10.5px] font-medium text-amber-700"
                          >
                            Chuẩn hóa 100%
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>

          {/* Hàng Trung bình chung (Overall average chuẩn Moodle 5.3) */}
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-800">
              <td
                colSpan={2}
                className="border-r border-slate-200 px-4 py-3 text-right text-[13px]"
              >
                Trung bình chung (Overall average)
              </td>

              {showAssignments && (
                <>
                  {assignmentItems.map((item) => (
                    <td
                      key={item.id}
                      className="border-r border-slate-200 px-3 py-3 text-right tabular-nums"
                    >
                      {data.averages.items[item.id] ?? "-"}
                    </td>
                  ))}
                  <td className="border-r border-slate-200 bg-pink-50/40 px-3 py-3 text-right tabular-nums text-pink-800">
                    {data.averages.assignmentAvg ?? "-"}
                  </td>
                </>
              )}

              {showQuizzes && (
                <>
                  {quizItems.map((item) => (
                    <td
                      key={item.id}
                      className="border-r border-slate-200 px-3 py-3 text-right tabular-nums"
                    >
                      {data.averages.items[item.id] ?? "-"}
                    </td>
                  ))}
                  <td className="border-r border-slate-200 bg-violet-50/40 px-3 py-3 text-right tabular-nums text-violet-800">
                    {data.averages.quizAvg ?? "-"}
                  </td>
                </>
              )}

              <td className="bg-blue-50/50 px-4 py-3 text-right tabular-nums text-[#0f6cbf]">
                {data.averages.finalScore ?? "-"}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Modal Cấu hình Trọng số Điểm */}
      {configModalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h4 className="text-[16px] font-bold text-slate-900">
                  Cấu hình trọng số điểm khóa học
                </h4>
                <button
                  type="button"
                  onClick={() => setConfigModalOpen(false)}
                  aria-label="Đóng"
                  className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSaveConfig} className="mt-4 space-y-4">
                <p className="text-[12.5px] text-slate-500">
                  Thiết lập tỷ lệ phần trăm giữa nhóm{" "}
                  <strong>Bài tập (Assignment)</strong> và{" "}
                  <strong>Đề kiểm tra (Quiz)</strong>. Tổng hai trọng số bắt buộc
                  bằng <strong>100%</strong>.
                </p>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-500">
                    Chọn nhanh:
                  </span>
                  {[
                    [50, 50],
                    [40, 60],
                    [30, 70],
                  ].map(([a, q]) => (
                    <button
                      key={`${a}-${q}`}
                      type="button"
                      onClick={() => {
                        setAssignmentWeightInput(String(a));
                        setQuizWeightInput(String(q));
                        setConfigError("");
                      }}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-[#0f6cbf] hover:bg-blue-50 hover:text-[#0f6cbf]"
                    >
                      {a}% / {q}%
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[13px] font-semibold text-slate-700">
                      Bài tập (%)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      value={assignmentWeightInput}
                      onChange={(e) => {
                        setAssignmentWeightInput(e.target.value);
                        setConfigError("");
                      }}
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-800 outline-none focus:border-[#0f6cbf] focus:ring-2 focus:ring-blue-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[13px] font-semibold text-slate-700">
                      Đề kiểm tra (%)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      value={quizWeightInput}
                      onChange={(e) => {
                        setQuizWeightInput(e.target.value);
                        setConfigError("");
                      }}
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-800 outline-none focus:border-[#0f6cbf] focus:ring-2 focus:ring-blue-100"
                    />
                  </div>
                </div>

                {/* Thanh tỷ lệ trực quan */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-slate-600">Tổng trọng số</span>
                    <span
                      className={
                        liveSum === 100 ? "text-emerald-600" : "text-rose-600"
                      }
                    >
                      {liveSum.toFixed(2)}%
                    </span>
                  </div>
                  <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="bg-pink-500 transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(0, Number(assignmentWeightInput) || 0))}%`,
                      }}
                    />
                    <div
                      className="bg-violet-500 transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(0, Number(quizWeightInput) || 0))}%`,
                      }}
                    />
                  </div>
                  {liveSum === 100 && (
                    <p className="mt-1.5 flex items-center gap-1 text-[11.5px] font-medium text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Hợp lệ (tổng bằng
                      100%)
                    </p>
                  )}
                </div>

                {configError && (
                  <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-600">
                    {configError}
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setConfigModalOpen(false)}
                    className="rounded-lg px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={savingConfig}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6cbf] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c599e] disabled:opacity-60"
                  >
                    {savingConfig && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    <span>Lưu cấu hình</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
