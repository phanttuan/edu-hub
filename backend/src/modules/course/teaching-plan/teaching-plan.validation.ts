import { BadRequestException } from '@nestjs/common';
import { SCORE_MAX } from '../../../common/constants/score.js';
import { buildLessonFields } from '../../learning-content/utils/lesson-fields.js';
import type { LessonType } from '../../../generated/prisma/enums.js';

export interface TeachingPlanInput {
  subjectName: string;
  description: string;
  audience: string;
  syllabus: string;
  learningObjectives: string;
  mainTopics: string;
  moduleCount: number;
}
export interface TeachingPlanItem {
  clientKey: string;
  kind: 'LESSON' | 'ASSIGNMENT' | 'QUIZ';
  title: string;
  summary: string;
  status: 'DRAFT' | 'PUBLISHED';
  lessonType?: LessonType;
  content?: string;
  externalUrl?: string;
  fileTokens?: string[];
  maxScore?: number;
  scoringEnabled?: boolean;
  openAt?: string;
  dueAt?: string;
}
export interface TeachingPlanModule {
  title: string;
  items: TeachingPlanItem[];
}
function invalid(label: string): never {
  throw new BadRequestException(`Cấu trúc khóa học không hợp lệ: ${label}`);
}
export function planRecord(
  raw: unknown,
  fields: string[],
  label: string,
): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) invalid(label);
  const value = raw as Record<string, unknown>;
  if (Object.keys(value).some((key) => !fields.includes(key))) invalid(label);
  return value;
}
function text(
  raw: unknown,
  max: number,
  label: string,
  required = false,
): string {
  if (raw === undefined && !required) return '';
  if (
    typeof raw !== 'string' ||
    raw.length > max ||
    (required && !raw.trim()) ||
    // eslint-disable-next-line no-control-regex -- Reject non-printable input while allowing tabs and line breaks.
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(raw)
  )
    invalid(label);
  return raw.trim();
}
function integer(
  raw: unknown,
  min: number,
  max: number,
  label: string,
): number {
  if (
    typeof raw !== 'number' ||
    !Number.isInteger(raw) ||
    raw < min ||
    raw > max
  )
    invalid(label);
  return raw;
}
export function validatePlanInput(raw: unknown): TeachingPlanInput {
  const v = planRecord(
    raw,
    [
      'subjectName',
      'description',
      'audience',
      'syllabus',
      'learningObjectives',
      'mainTopics',
      'moduleCount',
    ],
    'thông tin khóa học',
  );
  return {
    subjectName: text(v.subjectName, 255, 'tên khóa học', true),
    description: text(v.description, 2000, 'mô tả'),
    audience: text(v.audience, 500, 'đối tượng'),
    syllabus: text(v.syllabus, 12000, 'đề cương bắt buộc', true),
    learningObjectives: text(
      v.learningObjectives,
      2000,
      'mục tiêu học tập bắt buộc',
      true,
    ),
    mainTopics: text(v.mainTopics, 2000, 'chủ đề chính bắt buộc', true),
    moduleCount: integer(v.moduleCount, 1, 30, 'số module'),
  };
}

