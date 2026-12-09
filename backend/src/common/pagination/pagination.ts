import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/**
 * Hợp đồng phân trang thống nhất (NC-A2): mọi danh sách có thể dài trả `{ items, meta }`.
 * Trang đánh số từ 1; `limit` mặc định 20, tối đa 100.
 */
export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;

export interface PageMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface Paginated<T> {
  items: T[];
  meta: PageMeta;
}

/** Tham số phân trang trên query string; DTO danh sách riêng có thể `extends PaginationQueryDto` để thêm bộ lọc */
export class PaginationQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Số trang phải là số nguyên' })
  @Min(1, { message: 'Số trang phải từ 1 trở lên' })
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Số dòng mỗi trang phải là số nguyên' })
  @Min(1, { message: 'Số dòng mỗi trang phải từ 1 trở lên' })
  @Max(MAX_PAGE_LIMIT, { message: `Mỗi trang tối đa ${MAX_PAGE_LIMIT} dòng` })
  limit?: number;
}

export interface ResolvedPage {
  page: number;
  limit: number;
  skip: number;
  take: number;
}

/** Chuẩn hóa tham số (kể cả khi gọi từ mã nội bộ không qua ValidationPipe) và tính skip / take cho Prisma */
export function resolvePage(query: { page?: number; limit?: number } | undefined, defaultLimit = DEFAULT_PAGE_LIMIT): ResolvedPage {
  const rawPage = Number(query?.page);
  const rawLimit = Number(query?.limit);
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, MAX_PAGE_LIMIT) : defaultLimit;
  return { page, limit, skip: (page - 1) * limit, take: limit };
}

export function toPaginated<T>(items: T[], total: number, page: Pick<ResolvedPage, 'page' | 'limit'>): Paginated<T> {
  return {
    items,
    meta: { total, page: page.page, limit: page.limit, totalPages: total === 0 ? 0 : Math.ceil(total / page.limit) },
  };
}
