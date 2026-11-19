"use client";

import { useEffect, useId, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { apiFetchRaw } from "@/lib/api/http-client";
import { createQuestionBankQuestion } from "@/lib/api/quiz-api";

export type LearningQuiz = { id: string; title: string; status: string; moduleId: string; openAt: string; scoringEnabled: boolean; questions: { id: string; content: string; skill?: string }[] };
type Draft = {
  content: string;
  explanation: string;
  kind: "SINGLE" | "MULTIPLE";
  skill?: string;
  /** Mục tiêu học tập của câu gốc — câu mới đo cùng mục tiêu */
  objectiveId?: string | null;
  choices: { content: string; isCorrect: boolean }[];
};
const button = "inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50";
/** Nút gọi AI: cùng kiểu với mọi nút AI khác trong hệ thống */
const aiButton = "inline-flex items-center gap-1.5 rounded-lg bg-[#0f6cbf] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0c599e] disabled:opacity-50";
const input = "min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";

export async function requestLearning<T>(courseId: string, path: string, method: "GET" | "POST" | "PUT" = "GET", body?: object) {
  const response = await apiFetchRaw(`/courses/${courseId}/learning-analysis/${path}`, {
    method, body: body ? JSON.stringify(body) : undefined, cache: "no-store", skipAuthRedirect: true,
  });
  const result: { data: T } = await response.json();
  return result.data;
}

export function QuizSkill({ courseId, questionId, skill, catalog, onSaved }: {
  courseId: string;
  questionId: string;
  skill?: string;
  catalog: string[];
  onSaved: (name: string) => void;
}) {
  const list = useId();
  const [label, setLabel] = useState(skill ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function apply(suggest: boolean) {
    setBusy(true);
    setMessage("");
    try {
      if (suggest) {
        setLabel((await requestLearning<{ name: string }>(courseId, `questions/${questionId}/suggest-skill`, "POST")).name);
      } else {
        const name = label.trim();
        await requestLearning(courseId, `questions/${questionId}/skill`, "PUT", { name });
        onSaved(name);
        setMessage("Đã lưu kỹ năng.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Thao tác chưa hoàn tất.");
    } finally {
      setBusy(false);
    }
  }

  return <details className="mt-3 text-sm">
    <summary className="cursor-pointer font-medium text-blue-800">{skill ? `Kỹ năng · ${skill}` : "Gắn kỹ năng"}</summary>
    <div className="mt-2 flex flex-wrap gap-2">
      <input className={input} aria-label="Tên kỹ năng" placeholder="Chọn hoặc nhập tên kỹ năng"
        list={list} maxLength={120} value={label} onChange={(event) => setLabel(event.target.value)} />
      <datalist id={list}>{catalog.map((name) => <option key={name} value={name} />)}</datalist>
      <button type="button" className={aiButton} disabled={busy} onClick={() => void apply(true)}>
        <Sparkles className="h-4 w-4" aria-hidden /> Gợi ý kỹ năng
      </button>
      <button type="button" className={button} disabled={busy || !label.trim()} onClick={() => void apply(false)}>Lưu kỹ năng</button>
    </div>
    {message && <p role="status" className="mt-2">{message}</p>}
  </details>;
}

export function QuizMeasurementDraft({ courseId, quizId, groupId, onSaved }: {
  courseId: string;
  quizId?: string;
  groupId: string;
  onSaved: (question: Awaited<ReturnType<typeof createQuestionBankQuestion>>) => void;
}) {
  const [sourceQuizzes, setSourceQuizzes] = useState<LearningQuiz[]>([]);
  const [source, setSource] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    requestLearning<{ groups: { id: string; criterion: { evidenceIds: string[] } }[]; quizzes: LearningQuiz[] }>(courseId, "follow-ups")
      .then(({ groups, quizzes }) => {
        if (!active) return;
        const ids = groups.find(({ id }) => id === groupId)?.criterion.evidenceIds ?? [];
        setSourceQuizzes(quizzes.filter((quiz) => quiz.id !== quizId && ids.includes(`quiz-${quiz.id}`)));
      })
      .catch((err: unknown) => { if (active) setError(err instanceof Error ? err.message : "Không tải được câu nguồn."); });
    return () => { active = false; };
  }, [courseId, groupId, quizId]);

  async function run(task: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await task(); }
    catch (err) { setError(err instanceof Error ? err.message : "Thao tác chưa hoàn tất."); }
    finally { setBusy(false); }
  }

  return <details className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-4 text-sm">
    <summary className="cursor-pointer font-semibold">Gợi ý câu hỏi kiểm tra lại</summary>
    <div className="mt-3 grid gap-2">
      {!sourceQuizzes.length && <p>Nhóm này chưa có bài kiểm tra nguồn.</p>}
      <select className={input} aria-label="Câu hỏi nguồn" value={source} disabled={busy}
        onChange={(event) => { setSource(event.target.value); setDraft(null); setNotice(""); }}>
        <option value="">Chọn câu nguồn từ bài kiểm tra</option>
        {sourceQuizzes.map((quiz) => <optgroup key={quiz.id} label={quiz.title}>
          {quiz.questions.map((question) => <option key={question.id} value={question.id}>{question.content}</option>)}
        </optgroup>)}
      </select>
      <button type="button" className={button} disabled={busy || !source} onClick={() => void run(async () => {
        setDraft(await requestLearning<Draft>(courseId, `questions/${source}/measurement-draft`, "POST"));
      })}>{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}{busy ? "Đang soạn câu hỏi…" : "Gợi ý câu hỏi bằng AI"}</button>
      {draft && <div className="grid gap-2">
        <label className="grid gap-1">Nội dung câu hỏi
          <textarea className={input} value={draft.content} onChange={(event) => setDraft({ ...draft, content: event.target.value })} />
        </label>
        {draft.choices.map((choice, index) => <div key={index} className="flex items-center gap-2">
          <input type={draft.kind === "SINGLE" ? "radio" : "checkbox"} name="measurement-answer"
            aria-label={`Đáp án ${index + 1} đúng`} checked={choice.isCorrect} onChange={(event) => setDraft({
              ...draft, choices: draft.choices.map((item, position) => ({
                ...item, isCorrect: position === index ? event.target.checked : draft.kind === "MULTIPLE" && item.isCorrect,
              })),
            })} />
          <input className={`${input} flex-1`} aria-label={`Đáp án ${index + 1}`} value={choice.content}
            onChange={(event) => setDraft({ ...draft, choices: draft.choices.map((item, position) =>
              position === index ? { ...item, content: event.target.value } : item) })} />
        </div>)}
        <label className="grid gap-1">Lời giải (học viên đọc khi xem lại bài)
          <textarea className={input} value={draft.explanation} maxLength={1500}
            onChange={(event) => setDraft({ ...draft, explanation: event.target.value })} />
        </label>
        {draft.skill && <p>Kỹ năng cần kiểm tra · {draft.skill}</p>}
        <button type="button" className={button}
          disabled={busy || !draft.content.trim() || draft.choices.some(({ content }) => !content.trim()) || !draft.choices.some(({ isCorrect }) => isCorrect)}
          onClick={() => void run(async () => {
            const question = await createQuestionBankQuestion({
              content: draft.content,
              questionType: draft.kind,
              choices: draft.choices,
              ...(draft.explanation.trim() ? { explanation: draft.explanation.trim() } : {}),
              ...(draft.objectiveId ? { objectiveId: draft.objectiveId } : {}),
            });
            onSaved(question);
            setDraft(null);
            setNotice("Đã lưu vào ngân hàng. Chọn câu vừa lưu để thêm vào đề.");
          })}>Duyệt và lưu vào ngân hàng</button>
      </div>}
    </div>
    {error && <p role="alert" className="text-red-800">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </details>;
}
