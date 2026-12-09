/**
 * ĐÁNH GIÁ CHẤT LƯỢNG AI VỚI MODEL THẬT — chạy bằng tay khi đổi prompt hoặc đổi model:
 *
 *   npm run ai:eval                  chạy toàn bộ bộ bài mẫu
 *   npm run ai:eval -- --only=lich-su  chỉ chạy một bài
 *
 * Test tự động (vitest) chứng minh CƠ CHẾ đúng; script này đo NỘI DUNG model sinh ra trên một bộ bài học mẫu
 * tiếng Việt thuộc nhiều môn, theo đúng prompt + bộ kiểm tra đầu ra của hệ thống. Kết quả lưu vào
 * eval/results/<thời điểm>.json kèm promptVersion và model để so sánh giữa các lần đổi.
 *
 * NC-D3 — chạy định kỳ trong CI (.github/workflows/ai-eval.yml): kết quả ghi vào eval/results/<ngày>-<phiên bản lời nhắc>.json
 * kèm điểm tổng (0–100), rồi so với lần chạy đầy đủ gần nhất trong thư mục đó. Điểm giảm quá AI_EVAL_MAX_DROP điểm
 * (mặc định 5) → báo suy giảm và thoát với mã 2; có bài không đạt → mã 1.
 *
 * Không dùng cơ sở dữ liệu, không tính vào hạn mức người dùng; mỗi lần chạy tốn khoảng 2 lượt gọi cho mỗi bài
 * trong hạn mức miễn phí của khóa API (đọc AI_API_KEY / AI_MODEL / AI_FALLBACK_MODELS từ .env, không in khóa ra).
 * Tiêu chí tự động chỉ là sàng lọc — "đáp án có thật sự đúng không" vẫn cần người đọc lại (xem trường `sample`).
 */
import 'dotenv/config';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAiConfig } from '../src/config/ai.config.js';
import type { AiOperation } from '../src/modules/ai/ai.types.js';
import { GeminiAiProvider } from '../src/modules/ai/providers/gemini-ai.provider.js';
import {
  generateQuestionsOperation, questionKey, PROMPT_VERSION as QUESTIONS_PROMPT_VERSION, type GeneratedQuestion,
} from '../src/modules/question-bank/ai/generate-questions.operation.js';
import { BLOOM_LEVELS, objectiveKey, suggestObjectivesOperation } from '../src/modules/learning-content/objectives/learning-objective.operation.js';

interface GoldenLesson {
  id: string;
  subject: string;
  title: string;
  content: string;
  /** Các ý chính mà câu hỏi tốt nên bao quát — dùng đo độ phủ */
  keyIdeas: string[];
}

