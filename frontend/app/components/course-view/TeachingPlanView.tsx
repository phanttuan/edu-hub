"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Clock3,
  GripVertical,
  Layers3,
  Loader2,
  Plus,
  Route,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import CourseShell, { useCourseContent } from "./CourseShell";
import CourseHero, { HeroButton } from "./CourseHero";
import { StatTile } from "./shared";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { installTeachingPlanBackGuard } from "@/lib/teaching-plan-back-guard";
import RichTextEditor from "@/components/editor/RichTextEditor";
import { LESSON_TYPE_META } from "@/lib/lesson-types";
import {
  applyTeachingPlan,
  deletePlanFile,
  fetchTeachingPlan,
  stagePlanFiles,
  suggestTeachingPlan,
} from "@/lib/api/teaching-plan-api";
import {
  uploadContentAttachment,
  uploadContentImage,
} from "@/lib/api/learning-content-api";
import {
  localPlanTime,
  schedulePlanActivities,
  newPlanItem,
  orderPlanModules,
  planItemIssue,
  planPreviewError,
} from "@/lib/teaching-plan-utils";
import type {
  TeachingPlanApply,
  TeachingPlanInput,
  TeachingPlanItem,
  TeachingPlanModule,
  TeachingPlanProvenance,
  TeachingPlanResponse,
  StagedPlanFile,
} from "@/lib/types/teaching-plan";
import type { LessonTypeKey } from "@/lib/types/learning-content";

const control =
  "mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50";
