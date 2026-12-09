import ExcelJS from 'exceljs';
import type { CalculatedMatrix } from './gradebook-calculator.js';
import { APP_TIME_ZONE } from '../../common/constants/time-zone.js';

export type GradebookExportFormat = 'csv' | 'xlsx';

export interface GradebookExportInput {
  course: { name: string; courseCode: string };
  config: {
    assignmentWeight: string;
    quizWeight: string;
    /** CS-01: ô quá hạn chưa có điểm tính 0 trong điểm chính thức */
    missingAsZero?: boolean;
    /** CS-07: cách gộp đầu điểm trong nhóm */
    aggregation?: 'MEAN_OF_PERCENT' | 'TOTAL_POINTS';
  };
  matrix: CalculatedMatrix;
  exportedAt: Date;
}

export interface GradebookExportFile {
  buffer: Buffer;
  fileName: string;
  contentType: string;
}

const CSV_CONTENT_TYPE = 'text/csv; charset=utf-8';
const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Tên tệp an toàn: chỉ giữ chữ, số, gạch — tránh ký tự điều khiển trong header */
function safeFileBase(courseCode: string): string {
  const cleaned = courseCode.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  return `so-diem-${cleaned || 'khoa-hoc'}`;
}

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  // Chống CSV injection: ô bắt đầu bằng = + - @ sẽ được Excel hiểu là công thức
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r;]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

/** Số gọn: "10.00" → "10", "33.33" → "33.33" (khớp cách hiển thị trên sổ điểm) */
const trim = (value: string) => String(Number(value));

/**
 * Nhóm đầu điểm có trong khóa + trọng số hiển thị — cùng quy tắc với giao diện sổ điểm:
 * khóa chỉ có một loại đầu điểm thì bỏ hẳn cột nhóm trống, nhóm còn lại chiếm 100% (trừ khi cấu hình 0%).
 */
function categoryLayout(input: GradebookExportInput) {
  const { matrix, config } = input;
  const hasAssignments = matrix.items.some((i) => i.category === 'ASSIGNMENT');
  const hasQuizzes = matrix.items.some((i) => i.category === 'QUIZ');
  const both = hasAssignments && hasQuizzes;
  const weightOf = (configured: string) => (both ? Number(configured) : Number(configured) > 0 ? 100 : 0);
  return {
    hasAssignments,
    hasQuizzes,
    assignmentWeight: trim(String(weightOf(config.assignmentWeight))),
    quizWeight: trim(String(weightOf(config.quizWeight))),
  };
}

/** Mô tả công thức đang dùng — ghi rõ trong bản xuất (CS-01, CS-07) */
export function describeFormula(config: GradebookExportInput['config']): string {
  const group =
    config.aggregation === 'TOTAL_POINTS'
      ? 'Điểm nhóm = tổng điểm đạt / tổng điểm tối đa × 10'
      : 'Điểm nhóm = trung bình cộng (điểm / thang điểm × 10) của từng bài';
  const missing = config.missingAsZero
    ? 'Điểm chính thức: hoạt động đã quá hạn hoặc đã đóng mà chưa có điểm tính là 0; điểm tạm tính chỉ gồm bài đã chấm'
    : 'Chỉ tính các bài đã có điểm (bài chưa có điểm không tính)';
  return `${group}. ${missing}.`;
}

/** Các cột dùng chung cho cả CSV và Excel */
function buildHeader(input: GradebookExportInput): string[] {
  const { matrix } = input;
  const layout = categoryLayout(input);
  return [
    'STT',
    'Họ và tên',
    'Email',
    ...matrix.items.map((i) => `${i.title} (/${trim(i.maxScore)})`),
    ...(layout.hasAssignments ? [`TB Bài tập (${layout.assignmentWeight}%)`] : []),
    ...(layout.hasQuizzes ? [`TB Đề kiểm tra (${layout.quizWeight}%)`] : []),
    ...(input.config.missingAsZero ? ['Điểm tạm tính (chỉ bài đã chấm)'] : []),
    input.config.missingAsZero ? 'Điểm tổng kết chính thức (thiếu = 0, thang 10)' : 'Điểm tổng kết (thang 10)',
  ];
}

const num = (value: string | null | undefined) => (value !== null && value !== undefined ? Number(value) : null);

function buildRows(input: GradebookExportInput): (string | number | null)[][] {
  const { matrix } = input;
  const layout = categoryLayout(input);
  return matrix.rows.map((row, idx) => [
    idx + 1,
    row.student.fullName,
    row.student.email,
    ...matrix.items.map((i) => num(row.grades[i.id]?.score)),
    ...(layout.hasAssignments ? [num(row.assignmentAvg)] : []),
    ...(layout.hasQuizzes ? [num(row.quizAvg)] : []),
    ...(input.config.missingAsZero ? [num(row.provisional?.finalScore)] : []),
    num(row.finalScore),
  ]);
}

