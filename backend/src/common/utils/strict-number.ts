import type { TransformFnParams } from 'class-transformer';

/**
 * Dùng với `@Transform(toStrictNumber)` cho các trường điểm: ValidationPipe bật `enableImplicitConversion`
 * nên chuỗi rỗng "" (ô điểm bỏ trống) hay `null` bị ép ngầm thành 0 — giáo viên vô tình cho 0 điểm.
 * Hàm này đọc giá trị gốc của request: chỉ nhận số hoặc chuỗi số; còn lại trả NaN để `@IsNumber` từ chối.
 */
export function toStrictNumber({ obj, key }: TransformFnParams): unknown {
  const raw: unknown = (obj as Record<string, unknown> | undefined)?.[key];
  if (raw === undefined) return undefined;
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string' && raw.trim() !== '') return Number(raw);
  return Number.NaN;
}
