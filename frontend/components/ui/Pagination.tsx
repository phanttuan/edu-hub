"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { pageRange, pageWindow } from "@/lib/pagination";
import type { PageMeta } from "@/lib/types/pagination";
import { cn } from "./cn";

/**
 * Phân trang dùng chung cho mọi danh sách `Paginated<T>` (NC-A2 / NC-C2). Truyền thẳng `data.meta` từ API.
 * Ẩn hẳn khi chỉ có một trang. Nút trang hiện tại có `aria-current="page"`.
 *
 *   const [page, setPage] = useState(1);
 *   const { data } = useQuery({ queryKey: queryKeys.assignment.submissions(id, { page }), queryFn: … , placeholderData: keepPreviousData });
 *   {data && <Pagination meta={data.meta} onPageChange={setPage} disabled={isFetching} />}
 */
export function Pagination({
  meta,
  onPageChange,
  disabled = false,
  showRange = true,
  className,
}: {
  meta: PageMeta;
  onPageChange: (page: number) => void;
  /** Khóa nút trong lúc đang tải trang mới */
  disabled?: boolean;
  /** Hiện "21–40 trong 135" ở bên trái */
  showRange?: boolean;
  className?: string;
}) {
  const { t, intlLocale } = useI18n();
  const { page, totalPages, total } = meta;
  if (totalPages <= 1 && !showRange) return null;

  const num = (n: number) => n.toLocaleString(intlLocale);
  const range = pageRange(meta);
  const go = (p: number) => {
    if (p < 1 || p > totalPages || p === page || disabled) return;
    onPageChange(p);
  };

  const btn =
    "grid h-9 min-w-9 place-items-center rounded-lg px-2 text-[13.5px] font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3", className)}>
      {showRange ? (
        <p className="text-[13px] text-muted" aria-live="polite">
          {total > 0 ? t("ui.pagination.range", { from: num(range.from), to: num(range.to), total: num(total) }) : t("ui.pagination.empty")}
        </p>
      ) : (
        <span />
      )}
      {totalPages > 1 && (
        <nav aria-label={t("ui.pagination.nav")}>
          <ul className="flex items-center gap-1">
            <li>
              <button
                type="button"
                onClick={() => go(page - 1)}
                disabled={disabled || page <= 1}
                aria-label={t("ui.pagination.previous")}
                className={cn(btn, "text-slate-600 hover:bg-slate-100")}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </button>
            </li>
            {pageWindow(page, totalPages).map((item) =>
              typeof item === "number" ? (
                <li key={item}>
                  <button
                    type="button"
                    onClick={() => go(item)}
                    disabled={disabled && item !== page}
                    aria-current={item === page ? "page" : undefined}
                    aria-label={item === page ? t("ui.pagination.currentPage", { page: item }) : t("ui.pagination.page", { page: item })}
                    className={cn(btn, item === page ? "bg-brand text-brand-foreground" : "text-slate-700 hover:bg-slate-100")}
                  >
                    {num(item)}
                  </button>
                </li>
              ) : (
                <li key={item} aria-hidden className="px-1 text-slate-500">
                  …
                </li>
              ),
            )}
            <li>
              <button
                type="button"
                onClick={() => go(page + 1)}
                disabled={disabled || page >= totalPages}
                aria-label={t("ui.pagination.next")}
                className={cn(btn, "text-slate-600 hover:bg-slate-100")}
              >
                <ChevronRight className="h-4 w-4" aria-hidden />
              </button>
            </li>
          </ul>
        </nav>
      )}
    </div>
  );
}
