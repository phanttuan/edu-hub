import { HttpException } from '@nestjs/common';

const ERRORS = {
  AI_DISABLED: [503, 'Tính năng AI hiện chưa được bật.'],
  AI_INPUT_INVALID: [400, 'Dữ liệu gửi cho AI không hợp lệ hoặc quá dài.'],
  AI_RATE_LIMITED: [429, 'Bạn đã đạt giới hạn gọi AI. Vui lòng thử lại sau.'],
  AI_TIMEOUT: [504, 'AI phản hồi quá thời gian chờ. Vui lòng thử lại.'],
  AI_PROVIDER_UNAVAILABLE: [503, 'Dịch vụ AI hiện không khả dụng. Vui lòng thử lại sau.'],
  AI_INVALID_OUTPUT: [502, 'AI trả về kết quả không hợp lệ. Vui lòng thử lại.'],
  AI_LOG_UNAVAILABLE: [503, 'Không thể ghi nhận lần gọi AI. Vui lòng thử lại sau.'],
} as const;
export type AiErrorCode = keyof typeof ERRORS;

export class AiException extends HttpException {
  constructor(readonly code: AiErrorCode, retryAfterSeconds?: number) {
    const [status, message] = ERRORS[code];
    super({ message, errors: { code, ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds: String(retryAfterSeconds) }) } }, status);
  }
}