const LESSONS: GoldenLesson[] = [
  {
    id: 'lap-trinh',
    subject: 'Lập trình Web',
    title: 'Mảng và các phương thức xử lý mảng trong JavaScript',
    content:
      'Mảng lưu một danh sách có thứ tự, chỉ số bắt đầu từ 0, thuộc tính length cho biết số phần tử. Phương thức push thêm phần tử vào cuối mảng và làm thay đổi chính mảng đó; pop lấy phần tử cuối ra. ' +
      'Phương thức map tạo một mảng mới cùng độ dài, mỗi phần tử là kết quả biến đổi phần tử tương ứng, mảng gốc không đổi. filter tạo mảng mới gồm các phần tử thỏa điều kiện. ' +
      'find trả về phần tử đầu tiên thỏa điều kiện hoặc undefined nếu không có. reduce gộp cả mảng thành một giá trị, ví dụ tính tổng. map, filter và find không sửa mảng gốc nên có thể nối chuỗi với nhau.',
    keyIdeas: ['chỉ số', 'push', 'map', 'filter', 'find', 'reduce'],
  },
  {
    id: 'lich-su',
    subject: 'Lịch sử',
    title: 'Chiến thắng Điện Biên Phủ năm 1954',
    content:
      'Chiến dịch Điện Biên Phủ diễn ra từ ngày 13 tháng 3 đến ngày 7 tháng 5 năm 1954, do Đại tướng Võ Nguyên Giáp chỉ huy. Thực dân Pháp xây dựng Điện Biên Phủ thành tập đoàn cứ điểm mạnh nhất Đông Dương với 49 cứ điểm chia thành ba phân khu. ' +
      'Ban đầu ta dự định đánh nhanh thắng nhanh, sau đó chuyển sang phương châm đánh chắc tiến chắc vì địch đã tăng cường lực lượng. Chiến dịch chia làm ba đợt tấn công; đợt cuối kết thúc khi tướng De Castries và toàn bộ Bộ chỉ huy tập đoàn cứ điểm bị bắt sống chiều ngày 7 tháng 5. ' +
      'Chiến thắng Điện Biên Phủ buộc Pháp ký Hiệp định Giơnevơ ngày 21 tháng 7 năm 1954, chấm dứt chiến tranh ở Đông Dương; miền Bắc được hoàn toàn giải phóng.',
    keyIdeas: ['13 tháng 3', 'Võ Nguyên Giáp', 'tập đoàn cứ điểm', 'đánh chắc tiến chắc', 'Giơnevơ'],
  },
  {
    id: 'sinh-hoc',
    subject: 'Sinh học',
    title: 'Quang hợp ở thực vật',
    content:
      'Quang hợp là quá trình thực vật sử dụng năng lượng ánh sáng để tổng hợp chất hữu cơ từ khí cacbon điôxit và nước, đồng thời giải phóng khí ôxi. Quá trình diễn ra chủ yếu ở lục lạp, nơi chứa sắc tố diệp lục hấp thụ ánh sáng. ' +
      'Quang hợp gồm hai pha: pha sáng diễn ra ở màng tilacôit, chuyển năng lượng ánh sáng thành năng lượng hóa học trong ATP và NADPH, ôxi được giải phóng từ quá trình quang phân li nước; ' +
      'pha tối (chu trình Canvin) diễn ra ở chất nền strôma, dùng ATP và NADPH để cố định CO2 thành đường. Cường độ ánh sáng, nồng độ CO2 và nhiệt độ đều ảnh hưởng tới cường độ quang hợp.',
    keyIdeas: ['lục lạp', 'pha sáng', 'quang phân li nước', 'Canvin', 'ATP'],
  },
  {
    id: 'toan',
    subject: 'Toán',
    title: 'Định lý Pythagore',
    content:
      'Định lý Pythagore phát biểu: trong một tam giác vuông, bình phương độ dài cạnh huyền bằng tổng bình phương độ dài hai cạnh góc vuông, tức là c² = a² + b², trong đó c là cạnh huyền — cạnh đối diện góc vuông và là cạnh dài nhất. ' +
      'Ví dụ tam giác vuông có hai cạnh góc vuông 3 cm và 4 cm thì cạnh huyền dài 5 cm. Định lý đảo cũng đúng: nếu một tam giác có bình phương một cạnh bằng tổng bình phương hai cạnh còn lại thì tam giác đó là tam giác vuông. ' +
      'Định lý dùng để tính độ dài một cạnh khi biết hai cạnh kia, và để kiểm tra một tam giác có vuông hay không. Bộ ba số nguyên thỏa mãn định lý như (3, 4, 5) hay (5, 12, 13) gọi là bộ ba Pythagore.',
    keyIdeas: ['cạnh huyền', 'c² = a² + b²', 'định lý đảo', 'bộ ba Pythagore'],
  },
];

const config = readAiConfig(process.env);
if (config.provider !== 'gemini') {
  console.error('Cần AI_PROVIDER=gemini và AI_API_KEY trong .env để đánh giá với model thật.');
  process.exit(1);
}
const provider = new GeminiAiProvider(config.apiKey);

