/** NC-A8: tải tệp thẳng lên kho lưu trữ — `import { directUpload } from "@/lib/upload"` */
export {
  MAX_CHUNK_ATTEMPTS,
  UploadError,
  contentRange,
  directUpload,
  isRetryableStatus,
  planChunks,
  type DirectUploadDeps,
  type DirectUploadOptions,
  type DirectUploadResult,
  type SignedUpload,
  type UploadPurpose,
  type UploadProgressInfo,
  type UploadableFile,
  type XhrLike,
} from "./direct-upload";
