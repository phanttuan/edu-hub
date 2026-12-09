/**
 * Đọc văn bản từ tệp của bài học để làm nguồn sinh câu hỏi (CH-157, phần mở rộng "thêm file").
 * Hỗ trợ PDF có lớp văn bản, Word (.docx) và tệp văn bản thuần; tệp scan dạng ảnh không đọc được.
 */

/** Tệp lớn hơn mức này không được tải về máy chủ để đọc */
export const SOURCE_FILE_MAX_BYTES = 10 * 1024 * 1024;
/** Chỉ đọc số trang đầu của PDF — đủ cho giới hạn đầu vào của AI, tránh tốn tài nguyên với tài liệu rất dài */
const PDF_MAX_PAGES = 40;

export type SourceFileKind = 'pdf' | 'docx' | 'text';

const EXTENSION_KIND: Record<string, SourceFileKind> = { pdf: 'pdf', docx: 'docx', txt: 'text', md: 'text' };
const MIME_KIND: Record<string, SourceFileKind> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'text',
  'text/markdown': 'text',
};

/** Loại tệp đọc được, xác định theo phần mở rộng trước rồi tới kiểu MIME; null nếu không hỗ trợ */
export function sourceFileKind(fileName: string, mimeType: string): SourceFileKind | null {
  const extension = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  return EXTENSION_KIND[extension] ?? MIME_KIND[mimeType.toLowerCase().split(';')[0].trim()] ?? null;
}

const tidy = (text: string) => text.normalize('NFC').split('\0').join('').replace(/\s+/g, ' ').trim();

/** Trích văn bản thuần từ nội dung tệp. Ném lỗi nếu tệp hỏng; trả chuỗi rỗng nếu tệp không có văn bản. */
export async function extractFileText(data: Uint8Array, kind: SourceFileKind, maxChars: number): Promise<string> {
  if (kind === 'text') return tidy(new TextDecoder('utf-8').decode(data)).slice(0, maxChars);

  if (kind === 'docx') {
    const mammoth = (await import('mammoth')).default;
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(data) });
    return tidy(value).slice(0, maxChars);
  }

  const { getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(data);
  try {
    let text = '';
    for (let number = 1; number <= Math.min(pdf.numPages, PDF_MAX_PAGES) && text.length < maxChars; number++) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      text += ' ' + content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
    }
    return tidy(text).slice(0, maxChars);
  } finally {
    // destroy() giải phóng hẳn tài liệu (kiểu của unpdf chỉ khai báo cleanup)
    const closable = pdf as unknown as { destroy?: () => Promise<void> };
    await (closable.destroy ? closable.destroy() : pdf.cleanup());
  }
}

/** Lý do không lấy được tệp nguồn — để báo đúng nguyên nhân cho giáo viên và ghi log có nghĩa */
export class SourceFileError extends Error {
  constructor(
    readonly code: 'NOT_FOUND' | 'TOO_LARGE' | 'DOWNLOAD_FAILED',
    readonly httpStatus?: number,
  ) {
    super(code);
    this.name = 'SourceFileError';
  }
}

/** Tải tệp về bộ nhớ với giới hạn dung lượng và thời gian; ném SourceFileError nếu không tải được */
export async function downloadLimited(url: string, maxBytes = SOURCE_FILE_MAX_BYTES, timeoutMs = 20_000): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
  } catch {
    throw new SourceFileError('DOWNLOAD_FAILED');
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    // 404 / 410: tệp đã bị gỡ khỏi kho lưu trữ (hoặc là dữ liệu mẫu không có tệp thật)
    throw new SourceFileError([404, 410].includes(response.status) ? 'NOT_FOUND' : 'DOWNLOAD_FAILED', response.status);
  }
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body.cancel().catch(() => undefined);
    throw new SourceFileError('TOO_LARGE');
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new SourceFileError('TOO_LARGE');
    }
    chunks.push(value);
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return data;
}
