import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../generated/prisma/client.js';
import {
  ActivityStatus,
  CourseStatus,
  EnrollmentStatus,
  GradeAggregation,
  GradeCategory,
  GradingMethod,
  UserRole,
} from '../../generated/prisma/enums.js';
import { formatDecimal } from './gradebook-calculator.js';
import { GradebookService, MIN_GRADED_FOR_CLASS_AVERAGE } from './gradebook.service.js';
import { CacheService } from '../../common/redis/cache.service.js';

/**
 * NC-A2: điểm của học viên tính bằng truy vấn riêng cho học viên đó phải GIỐNG HỆT cách cũ
 * (tính cả ma trận lớp ở chế độ học viên rồi lấy dòng của mình). Spec chạy cả hai cách trên cùng một bộ dữ liệu
 * trong bộ nhớ: điểm ẩn (công bố thủ công), thiếu điểm quá hạn, hạn riêng, missingAsZero, hai cách gộp điểm,
 * ngưỡng công bố trung bình lớp.
 */

const NOW = new Date('2026-11-30T10:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const D = (v: number | string) => new Prisma.Decimal(v);
const courseId = 1n;

type Row = Record<string, unknown>;

function buildData() {
  const students = Array.from({ length: 7 }, (_, i) => ({
    id: BigInt(50 + i),
    fullName: `Học viên ${String.fromCharCode(65 + i)}`,
    email: `hv${i}@x.vn`,
    avatarUrl: null,
  }));
  const module = (orderIndex: number) => ({ orderIndex });
  const assignment = (id: number, extra: Row = {}) => ({
    id: BigInt(id),
    title: `Bài tập ${id}`,
    status: ActivityStatus.PUBLISHED,
    dueAt: new Date(NOW.getTime() - DAY),
    orderIndex: id,
    manualGradeRelease: false,
    gradesReleasedAt: null,
    deletedAt: null,
    module: module(1),
    ...extra,
  });
  const quiz = (id: number, extra: Row = {}) => ({
    id: BigInt(id),
    title: `Đề ${id}`,
    status: ActivityStatus.CLOSED,
    dueAt: new Date(NOW.getTime() - 2 * DAY),
    orderIndex: id,
    deletedAt: null,
    module: module(2),
    ...extra,
  });
  const gradeItems = [
    // Bài tập đã quá hạn, công bố bình thường
    { id: 101n, courseId, category: GradeCategory.ASSIGNMENT, maxScore: D(10), createdAt: new Date(1), assignment: assignment(11), quiz: null },
    // Bài tập công bố điểm thủ công, chưa công bố → học viên không thấy
    {
      id: 102n,
      courseId,
      category: GradeCategory.ASSIGNMENT,
      maxScore: D(20),
      createdAt: new Date(2),
      assignment: assignment(12, { manualGradeRelease: true }),
      quiz: null,
    },
    // Bài tập còn hạn
    {
      id: 103n,
      courseId,
      category: GradeCategory.ASSIGNMENT,
      maxScore: D(5),
      createdAt: new Date(3),
      assignment: assignment(13, { dueAt: new Date(NOW.getTime() + DAY) }),
      quiz: null,
    },
    // Đề đã đóng
    { id: 201n, courseId, category: GradeCategory.QUIZ, maxScore: D(8), createdAt: new Date(4), assignment: null, quiz: quiz(21) },
    // Đề quá hạn nhưng học viên 51 được gia hạn
    {
      id: 202n,
      courseId,
      category: GradeCategory.QUIZ,
      maxScore: D(4),
      createdAt: new Date(5),
      assignment: null,
      quiz: quiz(22, { status: ActivityStatus.PUBLISHED }),
    },
    // Bản nháp → không phải cột sổ điểm
    {
      id: 301n,
      courseId,
      category: GradeCategory.ASSIGNMENT,
      maxScore: D(10),
      createdAt: new Date(6),
      assignment: assignment(31, { status: ActivityStatus.DRAFT }),
      quiz: null,
    },
  ];
  const grade = (itemId: bigint, studentId: bigint, score: string, method: GradingMethod = GradingMethod.MANUAL) => ({
    id: itemId * 1000n + studentId,
    gradeItemId: itemId,
    studentId,
    score: D(score),
    feedback: `<p>Nhận xét ${itemId}-${studentId}</p>`,
    gradingMethod: method,
    gradedAt: new Date(NOW.getTime() - 3 * DAY),
    gradedBy: 10n,
    grader: { fullName: 'Giáo viên' },
  });
  const grades = [
    ...students.slice(0, 6).map((s, i) => grade(101n, s.id, String(5 + i * 0.75))),
    ...students.slice(0, 6).map((s, i) => grade(102n, s.id, String(10 + i))),
    grade(103n, 50n, '4.5'),
    ...students.slice(0, 5).map((s, i) => grade(201n, s.id, String(3 + i * 1.25), GradingMethod.AUTO)),
    grade(202n, 52n, '2.5', GradingMethod.AUTO),
    grade(301n, 50n, '9'),
  ];
  const histories = grades.flatMap((g) => [
    { id: g.id * 10n, gradeItemId: g.gradeItemId, studentId: g.studentId, oldScore: null, newScore: g.score, changedAt: new Date(1000) },
    { id: g.id * 10n + 1n, gradeItemId: g.gradeItemId, studentId: g.studentId, oldScore: g.score, newScore: g.score, changedAt: new Date(2000) },
  ]);
  const quizOverrides = [{ studentId: 51n, dueAt: new Date(NOW.getTime() + 3 * DAY), gradeItemId: 202n }];
  const assignmentOverrides = [{ studentId: 56n, dueAt: new Date(NOW.getTime() + DAY), gradeItemId: 101n }];
  /** Bài nộp chưa chấm (mặc định không có — từng ca kiểm tra tự thêm) */
  const submissions: Array<{ studentId: bigint; assignmentId: bigint }> = [];
  /** Lượt làm đề chưa có điểm sổ (mặc định không có — từng ca kiểm tra tự thêm) */
  const attempts: Array<{ studentId: bigint; quizId: bigint }> = [];
  return { students, gradeItems, grades, histories, quizOverrides, assignmentOverrides, submissions, attempts };
}

/** Prisma giả trong bộ nhớ — chỉ hiểu đúng các điều kiện mà GradebookService dùng */
function fakePrisma(data: ReturnType<typeof buildData>, config: Row | null) {
  const inList = (cond: unknown, value: bigint) =>
    cond === undefined ||
    (typeof cond === 'bigint' ? cond === value : ((cond as { in: bigint[] }).in ?? []).some((v) => v === value));
  const overrideRows = (rows: Array<{ studentId: bigint; dueAt: Date; gradeItemId: bigint }>, rel: 'assignment' | 'quiz') =>
    vi.fn(async ({ where }: { where: Row }) =>
      rows
        .filter((o) => inList(where.studentId as never, o.studentId))
        .filter((o) =>
          inList(((where[rel] as Row).gradeItem as Row).id as never, o.gradeItemId),
        )
        .map((o) => ({ studentId: o.studentId, dueAt: o.dueAt, [rel]: { gradeItem: { id: o.gradeItemId } } })),
    );
  return {
    gradeConfig: { findUnique: vi.fn(async () => config) },
    enrollment: {
      findUnique: vi.fn(async ({ where }: { where: { uk_enrollments_course_student: { studentId: bigint } } }) =>
        data.students.some((s) => s.id === where.uk_enrollments_course_student.studentId)
          ? {
              status: EnrollmentStatus.ACTIVE,
              course: { id: courseId, name: 'Web', courseCode: 'WEB', status: CourseStatus.ACTIVE, owner: { fullName: 'GV' } },
            }
          : null,
      ),
      findMany: vi.fn(async () =>
        [...data.students]
          .sort((a, b) => a.fullName.localeCompare(b.fullName))
          .map((student) => ({ joinedAt: new Date(0), student })),
      ),
    },
    gradeItem: {
      findMany: vi.fn(async (_args?: unknown) =>
        data.gradeItems.filter((gi) => !(gi.assignment ?? gi.quiz)?.deletedAt),
      ),
    },
    grade: {
      findMany: vi.fn(async ({ where }: { where: Row }) =>
        data.grades.filter(
          (g) => inList(where.studentId as never, g.studentId) && inList(where.gradeItemId as never, g.gradeItemId),
        ),
      ),
    },
    gradeHistory: {
      findMany: vi.fn(async ({ where }: { where: Row }) =>
        data.histories
          .filter((h) => inList(where.studentId as never, h.studentId) && inList(where.gradeItemId as never, h.gradeItemId))
          .sort((a, b) => b.changedAt.getTime() - a.changedAt.getTime() || Number(b.id - a.id)),
      ),
    },
    submission: {
      findMany: vi.fn(async ({ where }: { where: Row }) =>
        data.submissions
          .filter((x) => inList(where.studentId as never, x.studentId) && inList(where.assignmentId as never, x.assignmentId))
          .map((x) => ({ assignmentId: x.assignmentId, studentId: x.studentId })),
      ),
    },
    quizAttempt: {
      findMany: vi.fn(async ({ where }: { where: Row }) =>
        data.attempts
          .filter((x) => inList(where.studentId as never, x.studentId) && inList(where.quizId as never, x.quizId))
          .map((x) => ({ quizId: x.quizId, studentId: x.studentId })),
      ),
    },
    assignmentOverride: { findMany: overrideRows(data.assignmentOverrides, 'assignment') },
    quizOverride: { findMany: overrideRows(data.quizOverrides, 'quiz') },
  };
}

/** Bản sao nguyên văn cách tính CŨ (trước NC-A2): ma trận cả lớp ở chế độ học viên → lấy dòng của mình */
async function legacyMyCourseGrades(service: GradebookService, prisma: ReturnType<typeof fakePrisma>, studentId: bigint) {
  const svc = service as unknown as {
    computeMatrix: (id: bigint, o: { studentView: boolean }) => Promise<{
      matrix: import('./gradebook-calculator.js').CalculatedMatrix;
      config: { assignmentWeight: string; quizWeight: string; missingAsZero: boolean; aggregation: GradeAggregation };
      hiddenItemIds: Set<string>;
      dueOverrides: Map<string, Date>;
    }>;
    formatCell: (g: unknown, max: Prisma.Decimal, c: GradeCategory) => unknown;
    formatStudentHistory: (h: unknown[]) => unknown;
  };
  const course = { id: courseId, name: 'Web', status: CourseStatus.ACTIVE, owner: { fullName: 'GV' } };
  const { matrix, config, hiddenItemIds, dueOverrides } = await svc.computeMatrix(courseId, { studentView: true });
  const myId = studentId.toString();
  const myRow = matrix.rows.find((r) => r.student.id === myId) ?? null;
  const itemIds = matrix.items.filter((i) => !hiddenItemIds.has(i.id)).map((i) => BigInt(i.id));
  const [myGrades, myHistories] = itemIds.length
    ? await Promise.all([
        prisma.grade.findMany({ where: { studentId, gradeItemId: { in: itemIds } } }),
        prisma.gradeHistory.findMany({ where: { studentId, gradeItemId: { in: itemIds } } }),
      ])
    : [[], []];
  const gradeByItem = new Map(myGrades.map((g) => [g.gradeItemId.toString(), g]));
  const historyByItem = new Map<string, typeof myHistories>();
  for (const h of myHistories) {
    const k = h.gradeItemId.toString();
    historyByItem.set(k, [...(historyByItem.get(k) ?? []), h]);
  }
  const enough = (count: number) => count >= MIN_GRADED_FOR_CLASS_AVERAGE;
  const gradedCount = (itemId: string) => matrix.rows.filter((r) => r.grades[itemId]).length;
  const items = matrix.items.map((item) => {
    const grade = gradeByItem.get(item.id) ?? null;
    const maxScore = new Prisma.Decimal(item.maxScore);
    const visible = enough(gradedCount(item.id));
    const classAverage = visible ? (matrix.averages.items[item.id] ?? null) : null;
    return {
      ...item,
      classAverage,
      dueAt: dueOverrides.get(`${myId}:${item.id}`) ?? item.dueAt,
      classAverageOn10: classAverage ? formatDecimal(new Prisma.Decimal(classAverage).div(maxScore).mul(10)) : null,
      classAverageHidden: !visible,
      gradeHidden: hiddenItemIds.has(item.id),
      missing: myRow?.missingItemIds.includes(item.id) ?? false,
      grade: grade ? svc.formatCell(grade, maxScore, item.category) : null,
      history: svc.formatStudentHistory(historyByItem.get(item.id) ?? []),
    };
  });
  const groupVisible = {
    assignment: enough(matrix.rows.filter((r) => r.assignmentAvg !== null).length),
    quiz: enough(matrix.rows.filter((r) => r.quizAvg !== null).length),
    final: enough(matrix.rows.filter((r) => r.finalScore !== null).length),
  };
  return {
    course: { id: course.id.toString(), name: course.name, status: course.status, teacherName: course.owner.fullName },
    config: {
      assignmentWeight: config.assignmentWeight,
      quizWeight: config.quizWeight,
      missingAsZero: config.missingAsZero,
      aggregation: config.aggregation,
    },
    items,
    summary: {
      provisional: myRow?.provisional ?? { assignmentAvg: null, quizAvg: null, finalScore: null },
      missingCount: myRow?.missingItemIds.length ?? 0,
      assignmentAvg: myRow?.assignmentAvg ?? null,
      assignmentGradedCount: myRow?.assignmentGradedCount ?? 0,
      assignmentItemCount: matrix.summary.assignmentItemCount,
      quizAvg: myRow?.quizAvg ?? null,
      quizGradedCount: myRow?.quizGradedCount ?? 0,
      quizItemCount: matrix.summary.quizItemCount,
      finalScore: myRow?.finalScore ?? null,
      weightNormalized: myRow?.weightNormalized ?? false,
      gradedCount: (myRow?.assignmentGradedCount ?? 0) + (myRow?.quizGradedCount ?? 0),
      itemCount: matrix.items.length,
    },
    classAverages: {
      assignmentAvg: groupVisible.assignment ? matrix.averages.assignmentAvg : null,
      quizAvg: groupVisible.quiz ? matrix.averages.quizAvg : null,
      finalScore: groupVisible.final ? matrix.averages.finalScore : null,
      minGradedStudents: MIN_GRADED_FOR_CLASS_AVERAGE,
    },
  };
}

const CONFIGS: Array<[string, Row | null]> = [
  ['cấu hình mặc định (chưa tạo)', null],
  [
    'thiếu = 0, gộp theo tổng điểm, 70/30',
    {
      courseId,
      assignmentWeight: D('70.00'),
      quizWeight: D('30.00'),
      missingAsZero: true,
      aggregation: GradeAggregation.TOTAL_POINTS,
      updatedAt: new Date(0),
    },
  ],
  [
    'thiếu = 0, trung bình tỉ lệ, 100/0',
    {
      courseId,
      assignmentWeight: D('100.00'),
      quizWeight: D('0.00'),
      missingAsZero: true,
      aggregation: GradeAggregation.MEAN_OF_PERCENT,
      updatedAt: new Date(0),
    },
  ],
];

describe('GradebookService — điểm của học viên bằng truy vấn riêng (NC-A2)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  for (const [label, config] of CONFIGS) {
    it(`kết quả giống hệt cách tính cả ma trận lớp — ${label}`, async () => {
      const data = buildData();
      for (const student of data.students) {
        const prisma = fakePrisma(data, config);
        const service = new GradebookService(prisma as never);
        const viewer = { id: student.id, role: UserRole.STUDENT };
        const expected = await legacyMyCourseGrades(service, prisma, student.id);
        await expect(service.getMyCourseGrades(courseId, viewer)).resolves.toEqual(expected);
      }
    });
  }

  it('dữ liệu kiểm tra thật sự phủ các nhánh: cột ẩn, thiếu điểm, hạn riêng, trung bình lớp bị ẩn / hiện', async () => {
    const data = buildData();
    const service = new GradebookService(fakePrisma(data, CONFIGS[1][1]) as never);
    const me = await service.getMyCourseGrades(courseId, { id: 51n, role: UserRole.STUDENT });
    const byId = Object.fromEntries(me.items.map((i) => [i.id, i]));
    expect(byId['102']).toMatchObject({ gradeHidden: true, grade: null, classAverageHidden: true });
    expect(byId['101'].classAverageHidden).toBe(false);
    expect(byId['202']).toMatchObject({ missing: false, dueAt: new Date(NOW.getTime() + 3 * DAY) });
    expect(byId['103'].missing).toBe(false);
    const other = await service.getMyCourseGrades(courseId, { id: 56n, role: UserRole.STUDENT });
    expect(other.summary.missingCount).toBeGreaterThan(0);
    expect(other.items.find((i) => i.id === '301')).toBeUndefined();
    expect(me.items[0].history).toEqual([
      { id: expect.any(String), oldScore: null, newScore: expect.any(String), changedAt: new Date(1000) },
    ]);
  });

  it('chỉ truy vấn điểm, lịch sử, hạn riêng của chính học viên; số liệu lớp được đệm theo phiên bản sổ điểm', async () => {
    const data = buildData();
    const prisma = fakePrisma(data, null);
    const cache = new CacheService(null);
    const service = new GradebookService(prisma as never, undefined, undefined, undefined, cache);

    await service.getMyCourseGrades(courseId, { id: 50n, role: UserRole.STUDENT });
    await service.getMyCourseGrades(courseId, { id: 51n, role: UserRole.STUDENT });
    // Ma trận cả lớp (danh sách học viên) chỉ tính một lần cho cả hai học viên
    expect(prisma.enrollment.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.gradeHistory.findMany.mock.calls.every(([arg]) => typeof (arg as { where: Row }).where.studentId === 'bigint')).toBe(true);
    expect(prisma.quizOverride.findMany.mock.calls.some(([arg]) => (arg as { where: Row }).where.studentId === 51n)).toBe(true);

    // Có điểm mới → phiên bản đổi → tính lại
    await cache.bumpVersion(`gradebook:${courseId}`);
    await service.getMyCourseGrades(courseId, { id: 50n, role: UserRole.STUDENT });
    expect(prisma.enrollment.findMany).toHaveBeenCalledTimes(2);
  });

  it('bài tập đã nộp nhưng chưa có điểm không bị tính là "thiếu bài" (giống bộ lọc chờ chấm của giáo viên)', async () => {
    const data = buildData();
    // Học viên 50 chưa có điểm ở bài tập 101 (đã quá hạn) → đang bị tính thiếu bài
    data.grades = data.grades.filter((g) => !(g.gradeItemId === 101n && g.studentId === 50n));
    const service = new GradebookService(fakePrisma(data, CONFIGS[1][1]) as never);
    const viewer = { id: 50n, role: UserRole.STUDENT };
    const before = await service.getMyCourseGrades(courseId, viewer);
    expect(before.items.find((i) => i.id === '101')?.missing).toBe(true);

    const sourceId = before.items.find((i) => i.id === '101')!.sourceId;
    data.submissions.push({ studentId: 50n, assignmentId: BigInt(sourceId) });
    const after = await service.getMyCourseGrades(courseId, viewer);
    expect(after.items.find((i) => i.id === '101')?.missing).toBe(false);
    expect(after.summary.missingCount).toBe(before.summary.missingCount - 1);
  });

  it('"thiếu = 0": bài đã nộp / đề đã làm nhưng chưa có điểm KHÔNG bị tính 0 vào điểm chính thức', async () => {
    const data = buildData();
    // Học viên 50: bài tập 101 (quá hạn) chưa có điểm; điểm bài tập còn lại duy nhất là 103 (4.5/5)
    data.grades = data.grades.filter((g) => !(g.gradeItemId === 101n && g.studentId === 50n));
    const service = new GradebookService(fakePrisma(data, CONFIGS[1][1]) as never);
    const viewer = { id: 50n, role: UserRole.STUDENT };

    const before = await service.getMyCourseGrades(courseId, viewer);
    // Chưa nộp → thiếu bài → bị tính 0 (điểm chính thức thấp hơn điểm tạm tính)
    expect(Number(before.summary.assignmentAvg)).toBeLessThan(Number(before.summary.provisional.assignmentAvg));

    data.submissions.push({ studentId: 50n, assignmentId: 11n });
    const after = await service.getMyCourseGrades(courseId, viewer);
    // Đã nộp, đang chờ chấm → không tính 0: điểm chính thức chỉ gồm bài đã chấm
    expect(after.summary.assignmentAvg).toBe(after.summary.provisional.assignmentAvg);

    // Ma trận của giáo viên (xem / xuất tệp) cùng một cách tính
    const svc = service as unknown as {
      computeMatrix: (id: bigint) => Promise<{ matrix: import('./gradebook-calculator.js').CalculatedMatrix }>;
    };
    const row = (await svc.computeMatrix(courseId)).matrix.rows.find((r) => r.student.id === '50')!;
    expect(row.missingItemIds).not.toContain('101');
  });

  it('đề đã có lượt làm nhưng chưa có điểm sổ không bị tính thiếu', async () => {
    const data = buildData();
    // Học viên 55 chưa có điểm ở đề 201 (đã đóng)
    const service = new GradebookService(fakePrisma(data, CONFIGS[1][1]) as never);
    const viewer = { id: 55n, role: UserRole.STUDENT };
    const before = await service.getMyCourseGrades(courseId, viewer);
    expect(before.items.find((i) => i.id === '201')?.missing).toBe(true);

    data.attempts.push({ studentId: 55n, quizId: 21n });
    const after = await service.getMyCourseGrades(courseId, viewer);
    expect(after.items.find((i) => i.id === '201')?.missing).toBe(false);
  });

  it('NC-A5: cột của bài tập / đề trong thùng rác bị ẩn (điểm vẫn giữ)', async () => {
    const data = buildData();
    (data.gradeItems[0].assignment as Row).deletedAt = new Date();
    const prisma = fakePrisma(data, null);
    const service = new GradebookService(prisma as never);
    const me = await service.getMyCourseGrades(courseId, { id: 50n, role: UserRole.STUDENT });
    expect(me.items.map((i) => i.id)).not.toContain('101');
    expect(prisma.gradeItem.findMany.mock.calls[0][0]).toMatchObject({
      where: { courseId, OR: [{ assignment: { is: { deletedAt: null } } }, { quiz: { is: { deletedAt: null } } }] },
    });
    expect(data.grades.some((g) => g.gradeItemId === 101n)).toBe(true);
  });
});
