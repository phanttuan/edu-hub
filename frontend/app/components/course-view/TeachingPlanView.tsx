"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import {
  applyTeachingPlan,
  fetchTeachingPlan,
  suggestTeachingPlan,
} from "@/lib/api/teaching-plan-api";
import type {
  TeachingPlanApply,
  TeachingPlanInput,
  TeachingPlanItem,
  TeachingPlanProvenance,
  TeachingPlanResponse,
  TeachingPlanWeek,
} from "@/lib/types/teaching-plan";
import {
  localPlanTime,
  newPlanItem,
  orderPlanWeeks,
  shiftPlanItem,
  planDate,
  planPreviewError,
} from "@/lib/teaching-plan-utils";
import CourseShell, { useCourseContent } from "./CourseShell";

const control =
  "w-full rounded-lg border border-slate-300 bg-white p-2 text-sm disabled:bg-slate-100";
const button =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed";
const kinds = { LESSON: "Bài học", ASSIGNMENT: "Bài tập", QUIZ: "Kiểm tra" };
const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Không thể thực hiện. Vui lòng thử lại.";

export function TeachingPlanLink({ courseId }: { courseId: string }) {
  const [context, setContext] = useState<TeachingPlanResponse | null>(null);
  useEffect(() => {
    let active = true;
    fetchTeachingPlan(courseId)
      .then((data) => {
        if (active) setContext(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [courseId]);
  if (context && !context.plan && context.course.status !== "ACTIVE")
    return null;
  return (
    <Link
      className={`${button} mt-3 inline-block text-blue-700`}
      href={`/teacher/content/courses/${courseId}/teaching-plan`}
    >
      {context?.plan ? "Xem lộ trình gốc" : "Lập lộ trình giảng dạy"}
    </Link>
  );
}

export default function TeachingPlanView({ courseId }: { courseId: string }) {
  const { course, reload } = useCourseContent(courseId);
  const router = useRouter();
  const confirm = useConfirm();
  const [context, setContext] = useState<TeachingPlanResponse | null>(null);
  const [input, setInput] = useState<TeachingPlanInput>({
    subjectName: "",
    description: "",
    audience: "",
    syllabus: "",
    startDate: "",
    weekCount: 4,
    sessionsPerWeek: 2,
  });
  const [weeks, setWeeks] = useState<TeachingPlanWeek[]>([]);
  const [provenance, setProvenance] = useState<TeachingPlanProvenance>();
  const [calendar, setCalendar] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<TeachingPlanApply | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const inFlight = useRef(false);
  const drag = useRef<{ week: number; item?: number } | null>(null);
  const back = `/teacher/content/courses/${courseId}`;

  useEffect(() => {
    let active = true;
    fetchTeachingPlan(courseId)
      .then((data) => {
        if (!active) return;
        setContext(data);
        setInput((previous) => ({
          ...previous,
          subjectName: data.course.name,
          startDate:
            data.course.startDate ??
            new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10),
          weekCount: data.course.weekCount ?? 4,
        }));
      })
      .catch((err) => {
        if (active) setError(errorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [courseId]);

  const leave = useCallback(
    async () =>
      !dirty ||
      (await confirm({
        title: "Rời lộ trình chưa lưu?",
        message: uncertain
          ? "Kết quả áp dụng chưa xác định. Hãy mở lại lộ trình để kiểm tra trước khi tạo mới."
          : "Các chỉnh sửa chưa áp dụng sẽ mất.",
        confirmText: "Rời trang",
        tone: "warning",
      })),
    [dirty, uncertain, confirm],
  );
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const click = (event: MouseEvent) => {
      const anchor = (event.target as Element).closest?.(
        "a[href]",
      ) as HTMLAnchorElement | null;
      if (
        !anchor ||
        anchor.target === "_blank" ||
        event.ctrlKey ||
        event.metaKey ||
        anchor.origin !== location.origin ||
        anchor.href === location.href
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      void leave().then((ok) => {
        if (ok) router.push(anchor.href);
      });
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [dirty, leave, router]);

  function editWeeks(next: TeachingPlanWeek[]) {
    setWeeks(orderPlanWeeks(next));
    setDirty(true);
    setPending(null);
  }
  function editItem(w: number, i: number, patch: Partial<TeachingPlanItem>) {
    editWeeks(
      weeks.map((week, wi) =>
        wi === w
          ? {
              ...week,
              items: week.items.map((item, ii) =>
                ii === i ? { ...item, ...patch } : item,
              ),
            }
          : week,
      ),
    );
  }
  function move(
    fromWeek: number,
    fromItem: number | undefined,
    toWeek: number,
    toItem?: number,
  ) {
    if (busy || uncertain) return;
    const next = structuredClone(weeks);
    if (fromItem === undefined) {
      const [week] = next.splice(fromWeek, 1);
      next.splice(toWeek, 0, week);
      const indices = weeks.map((_, index) => index);
      indices.splice(toWeek, 0, indices.splice(fromWeek, 1)[0]);
      next.forEach((current, index) => {
        current.items = current.items.map(item => shiftPlanItem(item, index - indices[index]));
      });
    } else {
      if (fromWeek !== toWeek && next[toWeek].items.length >= 20) return;
      const [item] = next[fromWeek].items.splice(fromItem, 1);
      next[toWeek].items.splice(toItem ?? next[toWeek].items.length, 0, shiftPlanItem(item, toWeek - fromWeek));
    }
    editWeeks(next);
  }
  async function propose(ai: boolean) {
    if (inFlight.current || uncertain) return;
    if (
      weeks.length &&
      !(await confirm({
        title: "Thay bản xem trước?",
        message: "Bản đang chỉnh sửa sẽ được thay bằng lộ trình mới.",
        tone: "warning",
      }))
    )
      return;
    if (
      !input.subjectName.trim() ||
      !input.startDate ||
      input.weekCount < 1 ||
      input.weekCount > 30 ||
      input.sessionsPerWeek < 1 ||
      input.sessionsPerWeek > 7
    ) {
      setError("Nhập tên môn, ngày bắt đầu, 1–30 tuần và 1–7 buổi/tuần.");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      if (ai) {
        const result = await suggestTeachingPlan(courseId, input);
        setInput(result.input);
        setWeeks(orderPlanWeeks(structuredClone(result.proposal)));
        setProvenance(result);
      } else {
        setWeeks(
          Array.from({ length: input.weekCount }, (_, i) => ({
            title: `Tuần ${i + 1}`,
            isReviewWeek: false,
            items: [newPlanItem(input, i)],
          })),
        );
        setProvenance(undefined);
      }
      setDirty(true);
      setPending(null);
    } catch (err) {
      setError(`${errorMessage(err)} Bạn vẫn có thể lập thủ công.`);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function reconcile() {
    const latest = await fetchTeachingPlan(courseId);
    setContext(latest);
    if (latest.plan) {
      setError("");
      setDirty(false);
      setPending(null);
      setUncertain(false);
      void reload();
      return true;
    }
    return false;
  }
  async function apply() {
    if (inFlight.current) return;
    if (!pending && context?.course.status !== "ACTIVE") {
      setError("Khóa học không hoạt động, không thể áp dụng lộ trình mới.");
      return;
    }
    const validation = planPreviewError(input, weeks, calendar);
    if (validation) {
      setError(validation);
      return;
    }
    if (
      !pending &&
      !(await confirm({
        title: "Áp dụng lộ trình?",
        message: `Tạo thêm ${weeks.length} chủ đề và ${weeks.reduce((n, w) => n + w.items.length, 0)} nội dung nháp. Tên chủ đề sẽ hiển thị với sinh viên.${calendar ? " Các mốc kiểm tra sẽ hiển thị ngay trên lịch và gửi thông báo." : " Không tạo sự kiện lịch."} Lộ trình gốc chỉ được tạo một lần.`,
        confirmText: "Áp dụng",
        tone: "primary",
      }))
    )
      return;
    const payload = pending ?? {
      input,
      weeks,
      createCalendarEvents: calendar,
      applyKey: crypto.randomUUID(),
      ...(provenance ? { provenance } : {}),
    };
    setPending(payload);
    setBusy(true);
    setError("");
    inFlight.current = true;
    try {
      const result = await applyTeachingPlan(courseId, payload);
      setContext((previous) =>
        previous ? { ...previous, plan: result.plan } : previous,
      );
      setDirty(false);
      setPending(null);
      setUncertain(false);
      void reload();
    } catch (err) {
      // Chưa biết server đã commit hay chưa: khóa preview, retry cùng key/payload.
      setUncertain(true);
      setError(errorMessage(err));
      try {
        await reconcile();
      } catch {
        setError(
          `${errorMessage(err)} Chưa xác định kết quả. Kiểm tra lại hoặc gửi lại cùng yêu cầu.`,
        );
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function unlock() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      if (!(await reconcile())) {
        setUncertain(false);
        setPending(null);
        setError("Chưa có lộ trình được lưu. Có thể chỉnh sửa và áp dụng lại.");
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const plan = context?.plan;
  const displayWeeks = plan?.snapshot.weeks ?? weeks;
  const displayInput = plan?.input ?? input;
  const validation = weeks.length
    ? planPreviewError(input, weeks, calendar)
    : "";
  const locked = busy || uncertain || context?.course.status !== "ACTIVE";
  const counts = displayWeeks
    .flatMap((w) => w.items)
    .reduce(
      (result, item) => ({ ...result, [item.kind]: result[item.kind] + 1 }),
      { LESSON: 0, ASSIGNMENT: 0, QUIZ: 0 },
    );

  return (
    <CourseShell
      course={course}
      courseId={courseId}
      role="TEACHER"
      backHref="/teacher/content"
      beforeNavigate={leave}
    >
      <main className="mx-auto max-w-6xl space-y-5 p-4 sm:p-8">
        <Link className="text-blue-700 underline" href={back}>
          ← Khóa học
        </Link>
        <h1 className="text-2xl font-bold text-slate-900">
          {plan ? "Lộ trình giảng dạy gốc" : "Lập lộ trình giảng dạy theo tuần"}
        </h1>
        <p className="text-sm text-slate-600">
          {plan
            ? "Bản kế hoạch đã áp dụng được giữ nguyên để đối chiếu tiến độ. Chỉnh sửa nội dung thực tế tại khóa học."
            : "Xem trước và chỉnh sửa trước khi áp dụng. AI chỉ gợi ý khung; giáo viên duyệt và xuất bản từng nội dung sau."}
        </p>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">
            {error}
          </p>
        )}
        {!context && !error && <p role="status">Đang tải lộ trình…</p>}
        {!context && error && (
          <button className={button} onClick={() => window.location.reload()}>
            Tải lại
          </button>
        )}
        {context && !plan && context.course.status !== "ACTIVE" && (
          <p>
            Khóa học không hoạt động. Chỉ có thể xem lộ trình đã được áp dụng.
          </p>
        )}
        {context && !plan && context.course.status === "ACTIVE" && (
          <>
            <fieldset
              disabled={locked}
              className="grid gap-4 rounded-xl border bg-white p-5 sm:grid-cols-2"
            >
              <legend className="font-semibold">Thông tin môn học</legend>
              {(
                [
                  ["subjectName", "Tên môn", 255],
                  ["audience", "Đối tượng", 500],
                ] as const
              ).map(([key, label, max]) => (
                <label key={key}>
                  {label}
                  <input
                    className={control}
                    maxLength={max}
                    value={input[key]}
                    onChange={(e) => {
                      setInput({ ...input, [key]: e.target.value });
                      setDirty(true);
                      setPending(null);
                    }}
                  />
                </label>
              ))}
              <label>
                Ngày bắt đầu
                <input
                  className={control}
                  type="date"
                  value={input.startDate}
                  disabled={!!context.course.startDate}
                  onChange={(e) => {
                    setInput({ ...input, startDate: e.target.value });
                    setDirty(true);
                    setPending(null);
                  }}
                />
              </label>
              <label>
                Số tuần
                <input
                  className={control}
                  type="number"
                  min={1}
                  max={30}
                  value={input.weekCount}
                  disabled={!!context.course.weekCount}
                  onChange={(e) => {
                    setInput({ ...input, weekCount: Number(e.target.value) });
                    setDirty(true);
                    setPending(null);
                  }}
                />
              </label>
              <label>
                Số buổi mỗi tuần
                <input
                  className={control}
                  type="number"
                  min={1}
                  max={7}
                  value={input.sessionsPerWeek}
                  onChange={(e) => {
                    setInput({
                      ...input,
                      sessionsPerWeek: Number(e.target.value),
                    });
                    setDirty(true);
                    setPending(null);
                  }}
                />
              </label>
              <label>
                Mô tả
                <textarea
                  className={control}
                  maxLength={2000}
                  value={input.description}
                  onChange={(e) => {
                    setInput({ ...input, description: e.target.value });
                    setDirty(true);
                    setPending(null);
                  }}
                />
              </label>
              <label className="sm:col-span-2">
                Đề cương (không bắt buộc)
                <textarea
                  className={control}
                  rows={4}
                  maxLength={12000}
                  value={input.syllabus}
                  onChange={(e) => {
                    setInput({ ...input, syllabus: e.target.value });
                    setDirty(true);
                    setPending(null);
                  }}
                />
              </label>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <button className={button} onClick={() => void propose(true)}>
                  Gợi ý bằng AI
                </button>
                <button className={button} onClick={() => void propose(false)}>
                  Lập thủ công
                </button>
              </div>
            </fieldset>
            {busy && <p role="status">Đang xử lý, vui lòng chờ…</p>}
            {uncertain && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 p-4">
                <p>Preview đang khóa để tránh áp dụng trùng.</p>
                <button
                  className={button}
                  disabled={busy}
                  onClick={() => void apply()}
                >
                  Gửi lại cùng yêu cầu
                </button>
                <button
                  className={button}
                  disabled={busy}
                  onClick={() => void unlock()}
                >
                  Kiểm tra kết quả / mở chỉnh sửa
                </button>
              </div>
            )}
          </>
        )}
        {!!displayWeeks.length && (
          <>
            <div className="rounded-xl bg-blue-50 p-4 text-sm text-blue-950">
              <p>
                {displayInput.startDate} →{" "}
                {planDate(displayInput.startDate, displayWeeks.length * 7 - 1)}{" "}
                · {displayWeeks.length} chủ đề · {counts.LESSON} bài học ·{" "}
                {counts.ASSIGNMENT} bài tập · {counts.QUIZ} đề kiểm tra.
              </p>
              <p>
                {(plan ? plan.snapshot.createCalendarEvents : calendar)
                  ? counts.QUIZ
                  : 0}{" "}
                sự kiện lịch
                {plan
                  ? ` · Nguồn: ${plan.origin === "AI" ? "AI, giáo viên đã duyệt" : "Thủ công"}`
                  : ""}
                .
              </p>
              <p>
                Tất cả thời gian dùng UTC+7. Bài học và bài tập giữ thứ tự trong
                nhóm; đề kiểm tra được hiển thị ở nhóm cuối chủ đề.
              </p>
              {!plan && (
                <p>
                  Chỉ thêm nội dung nháp, không sửa/xóa nội dung đang có. Tên
                  chủ đề mới vẫn hiển thị với sinh viên. Đề kiểm tra mới chưa có
                  câu hỏi nên cần soạn trước khi xuất bản.
                </p>
              )}
            </div>
            {!plan && (
              <fieldset disabled={locked} className="space-y-2">
                <label className="flex gap-2">
                  <input
                    type="checkbox"
                    checked={calendar}
                    onChange={(e) => {
                      setCalendar(e.target.checked);
                      setDirty(true);
                      setPending(null);
                    }}
                  />
                  Tạo sự kiện lịch cho các mốc kiểm tra (hiển thị ngay và gửi
                  thông báo cho sinh viên)
                </label>
                {provenance && (
                  <button
                    className={button}
                    onClick={() => {
                      setProvenance(undefined);
                      setDirty(true);
                      setPending(null);
                    }}
                  >
                    Dùng bản này như lộ trình thủ công
                  </button>
                )}
              </fieldset>
            )}
            <div className="space-y-4">
              {displayWeeks.map((week, wi) => (
                <fieldset
                  key={wi}
                  disabled={locked && !plan}
                  className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const from = drag.current;
                    drag.current = null;
                    if (!plan && from) move(from.week, from.item, wi);
                  }}
                >
                  <legend className="px-2 font-semibold">
                    Tuần {wi + 1} · {planDate(displayInput.startDate, wi * 7)} –{" "}
                    {planDate(displayInput.startDate, wi * 7 + 6)}
                  </legend>
                  {plan ? (
                    <h2 className="font-semibold">
                      {week.title}
                      {week.isReviewWeek ? " · Ôn tập" : ""}
                      {plan.mappings.find(
                        (m) => m.kind === "MODULE" && m.week === wi + 1,
                      )?.exists === false
                        ? " (Chủ đề đã xóa)"
                        : ""}
                    </h2>
                  ) : (
                    <>
                      <div className="flex flex-wrap gap-2">
                        <button
                          className={button}
                          draggable={!locked}
                          onDragStart={() => {
                            drag.current = { week: wi };
                          }}
                          aria-label={`Kéo tuần ${wi + 1}`}
                          type="button"
                        >
                          ↕ Kéo tuần
                        </button>
                        <button
                          className={button}
                          disabled={wi === 0 || locked}
                          onClick={() => move(wi, undefined, wi - 1)}
                        >
                          ↑ Tuần
                        </button>
                        <button
                          className={button}
                          disabled={wi === weeks.length - 1 || locked}
                          onClick={() => move(wi, undefined, wi + 1)}
                        >
                          ↓ Tuần
                        </button>
                        <button
                          className={button}
                          disabled={
                            weeks.length <= 1 || !!context?.course.weekCount
                          }
                          onClick={() => {
                            editWeeks(weeks.filter((_, i) => i !== wi));
                            setInput({ ...input, weekCount: weeks.length - 1 });
                          }}
                        >
                          Xóa tuần
                        </button>
                      </div>
                      <label className="block">
                        Chủ đề
                        <input
                          className={control}
                          maxLength={255}
                          value={week.title}
                          onChange={(e) =>
                            editWeeks(
                              weeks.map((w, i) =>
                                i === wi ? { ...w, title: e.target.value } : w,
                              ),
                            )
                          }
                        />
                      </label>
                      <label className="flex gap-2">
                        <input
                          type="checkbox"
                          checked={week.isReviewWeek}
                          onChange={(e) =>
                            editWeeks(
                              weeks.map((w, i) =>
                                i === wi
                                  ? { ...w, isReviewWeek: e.target.checked }
                                  : w,
                              ),
                            )
                          }
                        />
                        Tuần ôn tập
                      </label>
                    </>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[700px] text-left text-sm">
                      <thead>
                        <tr className="border-b text-slate-500">
                          <th className="w-32 p-2">Loại / buổi</th>
                          <th className="p-2">Nội dung</th>
                          <th className="w-56 p-2">Thời gian / điểm</th>
                          {!plan && <th className="w-36 p-2">Sắp xếp</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {week.items.map((item, ii) => {
                          const mapping = plan?.mappings.find(
                            (m) =>
                              m.clientKey === item.clientKey &&
                              m.kind === item.kind,
                          );
                          return (
                            <tr
                              key={item.clientKey}
                              className="border-b align-top"
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={(e) => {
                                if (drag.current?.item === undefined) return;
                                e.preventDefault();
                                e.stopPropagation();
                                const from = drag.current;
                                drag.current = null;
                                if (!plan && from)
                                  move(from.week, from.item, wi, ii);
                              }}
                            >
                              <td className="space-y-2 p-2">
                                <p>{kinds[item.kind]}</p>
                                {plan ? (
                                  <p>Buổi {item.sessionNumber}</p>
                                ) : (
                                  <label>
                                    Buổi
                                    <input
                                      className={control}
                                      type="number"
                                      min={1}
                                      max={input.sessionsPerWeek}
                                      value={item.sessionNumber}
                                      onChange={(e) =>
                                        editItem(wi, ii, {
                                          sessionNumber: Number(e.target.value),
                                        })
                                      }
                                    />
                                  </label>
                                )}
                              </td>
                              <td className="space-y-2 p-2">
                                {plan ? (
                                  <>
                                    <p className="font-medium">{item.title}</p>
                                    <p className="whitespace-pre-wrap">
                                      {item.summary}
                                    </p>
                                    {mapping?.exists === false ? (
                                      <p className="text-amber-700">
                                        Nội dung đã xóa
                                      </p>
                                    ) : (
                                      mapping && (
                                        <Link
                                          className="text-blue-700 underline"
                                          href={`${back}/${item.kind === "LESSON" ? "lessons" : item.kind === "QUIZ" ? "quizzes" : "assignments"}/${mapping.id}`}
                                        >
                                          Mở nội dung hiện tại
                                        </Link>
                                      )
                                    )}
                                    {mapping?.eventExists === false && (
                                      <p className="text-amber-700">
                                        Sự kiện lịch đã xóa
                                      </p>
                                    )}
                                  </>
                                ) : (
                                  <>
                                    <label>
                                      Tiêu đề
                                      <input
                                        className={control}
                                        maxLength={255}
                                        value={item.title}
                                        onChange={(e) =>
                                          editItem(wi, ii, {
                                            title: e.target.value,
                                          })
                                        }
                                      />
                                    </label>
                                    <label className="block">
                                      Tóm tắt
                                      <textarea
                                        className={control}
                                        maxLength={2000}
                                        value={item.summary}
                                        onChange={(e) =>
                                          editItem(wi, ii, {
                                            summary: e.target.value,
                                          })
                                        }
                                      />
                                    </label>
                                  </>
                                )}
                              </td>
                              <td className="space-y-2 p-2">
                                {item.kind !== "LESSON" &&
                                  (
                                    [
                                      "openAt",
                                      "dueAt",
                                      ...((plan
                                        ? plan.snapshot.createCalendarEvents
                                        : calendar) && item.kind === "QUIZ"
                                        ? ["milestoneStartAt", "milestoneEndAt"]
                                        : []),
                                    ] as const
                                  ).map((key) => {
                                    const field = key as
                                      | "openAt"
                                      | "dueAt"
                                      | "milestoneStartAt"
                                      | "milestoneEndAt";
                                    const label = {
                                      openAt: "Mở",
                                      dueAt: "Hạn",
                                      milestoneStartAt: "Mốc bắt đầu",
                                      milestoneEndAt: "Mốc kết thúc",
                                    }[field];
                                    return (
                                      <label key={field} className="block">
                                        {label}
                                        {plan ? (
                                          <p>
                                            {localPlanTime(item[field]).replace(
                                              "T",
                                              " ",
                                            )}
                                          </p>
                                        ) : (
                                          <input
                                            className={control}
                                            type="datetime-local"
                                            value={localPlanTime(item[field])}
                                            onChange={(e) =>
                                              editItem(wi, ii, {
                                                [field]: e.target.value
                                                  ? `${e.target.value}:00+07:00`
                                                  : undefined,
                                              })
                                            }
                                          />
                                        )}
                                      </label>
                                    );
                                  })}
                                {item.kind === "ASSIGNMENT" && (
                                  <label>
                                    Điểm tối đa
                                    {plan ? (
                                      <p>{item.maxScore}</p>
                                    ) : (
                                      <input
                                        className={control}
                                        type="number"
                                        min={0.01}
                                        max={1000}
                                        step={0.01}
                                        value={item.maxScore ?? 10}
                                        onChange={(e) =>
                                          editItem(wi, ii, {
                                            maxScore: Number(e.target.value),
                                          })
                                        }
                                      />
                                    )}
                                  </label>
                                )}
                                {item.kind === "QUIZ" && (
                                  <label className="flex gap-2">
                                    <input
                                      type="checkbox"
                                      disabled={!!plan}
                                      checked={item.scoringEnabled ?? true}
                                      onChange={(e) =>
                                        editItem(wi, ii, {
                                          scoringEnabled: e.target.checked,
                                        })
                                      }
                                    />
                                    Tính điểm vào sổ
                                  </label>
                                )}
                              </td>
                              {!plan && (
                                <td className="space-y-2 p-2">
                                  <button
                                    className={button}
                                    draggable={!locked}
                                    onDragStart={(e) => {
                                      e.stopPropagation();
                                      drag.current = { week: wi, item: ii };
                                    }}
                                    aria-label={`Kéo ${item.title}`}
                                  >
                                    ↕ Kéo
                                  </button>
                                  <div className="flex gap-1">
                                    <button
                                      aria-label={`Đưa ${item.title} lên`}
                                      className={button}
                                      disabled={ii === 0 || locked}
                                      onClick={() => move(wi, ii, wi, ii - 1)}
                                    >
                                      ↑
                                    </button>
                                    <button
                                      aria-label={`Đưa ${item.title} xuống`}
                                      className={button}
                                      disabled={
                                        ii === week.items.length - 1 || locked
                                      }
                                      onClick={() => move(wi, ii, wi, ii + 1)}
                                    >
                                      ↓
                                    </button>
                                  </div>
                                  <label>
                                    Chuyển tuần
                                    <select
                                      className={control}
                                      value={wi}
                                      onChange={(e) =>
                                        move(wi, ii, Number(e.target.value))
                                      }
                                    >
                                      {weeks.map((_, i) => (
                                        <option key={i} value={i}>
                                          Tuần {i + 1}
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                  <button
                                    className={button}
                                    onClick={() =>
                                      editWeeks(
                                        weeks.map((w, i) =>
                                          i === wi
                                            ? {
                                                ...w,
                                                items: w.items.filter(
                                                  (_, j) => j !== ii,
                                                ),
                                              }
                                            : w,
                                        ),
                                      )
                                    }
                                  >
                                    Xóa
                                  </button>
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {!plan && (
                    <div className="flex gap-2">
                      {(Object.keys(kinds) as TeachingPlanItem["kind"][]).map(
                        (kind) => (
                          <button
                            key={kind}
                            className={button}
                            disabled={
                              week.items.length >= 20 ||
                              Object.values(counts).reduce(
                                (a, b) => a + b,
                                0,
                              ) >= 200
                            }
                            onClick={() =>
                              editWeeks(
                                weeks.map((w, i) =>
                                  i === wi
                                    ? {
                                        ...w,
                                        items: [
                                          ...w.items,
                                          newPlanItem(input, wi, kind),
                                        ],
                                      }
                                    : w,
                                ),
                              )
                            }
                          >
                            + {kinds[kind]}
                          </button>
                        ),
                      )}
                    </div>
                  )}
                </fieldset>
              ))}
            </div>
            {!plan && (
              <div className="space-y-3">
                <button
                  className={button}
                  disabled={
                    locked || weeks.length >= 30 || !!context?.course.weekCount
                  }
                  onClick={() => {
                    editWeeks([
                      ...weeks,
                      {
                        title: `Tuần ${weeks.length + 1}`,
                        isReviewWeek: false,
                        items: [newPlanItem(input, weeks.length)],
                      },
                    ]);
                    setInput({ ...input, weekCount: weeks.length + 1 });
                  }}
                >
                  + Tuần
                </button>
                {validation && (
                  <p role="status" className="text-amber-800">
                    {validation}
                  </p>
                )}
                <p className="text-sm text-slate-600">
                  Khi chuyển tuần hoặc đổi ngày bắt đầu, hãy kiểm tra lại thời
                  gian của bài tập và đề kiểm tra.
                </p>
                <button
                  className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={locked || !!validation}
                  onClick={() => void apply()}
                >
                  Áp dụng lộ trình
                </button>
              </div>
            )}
          </>
        )}
      </main>
    </CourseShell>
  );
}
