"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { ChevronDown, Sparkles } from "lucide-react";
import { requestLearning as request, type LearningQuiz as Quiz } from "./QuizLearningTools";
import LearningAiText, { openLearningSection, type LearningModule } from "./LearningAiText";

export interface LearningFinding {
  key: string;
  revision: string;
  title: string;
  affected: number;
  eligible: number;
  assessments: number;
  repeated: number;
  questions: number;
  evidenceIds: string[];
  members: { id: string; value: number }[];
  criterion: { kind: "score" | "skill" | "submission"; threshold: number };
  /** Phần lớn học viên có dữ liệu cùng gặp → xử lý ở cấp lớp, không tính vào "Cần hỗ trợ" */
  classWide?: boolean;
}

type Group = {
  id: string; title: string; action: string; quizId: string | null; createdAt: string;
  criterion: LearningFinding["criterion"] & { evidenceIds: string[]; moduleId: string };
  members: { id: string; name: string; value: number; result: number | null; status: "MET" | "BELOW" | "MISSING" | "PENDING" }[];
};

const button = "rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50";
const input = "min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const percent = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1 });
const statuses = {
  MET: { label: "Đạt mục tiêu", tone: "bg-emerald-100 text-emerald-900" },
  BELOW: { label: "Chưa đạt", tone: "bg-amber-100 text-amber-900" },
  MISSING: { label: "Chưa nộp", tone: "bg-slate-100 text-slate-700" },
  PENDING: { label: "Chờ kết quả", tone: "bg-blue-100 text-blue-900" },
};
const points = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1, signDisplay: "exceptZero" });