function buildAverageRow(input: GradebookExportInput): (string | number | null)[] {
  const { matrix } = input;
  const layout = categoryLayout(input);
  return [
    '',
    'Trung bình chung',
    '',
    ...matrix.items.map((i) => num(matrix.averages.items[i.id])),
    ...(layout.hasAssignments ? [num(matrix.averages.assignmentAvg)] : []),
    ...(layout.hasQuizzes ? [num(matrix.averages.quizAvg)] : []),
    ...(input.config.missingAsZero ? [null] : []),
    num(matrix.averages.finalScore),
  ];
}

export function buildGradebookCsv(input: GradebookExportInput): GradebookExportFile {
  const lines: string[] = [];
  lines.push(buildHeader(input).map(csvCell).join(','));
  for (const row of buildRows(input)) lines.push(row.map(csvCell).join(','));
  lines.push(buildAverageRow(input).map(csvCell).join(','));
  lines.push(['', csvCell(`Cách tính: ${describeFormula(input.config)}`)].join(','));
  // BOM để Excel nhận đúng UTF-8 tiếng Việt
  const content = '﻿' + lines.join('\r\n') + '\r\n';
  return {
    buffer: Buffer.from(content, 'utf8'),
    fileName: `${safeFileBase(input.course.courseCode)}.csv`,
    contentType: CSV_CONTENT_TYPE,
  };
}

export async function buildGradebookXlsx(input: GradebookExportInput): Promise<GradebookExportFile> {
  const { course, exportedAt } = input;
  const layout = categoryLayout(input);
  const weightText = [
    layout.hasAssignments ? `Bài tập ${layout.assignmentWeight}%` : null,
    layout.hasQuizzes ? `Đề kiểm tra ${layout.quizWeight}%` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Classroom Hub';
  workbook.created = exportedAt;
  const sheet = workbook.addWorksheet('Sổ điểm', { views: [{ state: 'frozen', xSplit: 3, ySplit: 4 }] });

  const header = buildHeader(input);
  const columnCount = header.length;

  // Tiêu đề + thông tin xuất
  sheet.mergeCells(1, 1, 1, columnCount);
  const title = sheet.getCell(1, 1);
  title.value = `SỔ ĐIỂM — ${course.courseCode} · ${course.name}`;
  title.font = { bold: true, size: 14 };
  sheet.mergeCells(2, 1, 2, columnCount);
  const meta = sheet.getCell(2, 1);
  meta.value =
    (weightText ? `Trọng số: ${weightText} · ` : '') +
    `${describeFormula(input.config)} · ` +
    `Xuất lúc ${exportedAt.toLocaleString('vi-VN', { timeZone: APP_TIME_ZONE })}`;
  meta.font = { italic: true, color: { argb: 'FF64748B' } };
  sheet.getRow(3).height = 6;

  // Hàng tiêu đề cột
  const headerRow = sheet.getRow(4);
  header.forEach((h, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = h;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F6CBF' } };
    cell.alignment = { vertical: 'middle', horizontal: i < 3 ? 'left' : 'center', wrapText: true };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } } };
  });
  headerRow.height = 32;

  // Dữ liệu
  const rows = buildRows(input);
  rows.forEach((values, idx) => {
    const row = sheet.getRow(5 + idx);
    values.forEach((v, i) => {
      const cell = row.getCell(i + 1);
      cell.value = v === null ? '-' : v;
      if (i >= 3) {
        cell.alignment = { horizontal: 'center' };
        if (typeof v === 'number') cell.numFmt = '0.00';
      }
    });
  });

  // Hàng trung bình chung
  const avgRow = sheet.getRow(5 + rows.length);
  buildAverageRow(input).forEach((v, i) => {
    const cell = avgRow.getCell(i + 1);
    cell.value = v === null ? '-' : v;
    cell.font = { bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    if (i >= 3) {
      cell.alignment = { horizontal: 'center' };
      if (typeof v === 'number') cell.numFmt = '0.00';
    }
  });

  // Độ rộng cột
  sheet.getColumn(1).width = 6;
  sheet.getColumn(2).width = 28;
  sheet.getColumn(3).width = 32;
  for (let i = 4; i <= columnCount; i++) sheet.getColumn(i).width = 18;

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return {
    buffer,
    fileName: `${safeFileBase(course.courseCode)}.xlsx`,
    contentType: XLSX_CONTENT_TYPE,
  };
}
