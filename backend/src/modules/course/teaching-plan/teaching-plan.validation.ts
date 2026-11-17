import { BadRequestException } from '@nestjs/common';
import { SCORE_MAX } from '../../../common/constants/score.js';

export interface TeachingPlanInput {
  subjectName: string;
  description: string;
  audience: string;
  syllabus: string;
  startDate: string;
  weekCount: number;
  sessionsPerWeek: number;
}

export interface TeachingPlanItem {
  clientKey: string;
  kind: 'LESSON' | 'ASSIGNMENT' | 'QUIZ';
  title: string;
  summary: string;
  sessionNumber: number;
  maxScore?: number;
  scoringEnabled?: boolean;
  openAt?: string;
  dueAt?: string;
  milestoneStartAt?: string;
  milestoneEndAt?: string;
}

export interface TeachingPlanWeek {
  title: string;
  isReviewWeek: boolean;
  items: TeachingPlanItem[];
}

function invalid(field: string): never {
  throw new BadRequestException(`Lộ trình không hợp lệ: ${field}`);
}

export function planRecord(
  value: unknown,
  fields: string[],
  label: string,
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    invalid(label);
  const result = value as Record<string, unknown>;
  if (Object.keys(result).some((key) => !fields.includes(key))) invalid(label);
  return result;
}

function text(
  value: unknown,
  max: number,
  label: string,
  required = false,
): string {
  if (value === undefined && !required) return '';
  if (
    typeof value !== 'string' ||
    value.length > max ||
    (required && !value.trim())
  )
    invalid(label);
  return value.trim();
}

function integer(
  value: unknown,
  min: number,
  max: number,
  label: string,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  )
    invalid(label);
  return value;
}

function boolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') invalid(label);
  return value;
}

export function calendarDate(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    invalid('ngày bắt đầu');
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    value.startsWith('0000-') ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    invalid('ngày bắt đầu');
  return value;
}

