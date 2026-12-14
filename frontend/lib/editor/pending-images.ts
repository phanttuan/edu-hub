const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const BLOB_URL_RE = /blob:[^"'\s<>)]+/g;

/** Bản đồ `blob:` URL tạm -> File gốc chờ tải lên khi người dùng nhấn lưu/gửi biểu mẫu */
const pendingFiles = new Map<string, File>();
/** Lưu URL đã tải xong theo đối tượng File để nếu lưu lỗi và thử lại sẽ không tải trùng */
const uploadedByFile = new WeakMap<File, string>();

/**
 * Kiểm tra định dạng/dung lượng ảnh và tạo `blob:` URL xem trước ngay tại trình duyệt,
 * chưa tải lên Cloudinary cho tới khi biểu mẫu được gửi.
 */
export function stagePendingImage(file: File): string {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error("Chỉ hỗ trợ ảnh PNG, JPG, GIF hoặc WebP.");
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error("Dung lượng ảnh tối đa là 10 MB.");
  }
  const blobUrl = URL.createObjectURL(file);
  pendingFiles.set(blobUrl, file);
  return blobUrl;
}

/**
 * Tìm các `blob:` URL còn tồn tại trong HTML, tải lên kho lưu trữ và thay thế bằng URL thật.
 * Những ảnh đã bị xóa khỏi nội dung trước khi gửi sẽ không bao giờ bị tải lên.
 */
export async function resolvePendingImages(
  html: string,
  uploader: (file: File) => Promise<string>,
): Promise<string> {
  if (!html) return html;
  const matches = html.match(BLOB_URL_RE);
  if (!matches) return html;

  const urls = Array.from(new Set(matches)).filter((u) => pendingFiles.has(u));
  if (urls.length === 0) return html;

  const resolvedPairs: Array<[string, string]> = [];
  for (const blobUrl of urls) {
    const file = pendingFiles.get(blobUrl);
    if (!file) continue;
    let remoteUrl = uploadedByFile.get(file);
    if (!remoteUrl) {
      remoteUrl = await uploader(file);
      uploadedByFile.set(file, remoteUrl);
    }
    resolvedPairs.push([blobUrl, remoteUrl]);
  }

  let nextHtml = html;
  for (const [blobUrl, remoteUrl] of resolvedPairs) {
    nextHtml = nextHtml.split(blobUrl).join(remoteUrl);
    pendingFiles.delete(blobUrl);
    URL.revokeObjectURL(blobUrl);
  }
  return nextHtml;
}
