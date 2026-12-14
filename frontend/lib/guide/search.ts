/** Bỏ dấu tiếng Việt + chữ thường: "Chấm bài" khớp cả "cham bai". Dùng được ở cả server lẫn trình duyệt. */
export function normalizeSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}