export function addDays(date: string, days: number): string {
  const result = new Date(`${calendarDate(date)}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + days);
  const formatted = result.toISOString().slice(0, 10);
  return calendarDate(formatted);
}

export function weekBounds(startDate: string, index: number) {
  return {
    start: new Date(
      `${addDays(startDate, index * 7)}T00:00:00+07:00`,
    ).getTime(),
    end: new Date(
      `${addDays(startDate, (index + 1) * 7)}T00:00:00+07:00`,
    ).getTime(),
  };
}

export function validatePlanInput(raw: unknown): TeachingPlanInput {
  const value = planRecord(
    raw,
    [
      'subjectName',
      'description',
      'audience',
      'syllabus',
      'startDate',
      'weekCount',
      'sessionsPerWeek',
    ],
    'thông tin môn học',
  );
  const input = {
    subjectName: text(value.subjectName, 255, 'tên môn', true),
    description: text(value.description, 2000, 'mô tả'),
    audience: text(value.audience, 500, 'đối tượng'),
    syllabus: text(value.syllabus, 12000, 'đề cương'),
    startDate: calendarDate(value.startDate),
    weekCount: integer(value.weekCount, 1, 30, 'số tuần'),
    sessionsPerWeek: integer(value.sessionsPerWeek, 1, 7, 'số buổi'),
  };
  addDays(input.startDate, input.weekCount * 7);
  return input;
}

function instant(
  value: unknown,
  start: number,
  end: number,
  label: string,
): string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(
      value,
    )
  )
    invalid(label);
  calendarDate(value.slice(0, 10));
  if (
    Number(value.slice(11, 13)) > 23 ||
    Number(value.slice(14, 16)) > 59 ||
    (value[16] === ':' && Number(value.slice(17, 19)) > 59)
  )
    invalid(label);
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || timestamp < start || timestamp >= end)
    invalid(label);
  return new Date(timestamp).toISOString();
}

export function validatePlanWeeks(
  raw: unknown,
  input: TeachingPlanInput,
  createCalendarEvents: boolean,
): TeachingPlanWeek[] {
  if (!Array.isArray(raw) || raw.length !== input.weekCount)
    invalid('số tuần không khớp');
  const keys = new Set<string>();
  let total = 0;
  return raw.map((rawWeek, index) => {
    const week = planRecord(
      rawWeek,
      ['title', 'isReviewWeek', 'items'],
      'tuần',
    );
    if (
      !Array.isArray(week.items) ||
      week.items.length < 1 ||
      week.items.length > 20
    )
      invalid('số nội dung mỗi tuần');
    total += week.items.length;
    if (total > 200) invalid('tối đa 200 nội dung');
    const bounds = weekBounds(input.startDate, index);
    return {
      title: text(week.title, 255, 'tên chủ đề', true),
      isReviewWeek: boolean(week.isReviewWeek, 'tuần ôn tập'),
      items: week.items.map((rawItem) => {
        const value = planRecord(
          rawItem,
          [
            'clientKey',
            'kind',
            'title',
            'summary',
            'sessionNumber',
            'maxScore',
            'scoringEnabled',
            'openAt',
            'dueAt',
            'milestoneStartAt',
            'milestoneEndAt',
          ],
          'nội dung',
        );
        const clientKey = text(value.clientKey, 100, 'mã nội dung', true);
        if (!/^[a-zA-Z0-9_-]+$/.test(clientKey) || keys.has(clientKey))
          invalid('mã nội dung trùng hoặc sai');
        keys.add(clientKey);
        if (!['LESSON', 'ASSIGNMENT', 'QUIZ'].includes(String(value.kind)))
          invalid('loại nội dung');
        const item: TeachingPlanItem = {
          clientKey,
          kind: value.kind as TeachingPlanItem['kind'],
          title: text(value.title, 255, 'tiêu đề', true),
          summary: text(value.summary, 2000, 'tóm tắt'),
          sessionNumber: integer(
            value.sessionNumber,
            1,
            input.sessionsPerWeek,
            'buổi',
          ),
        };
        if (item.kind !== 'LESSON') {
          item.openAt = instant(
            value.openAt,
            bounds.start,
            bounds.end,
            'thời gian mở',
          );
          item.dueAt = instant(value.dueAt, bounds.start, bounds.end, 'hạn');
          if (item.openAt >= item.dueAt) invalid('hạn phải sau thời gian mở');
        } else if (
          [
            'openAt',
            'dueAt',
            'maxScore',
            'scoringEnabled',
            'milestoneStartAt',
            'milestoneEndAt',
          ].some((key) => value[key] !== undefined)
        )
          invalid('trường không áp dụng cho bài học');
        if (item.kind === 'ASSIGNMENT') {
          const score = value.maxScore;
          if (
            typeof score !== 'number' ||
            !Number.isFinite(score) ||
            score < 0.01 ||
            score > SCORE_MAX ||
            Math.abs(score * 100 - Math.round(score * 100)) > 1e-8
          )
            invalid('điểm tối đa');
          item.maxScore = score;
          if (
            ['scoringEnabled', 'milestoneStartAt', 'milestoneEndAt'].some(
              (key) => value[key] !== undefined,
            )
          )
            invalid('trường không áp dụng cho bài tập');
        }
        if (item.kind === 'QUIZ') {
          if (value.maxScore !== undefined) invalid('đề chưa có câu hỏi');
          item.scoringEnabled = boolean(value.scoringEnabled, 'tính điểm');
          if (
            createCalendarEvents ||
            value.milestoneStartAt !== undefined ||
            value.milestoneEndAt !== undefined
          ) {
            item.milestoneStartAt = instant(
              value.milestoneStartAt,
              bounds.start,
              bounds.end,
              'bắt đầu mốc kiểm tra',
            );
            item.milestoneEndAt = instant(
              value.milestoneEndAt,
              bounds.start,
              bounds.end,
              'kết thúc mốc kiểm tra',
            );
            if (item.milestoneStartAt >= item.milestoneEndAt)
              invalid('kết thúc mốc phải sau bắt đầu');
          }
        }
        return item;
      }),
    };
  });
}
