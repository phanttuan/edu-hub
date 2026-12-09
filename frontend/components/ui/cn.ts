/** Ghép class Tailwind, bỏ giá trị rỗng / false (không cần thư viện clsx cho nhu cầu đơn giản này) */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