export function validateSuggestionInput(raw: unknown): TeachingPlanInput {
  const input = validatePlanInput(raw);
  const compact = input.syllabus.replace(/\s/gu, '');
  const letters = input.syllabus.match(/\p{L}/gu) ?? [];
  if (
    compact.length < 40 ||
    letters.length < 20 ||
    /^(.)\1+$/su.test(compact)
  ) {
    invalid(
      'đề cương gửi AI cần ít nhất 40 ký tự không tính khoảng trắng và mô tả rõ nội dung khóa học',
    );
  }
  return input;
}
function instant(raw: unknown, label: string) {
  if (
    typeof raw !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(
      raw,
    )
  )
    invalid(label);
  const day = new Date(`${raw.slice(0, 10)}T00:00:00Z`);
  if (
    !Number.isFinite(day.getTime()) ||
    day.toISOString().slice(0, 10) !== raw.slice(0, 10) ||
    raw.startsWith('0000-') ||
    Number(raw.slice(11, 13)) > 23 ||
    Number(raw.slice(14, 16)) > 59 ||
    (raw[16] === ':' && Number(raw.slice(17, 19)) > 59) ||
    !Number.isFinite(Date.parse(raw))
  )
    invalid(label);
  return new Date(raw).toISOString();
}
export function validatePlanModules(
  raw: unknown,
  input: TeachingPlanInput,
  applying: boolean,
): TeachingPlanModule[] {
  if (!Array.isArray(raw) || raw.length !== input.moduleCount)
    invalid('số module không khớp');
  const keys = new Set<string>();
  let total = 0;
  return raw.map((rawModule) => {
    const m = planRecord(rawModule, ['title', 'items'], 'module');
    if (!Array.isArray(m.items) || !m.items.length || m.items.length > 20)
      invalid('mỗi module cần 1–20 mục');
    total += m.items.length;
    if (total > 200) invalid('tối đa 200 mục');
    return {
      title: text(m.title, 255, 'tên module', true),
      items: m.items.map((rawItem) => {
        const v = planRecord(
          rawItem,
          [
            'clientKey',
            'kind',
            'title',
            'summary',
            'status',
            'lessonType',
            'content',
            'externalUrl',
            'fileTokens',
            'maxScore',
            'scoringEnabled',
            'openAt',
            'dueAt',
          ],
          'mục',
        );
        const key = text(v.clientKey, 100, 'mã mục', true);
        if (!/^[a-zA-Z0-9_-]+$/.test(key) || keys.has(key))
          invalid('mã mục trùng hoặc sai');
        keys.add(key);
        if (!['LESSON', 'ASSIGNMENT', 'QUIZ'].includes(String(v.kind)))
          invalid('loại mục');
        if (!['DRAFT', 'PUBLISHED'].includes(String(v.status)))
          invalid('trạng thái');
        const item: TeachingPlanItem = {
          clientKey: key,
          kind: v.kind as TeachingPlanItem['kind'],
          title: text(v.title, 255, 'tiêu đề', true),
          summary: text(v.summary, 2000, 'tóm tắt'),
          status: v.status as TeachingPlanItem['status'],
        };
        if (item.kind === 'LESSON') {
          if (
            !['PAGE', 'FILE', 'FOLDER', 'URL', 'LABEL'].includes(
              String(v.lessonType),
            )
          )
            invalid('loại học liệu');
          if (
            ['openAt', 'dueAt', 'maxScore', 'scoringEnabled'].some(
              (k) => v[k] !== undefined,
            )
          )
            invalid('trường không áp dụng cho học liệu');
          item.lessonType = v.lessonType as LessonType;
          item.content = text(v.content, 200000, 'nội dung');
          item.externalUrl = text(v.externalUrl, 2048, 'URL');
          if (v.fileTokens !== undefined) {
            if (
              !Array.isArray(v.fileTokens) ||
              v.fileTokens.length > 50 ||
              v.fileTokens.some(
                (t) => typeof t !== 'string' || t.length > 4096,
              ) ||
              new Set(v.fileTokens).size !== v.fileTokens.length
            )
              invalid('tệp');
            item.fileTokens = v.fileTokens as string[];
          }
          const fileType =
            item.lessonType === 'FILE' || item.lessonType === 'FOLDER';
          if (!fileType && item.fileTokens?.length)
            invalid('loại học liệu không nhận tệp');
          if (applying) {
            // CS-73: mục để NHÁP được áp dụng khi chưa đủ nội dung / URL / tệp (tạo bản nháp, giáo viên điền sau);
            // mục công bố ngay vẫn phải đầy đủ
            const draft = item.status === 'DRAFT';
            const fields = buildLessonFields(
              item.lessonType,
              {
                title: item.title,
                content: item.content,
                externalUrl: item.externalUrl,
              },
              { draft },
            );
            item.content = fields.content;
            item.externalUrl = fields.externalUrl ?? '';
            if (item.lessonType === 'FILE' && (item.fileTokens?.length ?? 0) > 1)
              invalid('học liệu Tệp chỉ nhận 1 tệp');
            if (fileType && !draft && !item.fileTokens?.length)
              invalid('chọn tệp bắt buộc khi công bố');
          }
        } else {
          if (
            ['lessonType', 'content', 'externalUrl', 'fileTokens'].some(
              (k) => v[k] !== undefined,
            )
          )
            invalid('trường không áp dụng cho hoạt động');
          if (applying || v.openAt !== undefined || v.dueAt !== undefined) {
            item.openAt = instant(v.openAt, 'thời gian mở bắt buộc');
            item.dueAt = instant(v.dueAt, 'hạn bắt buộc');
            if (item.openAt >= item.dueAt) invalid('hạn phải sau thời gian mở');
          }
          if (item.kind === 'ASSIGNMENT') {
            const score = v.maxScore;
            if (
              typeof score !== 'number' ||
              !Number.isFinite(score) ||
              score < 0.01 ||
              score > SCORE_MAX ||
              Math.abs(score * 100 - Math.round(score * 100)) > 1e-8
            )
              invalid('điểm tối đa');
            item.maxScore = score;
            if (v.scoringEnabled !== undefined) invalid('trường chấm điểm');
          } else {
            if (v.maxScore !== undefined || item.status !== 'DRAFT')
              invalid('đề chưa có câu hỏi chỉ được tạo nháp');
            if (typeof v.scoringEnabled !== 'boolean') invalid('tính điểm');
            item.scoringEnabled = v.scoringEnabled;
          }
        }
        return item;
      }),
    };
  });
}