const button =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] font-semibold text-slate-600 transition hover:bg-blue-50 hover:text-brand focus-visible:ring-2 focus-visible:ring-blue-300 disabled:cursor-not-allowed disabled:opacity-40";
const primary =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-40";
const kinds = { LESSON: "Học liệu", ASSIGNMENT: "Bài tập", QUIZ: "Kiểm tra" };
const lessonTypes: Record<LessonTypeKey, string> = Object.fromEntries(
  Object.entries(LESSON_TYPE_META).map(([key, value]) => [key, value.label]),
) as Record<LessonTypeKey, string>;
const required = (
  <span className="ml-1 text-red-600" title="Bắt buộc">
    *
  </span>
);
const message = (error: unknown) =>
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
      className={`${button} mt-3`}
      href={`/teacher/content/courses/${courseId}/teaching-plan`}
    >
      <Route className="h-4 w-4" />
      {context?.plan ? "Xem kế hoạch gốc" : "Đề xuất cấu trúc khóa học"}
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
    learningObjectives: "",
    mainTopics: "",
    moduleCount: 4,
  });
  const [modules, setModules] = useState<TeachingPlanModule[]>([]);
  /** Ngày bắt đầu tuần 1 do giáo viên chọn (khóa học đã có ngày bắt đầu thì dùng ngày đó) */
  const [provenance, setProvenance] = useState<TeachingPlanProvenance>();
  const [busy, setBusy] = useState(false);
  /** Đang chờ AI gợi ý (khác với đang áp dụng / tải tệp) — để hiện trạng thái chờ ngay tại nút AI */
  const [aiWaiting, setAiWaiting] = useState(false);
  const [aiSlow, setAiSlow] = useState(false);
  useEffect(() => {
    if (!(aiWaiting && busy)) return;
    const timer = window.setTimeout(() => setAiSlow(true), 7000);
    return () => {
      window.clearTimeout(timer);
      setAiSlow(false);
    };
  }, [aiWaiting, busy]);
  const suggestWithAi = async (refresh = false) => {
    setAiWaiting(true);
    try {
      await propose(true, refresh);
    } finally {
      setAiWaiting(false);
    }
  };
  const inFlight = useRef(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<TeachingPlanApply | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [files, setFiles] = useState<Record<string, StagedPlanFile[]>>({});
  const drag = useRef<{ module: number; item?: number } | null>(null);
  const alive = useRef(true);
  const back = `/teacher/content/courses/${courseId}`;
  useEffect(() => {
    let active = true;
    alive.current = true;
    fetchTeachingPlan(courseId)
      .then((data) => {
        if (active) {
          setContext(data);
          setInput((previous) => ({
            ...previous,
            subjectName: data.course.name,
          }));
        }
      })
      .catch((err) => {
        if (active) setError(message(err));
      });
    return () => {
      active = false;
      alive.current = false;
    };
  }, [courseId]);
  const leave = useCallback(
    async () =>
      !dirty ||
      (await confirm({
        title: "Rời bản đề xuất chưa lưu?",
        message: uncertain
          ? "Kết quả áp dụng chưa xác định. Hãy mở lại kế hoạch để kiểm tra."
          : "Các chỉnh sửa chưa áp dụng sẽ mất.",
        confirmText: "Rời trang",
        tone: "warning",
      })),
    [dirty, uncertain, confirm],
  );
  const leaveRef = useRef(leave);
  const dirtyRef = useRef(dirty);
  const backGuardCleanup = useRef<(() => void) | null>(null);
  useEffect(() => {
    leaveRef.current = leave;
    dirtyRef.current = dirty;
    if (dirty && !backGuardCleanup.current) {
      backGuardCleanup.current = installTeachingPlanBackGuard(
        window,
        () => dirtyRef.current,
        () => leaveRef.current(),
      );
    }
  }, [dirty, leave]);
  useEffect(
    () => () => {
      backGuardCleanup.current?.();
      backGuardCleanup.current = null;
    },
    [],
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
  const plan = context?.plan;
  const locked = busy || uncertain || context?.course.status !== "ACTIVE";
  const displayModules = plan?.snapshot.modules ?? modules;
  const counts = displayModules
    .flatMap((m) => m.items)
    .reduce((n, i) => ({ ...n, [i.kind]: n[i.kind] + 1 }), {
      LESSON: 0,
      ASSIGNMENT: 0,
      QUIZ: 0,
    });
  const validation = modules.length ? planPreviewError(input, modules) : "";
  /** Các mục còn thiếu thông tin — hiện ngay trên từng dòng và liệt kê cạnh nút Áp dụng */
  const itemIssues = plan
    ? []
    : modules.flatMap((m, mi) =>
        m.items.flatMap((item) => {
          const issue = planItemIssue(item);
          return issue ? [{ key: item.clientKey, title: item.title.trim(), module: mi + 1, issue }] : [];
        }),
      );
  function edit(next: TeachingPlanModule[]) {
    setModules(orderPlanModules(next));
    setDirty(true);
    setPending(null);
  }
  // CS-73: đặt lịch hàng loạt cho bài tập / đề kiểm tra thay vì nhập từng mục
  const [schedule, setSchedule] = useState({
    startDate: "",
    daysPerModule: 7,
    dueAfterDays: 7,
    overwrite: false,
  });
  const activityCount = modules.reduce((n, m) => n + m.items.filter((i) => i.kind !== "LESSON").length, 0);
  function updateItem(key: string, patch: Partial<TeachingPlanItem>) {
    edit(
      modules.map((m) => ({
        ...m,
        items: m.items.map((i) =>
          i.clientKey === key ? { ...i, ...patch } : i,
        ),
      })),
    );
  }
  function changeInput(patch: Partial<TeachingPlanInput>) {
    setInput({ ...input, ...patch });
    setDirty(true);
    setPending(null);
  }
  function move(
    from: number,
    item: number | undefined,
    to: number,
    index?: number,
  ) {
    if (locked) return;
    const next = structuredClone(modules);
    if (item === undefined) {
      const [m] = next.splice(from, 1);
      next.splice(to, 0, m);
    } else {
      if (from !== to && next[to].items.length >= 20) return;
      const [i] = next[from].items.splice(item, 1);
      next[to].items.splice(index ?? next[to].items.length, 0, i);
    }
    edit(next);
  }
  async function propose(ai: boolean, refresh = false) {
    if (inFlight.current || locked) return;
    if (
      !input.subjectName.trim() ||
      !input.syllabus.trim() ||
      !input.learningObjectives.trim() ||
      !input.mainTopics.trim() ||
      !Number.isInteger(input.moduleCount) ||
      input.moduleCount < 1 ||
      input.moduleCount > 30
    ) {
      setError(
        "Nhập tên khóa học, mục tiêu học tập, nội dung chính, đề cương và số chủ đề từ 1 đến 30.",
      );
      return;
    }
    if (ai && input.syllabus.replace(/\s/gu, "").length < 40) {
      setError(
        "Đề cương gửi AI cần ít nhất 40 ký tự không tính khoảng trắng. Hãy nêu mục tiêu và nội dung cần học.",
      );
      return;
    }
    if (
      modules.length &&
      !(await confirm({
        title: "Thay bản xem trước?",
        message: refresh
          ? "AI sẽ tạo gợi ý mới. Bản đang chỉnh sửa và các tệp đã tải sẽ được thay."
          : "Bản đang chỉnh sửa sẽ được thay và các tệp đã tải cho bản cũ sẽ bị gỡ.",
        tone: "warning",
      }))
    )
      return;
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = ai
        ? await suggestTeachingPlan(courseId, input, refresh)
        : null;
      if (!alive.current) return;
      if (result) {
        setInput(result.input);
        setModules(orderPlanModules(structuredClone(result.proposal)));
        setProvenance(result);
      } else {
        setModules(
          Array.from({ length: input.moduleCount }, (_, i) => ({
            title: `Chủ đề ${i + 1}`,
            items: [newPlanItem()],
          })),
        );
        setProvenance(undefined);
      }
      setDirty(true);
      setPending(null);
      const previousFiles = Object.values(files).flat();
      setFiles({});
      // The new preview is already accepted; abandoned uploads also expire server-side.
      await Promise.allSettled(
        previousFiles.map((file) => deletePlanFile(courseId, file.token)),
      );
    } catch (err) {
      if (alive.current)
        setError(`${message(err)} Bạn vẫn có thể bấm “Tự lên khung” để lập thủ công.`);
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function reconcile() {
    const latest = await fetchTeachingPlan(courseId);
    if (!alive.current) return false;
    setContext(latest);
    if (latest.plan) {
      setDirty(false);
      setPending(null);
      setUncertain(false);
      setError("");
      void reload();
      return true;
    }
    return false;
  }
  async function apply() {
    if (inFlight.current) return;
    if (!pending && (locked || validation)) {
      setError(validation || "Khóa học không hoạt động.");
      return;
    }
    const published = modules
      .flatMap((m) => m.items)
      .filter((i) => i.status === "PUBLISHED").length;
    if (
      !pending &&
      !(await confirm({
        title: "Tạo nội dung vào khóa học?",
        message: `Thêm ${modules.length} chủ đề và ${Object.values(counts).reduce((a, b) => a + b, 0)} mục vào cuối khóa học. ${published} mục được xuất bản ngay và báo cho học viên, phần còn lại là bản nháp. Chỉ áp dụng được một lần.`,
        confirmText: "Áp dụng",
        tone: "primary",
      }))
    )
      return;
    const payload = pending ?? {
      input,
      modules,
      applyKey: crypto.randomUUID(),
      ...(provenance ? { provenance } : {}),
    };
    setPending(payload);
    inFlight.current = true;
    setBusy(true);
    setError("");
    setEditing(null);
    try {
      const result = await applyTeachingPlan(courseId, payload);
      if (alive.current) {
        setContext((previous) =>
          previous ? { ...previous, plan: result.plan } : previous,
        );
        setPending(null);
        setDirty(false);
        setUncertain(false);
        void reload();
      }
    } catch (err) {
      if (alive.current) {
        setUncertain(true);
        setError(message(err));
        try {
          await reconcile();
        } catch {
          setError(
            `${message(err)} Chưa xác định kết quả. Hãy kiểm tra lại hoặc gửi lại cùng yêu cầu.`,
          );
        }
      }
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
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
        setError("Chưa có kế hoạch được lưu. Có thể chỉnh sửa và áp dụng lại.");
      }
    } catch (err) {
      setError(message(err));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function upload(key: string, selected: File[]) {
    if (inFlight.current || locked) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await stagePlanFiles(courseId, key, selected);
      if (alive.current) {
        setFiles((previous) => ({
          ...previous,
          [key]: [...(previous[key] ?? []), ...result],
        }));
        const current = modules
          .flatMap((m) => m.items)
          .find((i) => i.clientKey === key);
        updateItem(key, {
          fileTokens: [
            ...(current?.fileTokens ?? []),
            ...result.map((f) => f.token),
          ],
        });
      }
    } catch (err) {
      if (alive.current) setError(message(err));
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  }
  const selected = modules
    .flatMap((m) => m.items)
    .find((i) => i.clientKey === editing);
  const onEditorUploadStateChange = useCallback((uploading: boolean) => {
    inFlight.current = uploading;
    setBusy(uploading);
  }, []);

  return (
    <CourseShell
      course={course}
      courseId={courseId}
      role="TEACHER"
      backHref="/teacher/content/courses"
      beforeNavigate={leave}
    >
      <main className="mx-auto max-w-[1440px] space-y-6 px-4 py-4 sm:px-6 lg:px-8">
        <CourseHero
          eyebrow={{
            icon: Route,
            primary: course?.name ?? context?.course.name ?? "Khóa học",
            primaryHref: back,
            secondary: "Cấu trúc khóa học",
          }}
          title={
            plan ? "Kế hoạch gốc của khóa học" : "Đề xuất cấu trúc khóa học"
          }
          brandTag="Kế hoạch"
          stats={[
            {
              dot: "sky",
              label: `${plan?.moduleCount ?? (Number.isFinite(input.moduleCount) ? input.moduleCount : "—")} chủ đề`,
            },
            {
              dot: plan ? "emerald" : "amber",
              label: plan
                ? "Đã áp dụng"
                : modules.length
                  ? "Bản xem trước"
                  : "Chưa có bản xem trước",
            },
          ]}
          actions={
            <HeroButton href={back}>
              <ArrowLeft className="h-4 w-4" />
              Về trang khóa học
            </HeroButton>
          }
        />
        <p className="text-sm text-slate-500">
          {plan
            ? "Xem lại kế hoạch đã áp dụng và mở từng mục để xem nội dung hiện tại."
            : "Dán đề cương để AI gợi ý khung khóa học, hoặc tự lên khung. Mọi thứ đều chỉnh được trước khi áp dụng."}
        </p>
        {error && (!modules.length || !!plan) && (
          <p
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
          >
            {error}
          </p>
        )}
        {!context && !error && (
          <p role="status" className="text-sm text-slate-500">
            Đang tải…
          </p>
        )}
        {!context && error && (
          <button className={button} onClick={() => window.location.reload()}>
            Tải lại
          </button>
        )}
        {busy && !aiWaiting && !modules.length && (
          <p role="status" className="text-sm text-brand">
            Đang xử lý, vui lòng chờ…
          </p>
        )}
        {context && !plan && context.course.status !== "ACTIVE" && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            Khóa học đã đóng hoặc lưu trữ nên không thể tạo cấu trúc mới.
          </p>
        )}
        {context && !plan && context.course.status === "ACTIVE" && (
          <fieldset
            disabled={locked}
            className="grid gap-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-2"
          >
            <legend className="sr-only">Thông tin khóa học</legend>
            <div className="flex items-center gap-3 border-b border-slate-100 pb-4 sm:col-span-2">
              <ClipboardList className="h-5 w-5 text-brand" />
              <h2 className="font-bold">Thông tin khóa học</h2>
            </div>
            <label className="text-sm font-medium">
              Tên khóa học{required}
              <input
                className={control}
                required
                maxLength={255}
                value={input.subjectName}
                onChange={(e) => changeInput({ subjectName: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Số chủ đề{required}
              <input
                className={control}
                required
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                readOnly={modules.length > 0}
                title={modules.length > 0 ? "Thêm hoặc xóa chủ đề ngay trong bản xem trước" : undefined}
                value={
                  Number.isFinite(input.moduleCount) ? input.moduleCount : ""
                }
                onChange={(e) =>
                  /^\d*$/.test(e.target.value) &&
                  changeInput({
                    moduleCount:
                      e.target.value === "" ? NaN : Number(e.target.value),
                  })
                }
              />
            </label>
            <label className="text-sm font-medium">
              Đối tượng
              <input
                className={control}
                maxLength={500}
                value={input.audience}
                onChange={(e) => changeInput({ audience: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Mô tả
              <textarea
                className={control}
                maxLength={2000}
                value={input.description}
                onChange={(e) => changeInput({ description: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              Mục tiêu học tập{required}
              <textarea
                className={control}
                required
                rows={4}
                maxLength={2000}
                placeholder="Học xong, học viên làm được gì? Ví dụ: giải thích TCP/IP, cấu hình mạng LAN và phân tích lỗi kết nối."
                value={input.learningObjectives}
                onChange={(e) =>
                  changeInput({ learningObjectives: e.target.value })
                }
              />
              <span className="mt-1 block text-xs text-slate-500">
                {input.learningObjectives.length}/2.000 ký tự
              </span>
            </label>
            <label className="text-sm font-medium">
              Nội dung chính{required}
              <textarea
                className={control}
                required
                rows={4}
                maxLength={2000}
                placeholder={
                  "Tổng quan mạng máy tính\nTCP/IP\nĐịnh tuyến\nBảo mật mạng"
                }
                value={input.mainTopics}
                onChange={(e) => changeInput({ mainTopics: e.target.value })}
              />
              <span className="mt-1 block text-xs text-slate-500">
                {input.mainTopics.length}/2.000 ký tự · Mỗi nội dung một dòng.
              </span>
            </label>
            <label className="text-sm font-medium sm:col-span-2">
              Đề cương{required}
              <textarea
                className={control}
                required
                rows={7}
                maxLength={12000}
                placeholder="Dán đề cương khóa học, gồm nội dung từng phần, bài thực hành và cách đánh giá nếu có."
                value={input.syllabus}
                onChange={(e) => changeInput({ syllabus: e.target.value })}
              />
              <span className="mt-1 block text-xs text-slate-500">
                {input.syllabus.length}/12.000 ký tự · Không đưa thông tin cá
                nhân vào đề cương.
              </span>
            </label>
            <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-5 sm:col-span-2">
              <button className={primary} disabled={busy} onClick={() => void suggestWithAi(modules.length > 0)}>
                {aiWaiting && busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {aiWaiting && busy ? "Đang gợi ý…" : modules.length > 0 ? "Gợi ý lại bằng AI" : "Gợi ý bằng AI"}
              </button>
              <button className={button} disabled={busy} onClick={() => void propose(false)}>
                <Plus className="h-4 w-4" />
                Tự lên khung
              </button>
              {aiWaiting && busy && (
                <p role="status" className="basis-full text-sm text-slate-600">
                  {aiSlow ? "Hơi lâu hơn thường lệ, vui lòng chờ thêm chút…" : "AI đang đọc đề cương và lập khung khóa học…"}
                </p>
              )}
            </div>
          </fieldset>
        )}
        {uncertain && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 p-4 text-sm">
            <p>
              Chưa xác nhận được kết quả áp dụng. Bạn có thể kiểm tra lại hoặc
              thử gửi lại yêu cầu.
            </p>
            <button
              className={button}
              disabled={busy}
              onClick={() => void apply()}
            >
              Thử áp dụng lại
            </button>
            <button
              className={button}
              disabled={busy}
              onClick={() => void unlock()}
            >
              Kiểm tra kết quả
            </button>
          </div>
        )}
        {!!displayModules.length && (
          <>
            <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="font-bold">Tổng quan kế hoạch</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatTile
                  label="Chủ đề"
                  value={displayModules.length}
                  tone="slate"
                />
                <StatTile label="Học liệu" value={counts.LESSON} tone="sky" />
                <StatTile
                  label="Bài tập"
                  value={counts.ASSIGNMENT}
                  tone="amber"
                />
                <StatTile label="Đề kiểm tra" value={counts.QUIZ} tone="violet" />
              </div>
              {!plan && (
                <p className="text-sm text-slate-500">
                  Bài tập và đề kiểm tra cần thời gian mở và hạn — đặt từng mục hoặc dùng “Đặt lịch hàng loạt” bên dưới.
                  Đề kiểm tra chưa có câu hỏi được lưu ở dạng nháp. Học liệu để <strong>Nháp</strong> có thể chưa có
                  nội dung, liên kết hay tệp: hệ thống tạo bản nháp để bạn điền sau, chỉ học liệu công bố ngay mới phải
                  đầy đủ.
                </p>
              )}
              {!plan && activityCount > 0 && (
                <fieldset className="rounded-xl border border-slate-200 bg-slate-50/70 p-4" disabled={locked}>
                  <legend className="px-1 text-sm font-bold text-slate-800">Đặt lịch hàng loạt</legend>
                  <div className="grid gap-3 sm:grid-cols-4">
                    <label className="text-sm font-medium">
                      Chủ đề đầu tiên mở ngày
                      <input
                        className={control}
                        type="date"
                        value={schedule.startDate}
                        onChange={(e) => setSchedule((s) => ({ ...s, startDate: e.target.value }))}
                      />
                    </label>
                    <label className="text-sm font-medium">
                      Mỗi chủ đề cách nhau (ngày)
                      <input
                        className={control}
                        type="number"
                        min={0}
                        max={60}
                        value={schedule.daysPerModule}
                        onChange={(e) => setSchedule((s) => ({ ...s, daysPerModule: Number(e.target.value) || 0 }))}
                      />
                    </label>
                    <label className="text-sm font-medium">
                      Hạn sau khi mở (ngày)
                      <input
                        className={control}
                        type="number"
                        min={0}
                        max={120}
                        value={schedule.dueAfterDays}
                        onChange={(e) => setSchedule((s) => ({ ...s, dueAfterDays: Number(e.target.value) || 0 }))}
                      />
                    </label>
                    <label className="flex items-end gap-2 pb-2 text-sm">
                      <input
                        type="checkbox"
                        checked={schedule.overwrite}
                        onChange={(e) => setSchedule((s) => ({ ...s, overwrite: e.target.checked }))}
                      />
                      Ghi đè lịch đã đặt
                    </label>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      className={button}
                      disabled={!/^\d{4}-\d{2}-\d{2}$/.test(schedule.startDate)}
                      onClick={() => edit(schedulePlanActivities(modules, schedule))}
                    >
                      Áp lịch cho {activityCount} bài tập / đề kiểm tra
                    </button>
                    <span className="text-xs text-slate-500">
                      Mở lúc 00:00, hạn lúc 23:59 (giờ Việt Nam); có thể chỉnh lại từng mục sau đó.
                    </span>
                  </div>
                </fieldset>
              )}
              {plan?.legacy && (
                <p className="text-sm text-amber-700">
                  Kế hoạch này được tạo theo phiên bản lộ trình theo tuần trước
                  đây. Dữ liệu gốc vẫn được giữ nguyên.
                </p>
              )}
              {provenance && !plan && (
                <button
                  className={button}
                  disabled={locked}
                  onClick={() => {
                    setProvenance(undefined);
                    setDirty(true);
                    setPending(null);
                  }}
                >
                  Giữ nội dung, bỏ liên kết với gợi ý AI
                </button>
              )}
            </section>
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <Layers3 className="h-5 w-5 text-brand" />
              {plan
                ? "Kế hoạch đã áp dụng"
                : "Xem trước và hoàn thiện nội dung"}
            </h2>
            {displayModules.map((m, mi) => (
              <fieldset
                key={mi}
                disabled={!plan && locked}
                className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const from = drag.current;
                  drag.current = null;
                  if (!plan && from) move(from.module, from.item, mi);
                }}
              >
                <legend className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-1.5 text-sm font-bold text-brand">
                  Chủ đề {mi + 1}
                </legend>
                {plan ? (
                  <h3 className="font-bold">
                    {m.title}
                    {plan.mappings.find(
                      (v) => v.kind === "MODULE" && v.moduleIndex === mi + 1,
                    )?.exists === false
                      ? " (Đã xóa)"
                      : ""}
                  </h3>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <button
                        className={button}
                        draggable={!locked}
                        onDragStart={() => {
                          drag.current = { module: mi };
                        }}
                      >
                        <GripVertical className="h-4 w-4" />
                        Kéo chủ đề
                      </button>
                      <button
                        className={button}
                        disabled={mi === 0 || locked}
                        onClick={() => move(mi, undefined, mi - 1)}
                      >
                        ↑ Lên
                      </button>
                      <button
                        className={button}
                        disabled={mi === modules.length - 1 || locked}
                        onClick={() => move(mi, undefined, mi + 1)}
                      >
                        ↓ Xuống
                      </button>
                      <button
                        className={button}
                        disabled={modules.length <= 1 || locked}
                        onClick={async () => {
                          if (
                            m.items.length &&
                            !(await confirm({
                              title: "Xóa chủ đề này?",
                              message: `Chủ đề “${m.title || `Chủ đề ${mi + 1}`}” và ${m.items.length} mục bên trong sẽ bị bỏ khỏi bản xem trước.`,
                              tone: "warning",
                            }))
                          )
                            return;
                          edit(modules.filter((_, i) => i !== mi));
                          changeInput({ moduleCount: modules.length - 1 });
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                        Xóa chủ đề
                      </button>
                    </div>
                    <label className="block text-sm font-medium">
                      Tên chủ đề{required}
                      <input
                        className={control}
                        required
                        maxLength={255}
                        value={m.title}
                        onChange={(e) =>
                          edit(
                            modules.map((v, i) =>
                              i === mi ? { ...v, title: e.target.value } : v,
                            ),
                          )
                        }
                      />
                    </label>
                  </>
                )}
                <div className="overflow-x-auto rounded-xl border border-slate-100">
                  <table className="w-full text-left text-sm max-md:block md:min-w-[680px]">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500 max-md:hidden">
                      <tr>
                        <th className="p-3">Loại</th>
                        <th className="p-3">Nội dung</th>
                        <th className="p-3">Trạng thái và lịch</th>
                        {!plan && <th className="p-3">Thao tác</th>}
                      </tr>
                    </thead>
                    <tbody className="max-md:block">
                      {m.items.map((item, ii) => {
                        const issue = plan ? "" : planItemIssue(item);
                        const openTime = localPlanTime(item.openAt).replace(
                          "T",
                          " ",
                        );
                        const dueTime = localPlanTime(item.dueAt).replace(
                          "T",
                          " ",
                        );
                        const published = item.status === "PUBLISHED";
                        const mapping = plan?.mappings.find(
                          (v) =>
                            v.clientKey === item.clientKey &&
                            v.kind === item.kind,
                        );
                        return (
                          <tr
                            key={item.clientKey}
                            className="border-t border-slate-100 align-top max-md:block max-md:space-y-2 max-md:p-3 max-md:first:border-t-0"
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              if (drag.current?.item === undefined) return;
                              e.preventDefault();
                              e.stopPropagation();
                              const from = drag.current;
                              drag.current = null;
                              if (!plan && from)
                                move(from.module, from.item, mi, ii);
                            }}
                          >
                            <td className="p-3 max-md:block max-md:p-0">
                              <span
                                className={`inline-flex rounded-lg px-2 py-1 text-xs font-semibold ${item.kind === "LESSON" ? "bg-sky-50 text-sky-700" : item.kind === "ASSIGNMENT" ? "bg-pink-50 text-pink-700" : "bg-violet-50 text-violet-700"}`}
                              >
                                {item.kind === "LESSON"
                                  ? lessonTypes[item.lessonType ?? "PAGE"]
                                  : kinds[item.kind]}
                              </span>
                            </td>
                            <td className="max-w-md space-y-2 p-3 max-md:block max-md:max-w-none max-md:p-0">
                              <p className={item.title.trim() ? "font-semibold" : "font-medium text-amber-800"}>
                                {item.title || "Chưa nhập tiêu đề"}
                              </p>
                              {issue && !!item.title.trim() && (
                                <p className="flex w-fit items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900">
                                  <span aria-hidden="true" className="size-1.5 rounded-full bg-amber-500" />
                                  {issue}
                                </p>
                              )}
                              <p className="whitespace-pre-wrap text-slate-500">
                                {item.summary}
                              </p>
                              {plan ? (
                                mapping?.exists === false ? (
                                  <p className="text-amber-700">
                                    Nội dung đã xóa
                                  </p>
                                ) : (
                                  mapping && (
                                    <Link
                                      className="text-brand underline"
                                      href={`${back}/${item.kind === "LESSON" ? "lessons" : item.kind === "QUIZ" ? "quizzes" : "assignments"}/${mapping.id}`}
                                    >
                                      Mở nội dung hiện tại
                                    </Link>
                                  )
                                )
                              ) : (
                                <button
                                  className={button}
                                  onClick={() => setEditing(item.clientKey)}
                                >
                                  Chỉnh sửa
                                </button>
                              )}
                            </td>
                            <td className="space-y-2 p-3 max-md:block max-md:p-0">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${published ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`size-1.5 rounded-full ${published ? "bg-emerald-600" : "bg-slate-400"}`}
                                />
                                {published
                                  ? plan
                                    ? "Đã xuất bản"
                                    : "Sẽ xuất bản"
                                  : "Bản nháp"}
                              </span>
                              {item.kind !== "LESSON" &&
                                (!openTime && !dueTime ? (
                                  <p
                                    className={`flex w-fit items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ${plan ? "bg-slate-50 text-slate-600" : "bg-amber-50 text-amber-900"}`}
                                  >
                                    <Clock3
                                      aria-hidden="true"
                                      className="size-3.5 shrink-0"
                                    />
                                    Chưa đặt lịch
                                  </p>
                                ) : (
                                  <dl className="grid w-fit grid-cols-[auto_1fr] gap-x-2 gap-y-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs tabular-nums">
                                    <dt className="text-slate-600">Mở</dt>
                                    <dd
                                      className={
                                        openTime || plan
                                          ? "text-slate-700"
                                          : "font-medium text-amber-800"
                                      }
                                    >
                                      {openTime || "Chưa đặt"}
                                    </dd>
                                    <dt className="text-slate-600">Hạn</dt>
                                    <dd
                                      className={
                                        dueTime || plan
                                          ? "text-slate-700"
                                          : "font-medium text-amber-800"
                                      }
                                    >
                                      {dueTime || "Chưa đặt"}
                                    </dd>
                                  </dl>
                                ))}
                            </td>
                            {!plan && (
                              <td className="space-y-2 p-3 max-md:block max-md:p-0">
                                <div className="flex gap-1">
                                  <button
                                    aria-label={`Đưa ${item.title} lên`}
                                    className={button}
                                    disabled={ii === 0 || locked}
                                    onClick={() => move(mi, ii, mi, ii - 1)}
                                  >
                                    ↑
                                  </button>
                                  <button
                                    aria-label={`Đưa ${item.title} xuống`}
                                    className={button}
                                    disabled={
                                      ii === m.items.length - 1 || locked
                                    }
                                    onClick={() => move(mi, ii, mi, ii + 1)}
                                  >
                                    ↓
                                  </button>
                                  <button
                                    aria-label={`Kéo ${item.title}`}
                                    className={button}
                                    draggable={!locked}
                                    onDragStart={(e) => {
                                      e.stopPropagation();
                                      drag.current = { module: mi, item: ii };
                                    }}
                                  >
                                    <GripVertical className="h-4 w-4" />
                                  </button>
                                </div>
                                <label className="block text-xs">
                                  Chuyển chủ đề
                                  <select
                                    className={control}
                                    value={mi}
                                    onChange={(e) =>
                                      move(mi, ii, Number(e.target.value))
                                    }
                                  >
                                    {modules.map((_, i) => (
                                      <option key={i} value={i}>
                                        Chủ đề {i + 1}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <button
                                  className={button}
                                  disabled={locked}
                                  onClick={async () => {
                                    const staged = files[item.clientKey] ?? [];
                                    const hasWork =
                                      staged.length > 0 ||
                                      !!item.content?.replace(/<[^>]*>/g, "").trim() ||
                                      !!item.externalUrl?.trim();
                                    if (
                                      hasWork &&
                                      !(await confirm({
                                        title: "Xóa mục này?",
                                        message: `Mục “${item.title || "chưa có tiêu đề"}” và nội dung, tệp đã tải của mục sẽ bị bỏ khỏi bản xem trước.`,
                                        tone: "warning",
                                      }))
                                    )
                                      return;
                                    edit(
                                      modules.map((v, i) =>
                                        i === mi
                                          ? {
                                              ...v,
                                              items: v.items.filter(
                                                (x) =>
                                                  x.clientKey !==
                                                  item.clientKey,
                                              ),
                                            }
                                          : v,
                                      ),
                                    );
                                    if (staged.length) {
                                      setFiles((all) => {
                                        const next = { ...all };
                                        delete next[item.clientKey];
                                        return next;
                                      });
                                      // Tệp chờ không còn dùng → gỡ ngay (máy chủ cũng tự dọn sau 24 giờ nếu lỗi)
                                      void Promise.allSettled(staged.map((file) => deletePlanFile(courseId, file.token)));
                                    }
                                  }}
                                >
                                  Xóa mục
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
                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(kinds) as TeachingPlanItem["kind"][]).map(
                      (kind) => (
                        <button
                          key={kind}
                          className={button}
                          disabled={
                            m.items.length >= 20 ||
                            Object.values(counts).reduce((a, b) => a + b, 0) >=
                              200
                          }
                          onClick={() =>
                            edit(
                              modules.map((v, i) =>
                                i === mi
                                  ? {
                                      ...v,
                                      items: [...v.items, newPlanItem(kind)],
                                    }
                                  : v,
                              ),
                            )
                          }
                        >
                          <Plus className="h-4 w-4" />
                          {kinds[kind]}
                        </button>
                      ),
                    )}
                  </div>
                )}
              </fieldset>
            ))}
            {!plan && (
              <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <button
                  className={button}
                  disabled={locked || modules.length >= 30}
                  onClick={() => {
                    edit([
                      ...modules,
                      {
                        title: `Chủ đề ${modules.length + 1}`,
                        items: [newPlanItem()],
                      },
                    ]);
                    changeInput({ moduleCount: modules.length + 1 });
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Thêm chủ đề
                </button>
                {itemIssues.length > 0 ? (
                  <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                    <p className="text-sm font-semibold text-amber-900">
                      Còn {itemIssues.length} mục cần bổ sung trước khi áp dụng
                    </p>
                    <ul className="mt-2 space-y-1">
                      {itemIssues.slice(0, 5).map((it) => (
                        <li key={it.key} className="flex flex-wrap items-center gap-x-2 text-sm text-amber-900">
                          <button
                            type="button"
                            className="font-semibold text-brand underline-offset-2 hover:underline"
                            onClick={() => setEditing(it.key)}
                          >
                            {it.title || "Mục chưa có tiêu đề"}
                          </button>
                          <span className="text-amber-800">
                            Chủ đề {it.module} · {it.issue}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {itemIssues.length > 5 && (
                      <p className="mt-1 text-xs text-amber-800">và {itemIssues.length - 5} mục khác.</p>
                    )}
                  </div>
                ) : (
                  validation && (
                    <p role="status" className="text-sm text-amber-700">
                      {validation}
                    </p>
                  )
                )}
                {error && (
                  <p role="alert" className="text-sm font-medium text-red-700">
                    {error}
                  </p>
                )}
                {busy && !aiWaiting && (
                  <p role="status" className="text-sm text-brand">
                    Đang xử lý, vui lòng chờ…
                  </p>
                )}
                <button
                  className={primary}
                  disabled={locked || !!validation}
                  onClick={() => void apply()}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Áp dụng vào khóa học
                </button>
              </section>
            )}
          </>
        )}
      </main>
      {selected && (
        <PlanItemEditor
          key={selected.clientKey}
          courseId={courseId}
          item={selected}
          files={files[selected.clientKey] ?? []}
          locked={locked}
          onChange={(patch) => updateItem(selected.clientKey, patch)}
          onClose={() => setEditing(null)}
          onEditorUploadStateChange={onEditorUploadStateChange}
          onUpload={(list) => upload(selected.clientKey, list)}
          onRemoveFile={async (file) => {
            if (inFlight.current) return;
            inFlight.current = true;
            setBusy(true);
            try {
              await deletePlanFile(courseId, file.token);
              setFiles((previous) => ({
                ...previous,
                [selected.clientKey]: (
                  previous[selected.clientKey] ?? []
                ).filter((v) => v.token !== file.token),
              }));
              updateItem(selected.clientKey, {
                fileTokens: (selected.fileTokens ?? []).filter(
                  (t) => t !== file.token,
                ),
              });
            } catch (err) {
              setError(message(err));
            } finally {
              inFlight.current = false;
              setBusy(false);
            }
          }}
          error={error}
        />
      )}
    </CourseShell>
  );
}

function PlanItemEditor({
  courseId,
  item,
  files,
  locked,
  onChange,
  onClose,
  onUpload,
  onRemoveFile,
  onEditorUploadStateChange,
  error,
}: {
  courseId: string;
  item: TeachingPlanItem;
  files: StagedPlanFile[];
  locked: boolean;
  onChange: (patch: Partial<TeachingPlanItem>) => void;
  onClose: () => void;
  onUpload: (files: File[]) => Promise<void>;
  onRemoveFile: (file: StagedPlanFile) => Promise<void>;
  onEditorUploadStateChange: (uploading: boolean) => void;
  error: string;
}) {
  const modal = useRef<HTMLDivElement>(null);
  useFocusTrap(modal, true);
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !locked) onClose();
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [locked, onClose]);
  const fileType = item.lessonType === "FILE" || item.lessonType === "FOLDER";
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-slate-950/50 p-3 backdrop-blur-sm">
      <div
        ref={modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-item-title"
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 id="plan-item-title" className="text-lg font-bold">
            Hoàn thiện {item.kind === "QUIZ" ? "đề kiểm tra" : kinds[item.kind].toLowerCase()}
          </h2>
          <button
            className={button}
            disabled={locked}
            aria-label="Đóng"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <fieldset disabled={locked} className="min-w-0 space-y-5 p-6">
            <legend className="sr-only">Thông tin nội dung</legend>
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
            <label className="block text-sm font-medium">
              Tiêu đề{required}
              <input
                className={control}
                required
                maxLength={255}
                value={item.title}
                onChange={(e) => onChange({ title: e.target.value })}
              />
            </label>
            <label className="block text-sm font-medium">
              Tóm tắt
              <textarea
                className={control}
                maxLength={2000}
                rows={3}
                value={item.summary}
                onChange={(e) => onChange({ summary: e.target.value })}
              />
            </label>
            {item.kind === "LESSON" ? (
              <>
                <label className="block text-sm font-medium">
                  Loại học liệu{required}
                  <select
                    className={control}
                    value={item.lessonType ?? "PAGE"}
                    disabled={locked || files.length > 0}
                    onChange={(e) =>
                      onChange({
                        lessonType: e.target.value as LessonTypeKey,
                        content: "",
                        externalUrl: "",
                        fileTokens: [],
                      })
                    }
                  >
                    {Object.entries(lessonTypes).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                  {files.length > 0 && (
                    <span className="mt-1 block text-xs text-slate-500">
                      Gỡ tệp đang chọn trước khi đổi loại học liệu.
                    </span>
                  )}
                </label>
                {(item.lessonType === "PAGE" ||
                  item.lessonType === "LABEL") && (
                  <div>
                    <p className="mb-2 text-sm font-medium">
                      Nội dung{required}
                    </p>
                    <div
                      className={locked ? "pointer-events-none opacity-50" : ""}
                    >
                      <RichTextEditor
                        onUploadStateChange={onEditorUploadStateChange}
                        value={item.content ?? ""}
                        onChange={(content) => onChange({ content })}
                        onUploadImage={(file) =>
                          uploadContentImage(courseId, file)
                        }
                        onUploadAttachment={(file) =>
                          uploadContentAttachment(courseId, file)
                        }
                      />
                    </div>
                  </div>
                )}
                {item.lessonType === "URL" && (
                  <label className="block text-sm font-medium">
                    Đường dẫn{required}
                    <input
                      className={control}
                      required
                      maxLength={2048}
                      placeholder="https://…"
                      value={item.externalUrl ?? ""}
                      onChange={(e) =>
                        onChange({ externalUrl: e.target.value })
                      }
                    />
                  </label>
                )}
                {fileType && (
                  <div className="space-y-3">
                    <label className="block text-sm font-medium">
                      {item.lessonType === "FILE" ? "Tệp" : "Các tệp"}
                      {required}
                      <input
                        className={`${control} file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-1 file:text-blue-700`}
                        type="file"
                        multiple={item.lessonType === "FOLDER"}
                        disabled={
                          locked ||
                          (item.lessonType === "FILE" && files.length > 0) ||
                          files.length >= 50
                        }
                        onChange={(e) => {
                          const list = Array.from(e.target.files ?? []);
                          e.target.value = "";
                          if (list.length)
                            void onUpload(
                              item.lessonType === "FILE"
                                ? list.slice(0, 1)
                                : list,
                            );
                        }}
                      />
                    </label>
                    <p className="text-xs text-slate-500">
                      Tệp được tải vào vùng chờ; chỉ gắn vào học liệu khi áp
                      dụng. Tệp chờ có hiệu lực 24 giờ.
                    </p>
                    {files.map((file) => (
                      <div
                        key={file.token}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-sm"
                      >
                        <span className="break-all">{file.fileName}</span>
                        <button
                          className={button}
                          disabled={locked}
                          onClick={() => void onRemoveFile(file)}
                        >
                          <Trash2 className="h-4 w-4" />
                          Gỡ
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  {(["openAt", "dueAt"] as const).map((field) => (
                    <label key={field} className="text-sm font-medium">
                      {field === "openAt" ? "Thời gian mở" : "Hạn"}
                      {required}
                      <input
                        className={control}
                        type="datetime-local"
                        required
                        value={localPlanTime(item[field])}
                        onChange={(e) =>
                          onChange({
                            [field]: e.target.value
                              ? `${e.target.value}:00+07:00`
                              : undefined,
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
                {item.kind === "ASSIGNMENT" ? (
                  <label className="block text-sm font-medium">
                    Điểm tối đa{required}
                    <input
                      className={control}
                      type="number"
                      min={0.01}
                      max={1000}
                      step={0.01}
                      value={item.maxScore ?? 10}
                      onChange={(e) =>
                        onChange({ maxScore: Number(e.target.value) })
                      }
                    />
                  </label>
                ) : (
                  <>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={item.scoringEnabled ?? true}
                        onChange={(e) =>
                          onChange({ scoringEnabled: e.target.checked })
                        }
                      />
                      Tính điểm vào sổ
                    </label>
                    <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                      Đề kiểm tra được tạo ở dạng nháp. Thêm câu hỏi và xuất
                      bản đề ngay tại trang khóa học sau khi áp dụng.
                    </p>
                  </>
                )}
              </>
            )}
            <label className="block text-sm font-medium">
              Trạng thái khi tạo{required}
              <select
                className={control}
                value={item.status}
                disabled={locked || item.kind === "QUIZ"}
                onChange={(e) =>
                  onChange({
                    status: e.target.value as TeachingPlanItem["status"],
                  })
                }
              >
                <option value="DRAFT">Nháp</option>
                <option value="PUBLISHED">Xuất bản</option>
              </select>
            </label>
            {item.status === "PUBLISHED" && (
              <p className="text-sm text-amber-800">
                Nội dung sẽ hiển thị cho học viên và gửi thông báo sau khi áp
                dụng. Bài tập vẫn tuân theo thời gian mở đã chọn.
              </p>
            )}
          </fieldset>
        </div>
        <div className="flex shrink-0 justify-end border-t border-slate-100 px-6 py-4">
          <button className={primary} disabled={locked} onClick={onClose}>
            Hoàn tất chỉnh sửa
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
