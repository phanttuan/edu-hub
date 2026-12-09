import type { ReactNode, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "./cn";

/**
 * Bảng cơ bản dùng chung (NC-C2) — chỉ lo kiểu dáng và ngữ nghĩa (`<table>` thật, `scope="col"`, chú thích ẩn),
 * dữ liệu / sắp xếp do nơi gọi tự dựng. Bảng rộng tự cuộn ngang trong khung, không đẩy vỡ trang.
 *
 *   <Table caption="Danh sách bài nộp">
 *     <thead><tr><Th>Học viên</Th><Th align="right">Điểm</Th></tr></thead>
 *     <tbody>{rows.map(r => <Tr key={r.id}><Td>{r.name}</Td><Td align="right">{r.score}</Td></Tr>)}</tbody>
 *   </Table>
 */
export function Table({
  caption,
  children,
  className,
  stickyHeader = false,
}: {
  /** Tên bảng cho trình đọc màn hình (ẩn khỏi giao diện) */
  caption: string;
  children: ReactNode;
  className?: string;
  /** Giữ dòng tiêu đề khi cuộn dọc trong khung có chiều cao cố định */
  stickyHeader?: boolean;
}) {
  return (
    <div className={cn("w-full overflow-x-auto rounded-card border border-line bg-white", className)}>
      <table className={cn("w-full border-collapse text-left text-[14px]", stickyHeader && "[&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-10")}>
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}

const ALIGN = { left: "text-left", center: "text-center", right: "text-right" } as const;

export function Th({
  align = "left",
  className,
  children,
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement> & { align?: keyof typeof ALIGN }) {
  return (
    <th
      scope="col"
      className={cn("whitespace-nowrap border-b border-line bg-slate-50 px-4 py-3 text-[12.5px] font-bold uppercase tracking-wide text-slate-600", ALIGN[align], className)}
      {...rest}
    >
      {children}
    </th>
  );
}

export function Td({
  align = "left",
  className,
  children,
  ...rest
}: TdHTMLAttributes<HTMLTableCellElement> & { align?: keyof typeof ALIGN }) {
  return (
    <td className={cn("border-b border-slate-100 px-4 py-3 align-middle text-slate-700", ALIGN[align], className)} {...rest}>
      {children}
    </td>
  );
}

export function Tr({ children, className, selected = false }: { children: ReactNode; className?: string; selected?: boolean }) {
  return (
    <tr className={cn("transition-colors hover:bg-slate-50/70 last:[&>td]:border-b-0", selected && "bg-brand-soft/60", className)}>
      {children}
    </tr>
  );
}
