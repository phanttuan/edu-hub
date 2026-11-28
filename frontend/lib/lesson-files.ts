import { translate } from "./i18n";

/** Tệp AI đọc được để sinh câu hỏi: PDF có lớp văn bản, Word (.docx), tệp văn bản — tối đa 10 MB (khớp với backend) */
const READABLE_FILE = /\.(pdf|docx|txt|md)$/i;
const READABLE_FILE_MAX_BYTES = 10 * 1024 * 1024;

/** Tên tệp đầu tiên của bài học mà AI đọc được; undefined nếu bài không có tệp phù hợp */
export function readableLessonFile(resources?: { fileName: string; fileSizeBytes: string }[]) {
  return resources?.find((r) => READABLE_FILE.test(r.fileName) && Number(r.fileSizeBytes) <= READABLE_FILE_MAX_BYTES)?.fileName;
}

/** Dung lượng tối đa một tệp — khớp UPLOAD_MAX_FILE_MB của máy chủ (mặc định 20 MB) */
export const LESSON_FILE_MAX_MB = Number(process.env.NEXT_PUBLIC_UPLOAD_MAX_FILE_MB) || 20;
const LESSON_FILE_MAX_BYTES = LESSON_FILE_MAX_MB * 1024 * 1024;
/** Tối đa số tệp mỗi lần tải / mỗi thư mục — khớp máy chủ */
export const LESSON_FILES_PER_UPLOAD = 20;
export const FOLDER_MAX_FILES = 50;

/** Đuôi tệp máy chủ chặn (thực thi được / chạy script khi mở) — kiểm tra sớm ở giao diện (CS-24) */
const BLOCKED_EXTENSIONS = new Set([
  "exe", "msi", "bat", "cmd", "com", "scr", "ps1", "vbs", "sh", "jar", "apk", "js", "mjs", "html", "htm", "xhtml",
  "svg", "php", "hta", "wsf", "wsh", "wsc", "vbe", "jse", "cpl", "msc", "msp", "pif", "scf", "reg", "lnk", "inf",
  "dll", "shtml", "xht", "mht", "mhtml", "svgz", "xsl", "appx", "msix", "ps2", "psm1",
]);

/**
 * Kiểm tra tệp trước khi gửi (CS-24): rỗng, quá dung lượng, đuôi bị chặn. Trả câu báo lỗi tiếng Việt hoặc null.
 * Máy chủ vẫn kiểm tra lại (kể cả chữ ký tệp) — đây chỉ để báo sớm, không phải chờ tải xong mới biết lỗi.
 */
export function lessonFileProblem(file: File): string | null {
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  if (file.size === 0) return translate("lessonTypes.fileEmpty", { name: file.name });
  if (file.size > LESSON_FILE_MAX_BYTES) return translate("lessonTypes.fileTooLarge", { name: file.name, maxMb: LESSON_FILE_MAX_MB });
  if (ext && BLOCKED_EXTENSIONS.has(ext)) return translate("lessonTypes.fileBlocked", { ext, name: file.name });
  return null;
}
