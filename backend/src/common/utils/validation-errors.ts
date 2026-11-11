import type { ValidationError } from 'class-validator';

/**
 * Gom lỗi class-validator thành `{ "đường.dẫn.trường": "thông báo đầu tiên" }`.
 * Đi cả vào DTO lồng nhau (ValidateNested): `items.0.id`, `settings.display`...
 * — trước đây chỉ đọc lỗi cấp trên cùng nên lỗi lồng nhau trả về `errors: {}` khó hiểu.
 */
export function flattenValidationErrors(
  validationErrors: ValidationError[],
  parentPath = '',
  out: Record<string, string> = {},
): Record<string, string> {
  for (const err of validationErrors) {
    const path = parentPath ? `${parentPath}.${err.property}` : err.property;
    if (err.constraints) {
      const first = Object.values(err.constraints)[0];
      if (first && !(path in out)) out[path] = first;
    }
    if (err.children?.length) flattenValidationErrors(err.children, path, out);
  }
  return out;
}
