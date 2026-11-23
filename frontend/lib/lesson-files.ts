/** Tệp AI đọc được để sinh câu hỏi: PDF có lớp văn bản, Word (.docx), tệp văn bản — tối đa 10 MB (khớp với backend) */
const READABLE_FILE = /\.(pdf|docx|txt|md)$/i;
const READABLE_FILE_MAX_BYTES = 10 * 1024 * 1024;

/** Tên tệp đầu tiên của bài học mà AI đọc được; undefined nếu bài không có tệp phù hợp */
export function readableLessonFile(resources?: { fileName: string; fileSizeBytes: string }[]) {
  return resources?.find((r) => READABLE_FILE.test(r.fileName) && Number(r.fileSizeBytes) <= READABLE_FILE_MAX_BYTES)?.fileName;
}
