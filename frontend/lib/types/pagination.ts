/** Hợp đồng phân trang thống nhất với backend (NC-A2): `{ items, meta }`, trang đánh số từ 1, tối đa 100 dòng / trang */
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

export interface PageQuery {
  page?: number;
  limit?: number;
}