function FollowUpMembers({ group }: { group: Group }) {
  const submission = group.criterion.kind === "submission";
  const baselineLabel = { score: "Điểm ban đầu", skill: "Tỷ lệ đúng ban đầu", submission: "Lúc phát hiện" }[group.criterion.kind];
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full min-w-[32rem] text-left text-sm">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-700">
          <tr>
            <th scope="col" className="px-3 py-2.5">Học viên</th>
            <th scope="col" className="px-3 py-2.5">{baselineLabel}</th>
            <th scope="col" className="px-3 py-2.5">Kiểm tra lại</th>
            {!submission && <th scope="col" className="px-3 py-2.5">Thay đổi</th>}
            <th scope="col" className="px-3 py-2.5">Trạng thái</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {group.members.map((member) => {
            const status = group.quizId ? statuses[member.status] : null;
            const delta = member.result === null ? null : (member.result - member.value) * 100;
            return (
              <tr key={member.id}>
                <th scope="row" className="px-3 py-2.5 font-medium text-slate-900">{member.name}</th>
                <td className="px-3 py-2.5 tabular-nums text-slate-700">{submission ? "Chưa nộp" : percent.format(member.value)}</td>
                <td className="px-3 py-2.5 font-medium tabular-nums text-slate-900">
                  {member.result === null ? "—" : submission ? "Đã nộp" : percent.format(member.result)}
                </td>
                {!submission && <td className={`px-3 py-2.5 tabular-nums ${delta !== null && delta > 0 ? "text-emerald-800" : "text-slate-600"}`}>
                  {delta === null ? "—" : `${points.format(delta)} điểm %`}
                </td>}
                <td className="px-3 py-2.5">
                  <span className={`inline-block rounded-full px-2 py-1 text-xs font-semibold ${status?.tone ?? "bg-slate-100 text-slate-600"}`}>
                    {status?.label ?? "Chưa gắn bài"}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FollowUpComparison({ group }: { group: Group }) {
  const measured = group.members.filter(({ result }) => result !== null);
  if (!measured.length) return <p className="mt-3 text-slate-600">Đang chờ kết quả kiểm tra lại.</p>;
  const submission = group.criterion.kind === "submission";
  const paired = submission ? group.members : measured;
  const before = paired.reduce((total, row) => total + row.value, 0) / paired.length;
  const after = paired.reduce((total, row) => total + (row.result ?? 0), 0) / paired.length;
  return <figure className="mt-4 rounded-lg bg-slate-50 p-3">
    <figcaption className="font-semibold">{submission
      ? `Tỷ lệ nộp trước và sau · ${measured.length}/${group.members.length} học viên đã nộp bài kiểm tra lại`
      : `Kết quả trước và sau · ${paired.length}/${group.members.length} học viên có đủ kết quả`}</figcaption>
    <div className="mt-3 flex gap-5">
      {[{ label: "Lúc phát hiện", value: before, color: "bg-slate-400" }, { label: "Kiểm tra lại", value: after, color: "bg-blue-600" }].map(({ label, value, color }) =>
        <div key={label} className="space-y-1 text-center">
          <p className="font-semibold">{percent.format(value)}</p>
          <div className="flex h-20 items-end justify-center" aria-hidden="true">
            <span className={`w-12 rounded-t ${color}`} style={{ height: `${Math.max(0, Math.min(value, 1)) * 100}%` }} />
          </div>
          <p>{label}</p>
        </div>)}
    </div>
  </figure>;
}

export default function LearningFollowUps({ courseId, findings, limited, selected, onSelect, suggestions, evidence, modules, children, groupId }: {
  courseId: string;
  modules: LearningModule[];
  groupId?: string;
  children: ReactNode;
  evidence: Map<string, { title: string; kind: string }>;
  findings: LearningFinding[];
  limited: { key: string; title: string; evidenceIds: string[] }[];
  selected: LearningFinding | null;
  onSelect: (finding: LearningFinding | null) => void;
  suggestions: { evidenceId: string; reason: string; action: string; measure: string }[];
}) {
  const [data, setData] = useState<{ groups: Group[]; quizzes: Quiz[] } | null>(null);
  const [action, setAction] = useState("");
  const [tracking, setTracking] = useState<LearningFinding | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [activeGroup, setActiveGroup] = useState(groupId);

  useEffect(() => {
    let active = true;
    request<{ groups: Group[]; quizzes: Quiz[] }>(courseId, "follow-ups")
      .then((result) => {
        if (active) setData(result);
      }).catch((err: unknown) => { if (active) setError(err instanceof Error ? err.message : "Không tải được nhóm theo dõi."); });
    return () => { active = false; };
  }, [courseId]);

  useEffect(() => {
    if (groupId) document.getElementById("learning-follow-ups")?.scrollIntoView({ block: "start" });
  }, [groupId]);

  async function refresh() {
    setData(await request(courseId, "follow-ups"));
  }

  async function run(task: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await task(); }
    catch (err) { setError(err instanceof Error ? err.message : "Thao tác chưa hoàn tất."); }
    finally { setBusy(false); }
  }

  const quizzes = data?.quizzes ?? [];
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6">
        <h3 className="text-lg font-bold text-slate-950">Việc nên làm trước buổi tới</h3>
        <div className="mt-4 grid gap-3">
          {findings.map((finding, index) => {
            const suggestion = suggestions.find((item) => item.evidenceId === finding.key);
            const evidenceKinds = new Set(finding.evidenceIds.map((id) => evidence.get(id)?.kind));
            const scoreBasis = finding.criterion.kind === "submission" ? [] : [
              ...(evidenceKinds.has("quiz") ? ["Kiểm tra · Lượt đầu"] : []),
              ...(evidenceKinds.has("assignment") ? ["Bài tập · Điểm sổ"] : []),
            ];
            return (
              <article key={finding.key} className="space-y-3 rounded-xl border border-slate-200 p-4 text-sm">
                <div className="flex items-start gap-3">
                  <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-blue-50 font-semibold text-blue-800">{index + 1}</span>
                  <div className="min-w-0">
                    <h4 className="flex flex-wrap items-center gap-2 leading-snug font-bold text-slate-950">
                      {finding.title}
                      {finding.classWide && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">Cả lớp</span>}
                    </h4>
                    <p className="mt-1 text-xs text-slate-600">
                      {finding.affected}/{finding.eligible} học viên · {finding.assessments} hoạt động
                      {finding.repeated > 0 && ` · ${finding.repeated} gặp lại vấn đề`}
                    </p>
                    {finding.classWide && <p className="mt-1 text-xs text-slate-600">
                      Gần cả lớp cùng gặp, nên xử lý chung cho lớp (giảng lại, xem lại câu hỏi và đáp án); không tính vào số học viên cần hỗ trợ riêng.
                    </p>}
                    {scoreBasis.length > 0 && <ul aria-label="Nguồn điểm" className="mt-2 flex flex-wrap gap-1.5">
                      {scoreBasis.map((label) => <li key={label} className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">{label}</li>)}
                    </ul>}
                  </div>
                </div>
                {suggestion && <div className="space-y-1.5 rounded-lg border border-blue-100 bg-blue-50/50 px-3 py-3 text-slate-800">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <Sparkles size={15} aria-hidden="true" className="text-[#0f6cbf]" /> AI gợi ý
                  </p>
                  <p className="leading-relaxed"><LearningAiText text={suggestion.action} modules={modules} /></p>
                </div>}
                <details className="group text-xs text-slate-600">
                  <summary className="inline-flex cursor-pointer items-center gap-1 font-medium text-blue-800">
                    <ChevronDown size={14} aria-hidden="true" className="group-open:rotate-180" /> Bằng chứng và cách theo dõi
                  </summary>
                  <div className="mt-2 flex flex-wrap gap-2">
                  {!finding.evidenceIds.some((id) => evidence.has(id)) && <span className="text-slate-600">Bài dùng làm bằng chứng hiện không có trong báo cáo.</span>}
                  {finding.evidenceIds.filter((id) => evidence.has(id)).map((id) => <a key={id} href={`#evidence-${id}`}
                    className="font-semibold text-blue-800 underline" onClick={openLearningSection}>{evidence.get(id)?.title}</a>)}
                  </div>
                  {suggestion && <div className="mt-3 grid gap-2 text-sm leading-relaxed sm:grid-cols-2">
                    <div className="rounded-lg border border-slate-200 p-3">
                      <p className="mb-1 text-xs font-semibold text-slate-900">Vì sao ưu tiên</p>
                      <p><LearningAiText text={suggestion.reason} modules={modules} /></p>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <p className="mb-1 text-xs font-semibold text-slate-900">Cách theo dõi</p>
                      <p><LearningAiText text={suggestion.measure} modules={modules} /></p>
                    </div>
                  </div>}
                </details>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={button} aria-pressed={selected?.key === finding.key}
                    onClick={() => {
                      onSelect(selected?.key === finding.key ? null : finding);
                      document.getElementById("learning-member-results")?.scrollIntoView({ block: "start" });
                    }}>Xem {finding.affected} học viên</button>
                  <button type="button" disabled={busy} aria-expanded={tracking?.key === finding.key} className={button}
                    onClick={() => { setError(""); setTracking(tracking?.key === finding.key ? null : finding); setAction(suggestion?.action ?? ""); }}>
                    Theo dõi &amp; kiểm tra lại
                  </button>
                </div>
                {tracking?.key === finding.key && (
                  <form className="grid gap-2 rounded-lg border border-blue-200 bg-blue-50/40 p-3" onSubmit={(event) => {
                    event.preventDefault();
                    void run(async () => {
                      const saved = await request<{ id: string }>(courseId, "follow-ups", "POST", { key: tracking.key, revision: tracking.revision, action });
                      setActiveGroup(String(saved.id));
                      document.getElementById("learning-follow-ups")?.scrollIntoView({ block: "start" });
                      setTracking(null);
                      await refresh();
                      setNotice("Đã lưu nhóm. Bạn có thể chọn bài kiểm tra lại.");
                    });
                  }}>
                    <label className="grid gap-1 text-sm font-semibold">Việc sẽ làm
                      <textarea required rows={3} maxLength={1000} className={input} value={action} onChange={(event) => setAction(event.target.value)} />
                    </label>
                    {error && <p role="alert" className="text-red-800">{error}</p>}
                    <div className="flex flex-wrap gap-2">
                      <button className={button} disabled={busy || !action.trim()}>Bắt đầu theo dõi nhóm này</button>
                      <button className={button} type="button" disabled={busy} onClick={() => { setError(""); setTracking(null); }}>Hủy</button>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
          {findings.length === 0 && <p className="text-sm text-slate-600">Chưa có phát hiện đủ bằng chứng để ưu tiên.</p>}
        </div>
      </section>
      {children}
      <details id="learning-follow-ups" open={Boolean(activeGroup || (error && !tracking)) || undefined} className="group scroll-mt-24 space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-bold text-slate-950 [&::-webkit-details-marker]:hidden">
          Đang theo dõi
          {data && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{data.groups.length} nhóm</span>}
          <ChevronDown size={18} className="ml-auto text-slate-500 group-open:rotate-180" aria-hidden="true" />
        </summary>
        {data && data.groups.length > 0 && <div>
          <button type="button" className={button} disabled={busy} onClick={() => void run(refresh)}>Cập nhật kết quả</button>
        </div>}
        {data?.groups.length === 0 && <p className="text-sm text-slate-600">Chưa có nhóm theo dõi.</p>}
        {data?.groups.map((group) => {
          const options = quizzes.filter((item) => item.id === group.quizId || (item.moduleId === group.criterion.moduleId &&
            new Date(item.openAt) >= new Date(group.createdAt) &&
            (group.criterion.kind === "submission" || item.scoringEnabled) &&
            !group.criterion.evidenceIds.includes(`quiz-${item.id}`)));
          const target = options.find((item) => item.id === group.quizId && item.status === "DRAFT")
            ?? options.find((item) => item.status === "DRAFT");
          const editor = `/teacher/content/courses/${courseId}/lessons/new?section=${group.criterion.moduleId}&type=QUIZ&learningGroup=${group.id}`;
          const sourceIds = group.criterion.evidenceIds.filter((id) => evidence.has(id));
          const linkedQuiz = quizzes.find(({ id }) => id === group.quizId);
          const submission = group.criterion.kind === "submission";
          const resultNote = {
            score: "Điểm tính theo phần trăm điểm tối đa của từng bài.",
            skill: "Phần trăm là tỷ lệ trả lời đúng các câu thuộc kỹ năng đang theo dõi.",
            submission: "Đối chiếu tình trạng nộp bài.",
          }[group.criterion.kind];
          return (
            <details key={group.id} open={activeGroup === group.id || undefined}
              className="group/follow-up overflow-hidden rounded-xl border border-slate-200 text-sm">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 bg-slate-50 px-4 py-3 font-semibold text-slate-950 [&::-webkit-details-marker]:hidden">
                <ChevronDown size={16} className="shrink-0 text-slate-500 group-open/follow-up:rotate-180" aria-hidden="true" />
                <span className="min-w-0 flex-1 basis-48">{group.title}</span>
                <span className="rounded-full bg-white px-2 py-1 text-xs text-slate-700">{group.members.length} học viên</span>
                {!group.quizId && <span className="rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-900">Cần chọn bài kiểm tra lại</span>}
              </summary>
              <div className="space-y-4 border-t border-slate-200 p-4">
                <div className="grid gap-3 lg:grid-cols-2">
                  <section className="space-y-2 rounded-lg border border-slate-200 p-3">
                    <h4 className="font-semibold text-slate-950">Kế hoạch hỗ trợ</h4>
                    <p className="leading-relaxed text-slate-700">{group.action}</p>
                    {sourceIds.length > 0 && <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs">
                      <span className="font-medium text-slate-600">Bài dùng để lập nhóm</span>
                      {sourceIds.map((id) => <a key={id} href={`#evidence-${id}`} onClick={openLearningSection}
                        className="font-semibold text-blue-800 underline underline-offset-2">{evidence.get(id)?.title}</a>)}
                    </div>}
                  </section>
                  <section className="space-y-2 rounded-lg border border-blue-100 bg-blue-50/40 p-3">
                    <h4 className="font-semibold text-slate-950">Bài kiểm tra lại</h4>
                    {linkedQuiz && <p className="font-medium text-slate-800">{linkedQuiz.title}</p>}
                    <p className="text-sm text-slate-700">Mục tiêu · {submission ? "Nộp bài kiểm tra lại" : `Đạt từ ${percent.format(group.criterion.threshold)}`}</p>
                    {!options.length && <p className="text-sm text-slate-600">Chưa có đề phù hợp. Tạo một đề trong chủ đề này rồi quay lại để gắn vào nhóm.</p>}
                    <div className="flex flex-wrap items-center gap-2">
                      {options.length > 0 && <select aria-label="Chọn bài kiểm tra lại" className={`${input} max-w-full`}
                        value={group.quizId ?? ""} disabled={busy} onChange={(event) => {
                          const selectedQuiz = event.target.value;
                          const hasResults = group.quizId && group.members.some(({ status }) => status !== "MISSING");
                          if (hasResults && !window.confirm("Nhóm đã có kết quả với đề hiện tại. Đổi sang đề khác thì kết quả được tính lại theo đề mới. Tiếp tục?")) {
                            event.target.value = group.quizId ?? "";
                            return;
                          }
                          if (selectedQuiz) void run(async () => {
                            await request(courseId, `follow-ups/${group.id}/quiz`, "PUT", { quizId: selectedQuiz });
                            await refresh();
                          });
                        }}>
                        <option value="" disabled>Chọn bài kiểm tra lại</option>
                        {options.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                      </select>}
                      <Link className={button} href={target ? `${editor}&quizId=${target.id}` : editor}>
                        {target ? "Mở đề nháp" : "Tạo đề kiểm tra lại"}
                      </Link>
                    </div>
                  </section>
                </div>
                <section className="space-y-2">
                  <h4 className="font-semibold text-slate-950">Kết quả của nhóm</h4>
                  <p className="text-xs text-slate-600">
                    {resultNote}
                    {" "}Bài kiểm tra lại mở theo quyền của đề.
                  </p>
                  {group.quizId && <ul aria-label="Tổng hợp trạng thái" className="flex flex-wrap gap-2">
                    {Object.entries(statuses).map(([key, { label, tone }]) => {
                      const count = group.members.filter(({ status }) => status === key).length;
                      return count > 0 && <li key={key} className={`rounded-full px-2 py-1 text-xs font-semibold ${tone}`}>{count} {label.toLocaleLowerCase("vi")}</li>;
                    })}
                  </ul>}
                  <FollowUpMembers group={group} />
                  {group.quizId && <FollowUpComparison group={group} />}
                </section>
              </div>
            </details>
          );
        })}
        {error && !tracking && <p role="alert" className="text-sm text-red-800">{error}</p>}
        {notice && <p role="status" className="text-sm text-blue-800">{notice}</p>}
      </details>
      {limited.length > 0 && <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
        <summary className="cursor-pointer font-semibold">Chưa đủ dữ liệu để kết luận</summary>
        <ul className="mt-2 list-inside list-disc text-slate-600">{limited.map(({ key, title }) => <li key={key}>{title} · Chưa có đủ câu hỏi cùng kỹ năng trong đề.</li>)}</ul>
      </details>}
    </div>
  );
}