/** Gọi model theo đúng prompt + schema + bộ kiểm tra của thao tác, thử lần lượt các model trong chuỗi */
async function run<TIn, TOut>(operation: AiOperation<TIn, TOut>, input: TIn) {
  operation.validateInput(input);
  const prompt = operation.render(input);
  const errors: string[] = [];
  for (const model of config.models) {
    const started = Date.now();
    try {
      const result = await provider.generate({
        prompt: { system: prompt.system, user: prompt.user },
        outputSchema: prompt.outputSchema ?? operation.outputSchema,
        model,
        maxOutputTokens: config.maxOutputTokens,
        temperature: operation.temperature,
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      return { model, ms: Date.now() - started, tokens: result.usage, data: operation.validateOutput(JSON.parse(result.text)), errors };
    } catch (error) {
      errors.push(`${model}: ${(error as Error).message.slice(0, 60)}`);
    }
  }
  return { model: null, ms: 0, tokens: undefined, data: null, errors };
}

const normalize = (value: string) => value.normalize('NFC').toLocaleLowerCase('vi');
/** Đáp án đúng "bám bài": phần lớn các từ của đáp án có trong nội dung bài */
function grounded(question: GeneratedQuestion, content: string) {
  const text = normalize(content);
  return question.choices
    .filter((c) => c.isCorrect)
    .every((c) => {
      const words = normalize(c.content).split(/[^\p{L}\p{N}²]+/u).filter((w) => w.length > 1);
      return !words.length || words.filter((w) => text.includes(w)).length / words.length >= 0.6;
    });
}

const only = process.argv.find((arg) => arg.startsWith('--only='))?.slice(7);
const report: Record<string, unknown>[] = [];
let failures = 0;

for (const lesson of LESSONS.filter((l) => !only || l.id === only)) {
  // ---- Sinh 5 câu hỏi (kết hợp một / nhiều đáp án) ----
  const questionsOp = generateQuestionsOperation('MIXED', 5);
  const q = await run(questionsOp, { lessonTitle: lesson.title, content: lesson.content, count: 5, mode: 'MIXED', existing: [] });
  const questions = q.data?.questions ?? [];
  const covered = lesson.keyIdeas.filter((idea) =>
    questions.some((item) => normalize([item.content, ...item.choices.map((c) => c.content), item.explanation].join(' ')).includes(normalize(idea))),
  );
  const questionMetrics = {
    model: q.model,
    ms: q.ms,
    valid: questions.length,
    requested: 5,
    discardedByValidator: q.data?.discarded ?? null,
    duplicates: questions.length - new Set(questions.map((item) => questionKey(item.content))).size,
    withExplanation: questions.filter((item) => item.explanation.length >= 20).length,
    multipleAnswer: questions.filter((item) => item.questionType === 'MULTIPLE').length,
    groundedAnswers: questions.filter((item) => grounded(item, lesson.content)).length,
    keyIdeaCoverage: `${covered.length}/${lesson.keyIdeas.length}`,
    sample: questions.slice(0, 2).map((item) => ({
      question: item.content,
      correct: item.choices.filter((c) => c.isCorrect).map((c) => c.content),
      explanation: item.explanation,
    })),
    errors: q.errors,
  };

  // ---- Gợi ý mục tiêu học tập ----
  const o = await run(suggestObjectivesOperation, {
    courseName: lesson.subject,
    moduleTitle: lesson.title,
    lessons: [{ title: lesson.title, excerpt: lesson.content.slice(0, 600) }],
    existing: [],
  });
  const objectives = o.data ?? [];
  const objectiveMetrics = {
    model: o.model,
    ms: o.ms,
    count: objectives.length,
    distinctBloomLevels: new Set(objectives.map((item) => item.bloomLevel)).size,
    allLevelsValid: objectives.every((item) => BLOOM_LEVELS.includes(item.bloomLevel)),
    duplicates: objectives.length - new Set(objectives.map((item) => objectiveKey(item.content))).size,
    sample: objectives.map((item) => `[${item.bloomLevel}] ${item.content}`),
    errors: o.errors,
  };

  const passed =
    questionMetrics.valid >= 4 &&
    questionMetrics.duplicates === 0 &&
    questionMetrics.withExplanation === questionMetrics.valid &&
    questionMetrics.groundedAnswers >= questionMetrics.valid - 1 &&
    objectiveMetrics.count >= 3 &&
    objectiveMetrics.distinctBloomLevels >= 2;
  if (!passed) failures++;
  const score = lessonScore(questionMetrics, covered.length / lesson.keyIdeas.length, objectiveMetrics);

  console.log(
    `${passed ? '✅' : '❌'} ${lesson.subject.padEnd(13)} câu hỏi ${questionMetrics.valid}/5 · bám bài ${questionMetrics.groundedAnswers} · phủ ý ${questionMetrics.keyIdeaCoverage} · ` +
      `có giải thích ${questionMetrics.withExplanation} · ${q.ms}ms | mục tiêu ${objectiveMetrics.count} (${objectiveMetrics.distinctBloomLevels} mức Bloom) · ${o.ms}ms · điểm ${score}`,
  );
  report.push({ lesson: lesson.id, subject: lesson.subject, passed, score, questions: questionMetrics, objectives: objectiveMetrics });
}

// ---- NC-D3: lưu kết quả theo phiên bản lời nhắc và so với lần chạy đầy đủ gần nhất ----
const promptVersions = { questions: QUESTIONS_PROMPT_VERSION, objectives: suggestObjectivesOperation.promptVersion };
const versionTag = Object.values(promptVersions).join('+').replace(/[^a-zA-Z0-9._+-]/g, '_');
const ranAt = new Date().toISOString();
const score = report.length ? round(report.reduce((sum, item) => sum + (item.score as number), 0) / report.length) : 0;
const outDir = join(dirname(fileURLToPath(import.meta.url)), 'results');
mkdirSync(outDir, { recursive: true });

interface StoredRun {
  ranAt: string;
  score?: number;
  only?: string | null;
  passed: number;
  total: number;
  promptVersions?: Record<string, string>;
  models?: string[];
  lessons?: { lesson: string; score?: number }[];
}
/** Lần chạy đầy đủ gần nhất (bỏ qua lần chạy một bài `--only`); tệp cũ chưa có điểm → quy từ tỉ lệ bài đạt */
function previousRun(): (StoredRun & { file: string }) | null {
  let latest: (StoredRun & { file: string }) | null = null;
  for (const name of readdirSync(outDir).filter((item) => item.endsWith('.json'))) {
    try {
      const run = JSON.parse(readFileSync(join(outDir, name), 'utf8')) as StoredRun;
      if (run.only || typeof run.ranAt !== 'string' || !(run.total > 0)) continue;
      if (!latest || run.ranAt > latest.ranAt) latest = { ...run, file: name };
    } catch { /* tệp hỏng: bỏ qua */ }
  }
  return latest;
}
const previous = only ? null : previousRun();

const file = join(outDir, `${ranAt.slice(0, 10)}-${versionTag}${only ? `-only-${only.replace(/[^a-z0-9-]/gi, '_')}` : ''}.json`);
writeFileSync(
  file,
  JSON.stringify(
    {
      ranAt,
      models: config.models,
      promptVersions,
      only: only ?? null,
      score,
      passed: report.length - failures,
      total: report.length,
      previous: previous ? { file: previous.file, ranAt: previous.ranAt, score: previousScore(previous) } : null,
      lessons: report,
    },
    null,
    2,
  ),
);
console.log(`\n${report.length - failures}/${report.length} bài đạt · điểm ${score}/100 · chi tiết: ${file}`);
process.exitCode = failures ? 1 : 0;

if (previous) {
  const maxDrop = Number(process.env.AI_EVAL_MAX_DROP ?? 5);
  const limit = Number.isFinite(maxDrop) && maxDrop >= 0 ? maxDrop : 5;
  const before = previousScore(previous);
  const drop = round(before - score);
  const changed = JSON.stringify(previous.promptVersions ?? {}) !== JSON.stringify(promptVersions) ? ' (đổi phiên bản lời nhắc)' : '';
  console.log(`So với ${previous.file}${changed}: ${before} → ${score} (${drop > 0 ? `-${drop}` : `+${round(-drop)}`} điểm)`);
  for (const item of report) {
    const old = previous.lessons?.find((entry) => entry.lesson === item.lesson)?.score;
    if (typeof old === 'number' && old - (item.score as number) > limit) {
      console.log(`  ↓ ${item.subject}: ${old} → ${item.score as number}`);
    }
  }
  if (drop > limit) {
    console.error(`SUY GIẢM CHẤT LƯỢNG: điểm giảm ${drop} điểm, vượt ngưỡng AI_EVAL_MAX_DROP=${limit}.`);
    process.exitCode = 2;
  }
} else if (!only) {
  console.log('Chưa có lần chạy trước để so sánh — lần này làm mốc.');
}

function round(value: number) {
  return Math.round(value * 10) / 10;
}

function previousScore(run: StoredRun) {
  return typeof run.score === 'number' ? run.score : round((run.passed / run.total) * 100);
}

/**
 * Điểm một bài (0–100): trung bình các tiêu chí sàng lọc — đủ số câu hợp lệ, không trùng, có giải thích, đáp án bám bài,
 * độ phủ ý chính; mục tiêu đủ số lượng, nhiều mức Bloom, mức hợp lệ, không trùng. Dùng để thấy xu hướng giữa các lần chạy.
 */
function lessonScore(
  q: { valid: number; requested: number; duplicates: number; withExplanation: number; groundedAnswers: number },
  coverage: number,
  o: { count: number; distinctBloomLevels: number; allLevelsValid: boolean; duplicates: number },
) {
  const ratio = (part: number, whole: number) => (whole > 0 ? Math.min(1, part / whole) : 0);
  const parts = [
    ratio(q.valid, q.requested),
    q.valid > 0 && q.duplicates === 0 ? 1 : 0,
    ratio(q.withExplanation, q.valid),
    ratio(q.groundedAnswers, q.valid),
    coverage,
    ratio(o.count, 3),
    ratio(o.distinctBloomLevels, 2),
    o.count > 0 && o.allLevelsValid ? 1 : 0,
    o.count > 0 && o.duplicates === 0 ? 1 : 0,
  ];
  return round((parts.reduce((sum, value) => sum + value, 0) / parts.length) * 100);
}
