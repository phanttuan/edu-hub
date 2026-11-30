import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { currentRequestContext } from '../audit/request-context.js';
import { captureServerError } from '../observability/sentry.js';
import { routeTemplate } from '../observability/http-observability.js';

/** Lỗi Prisma đã biết mà service chưa tự bắt → mã HTTP + thông báo an toàn (không lộ tên bảng / cột) */
const PRISMA_ERROR_RESPONSES: Record<string, { status: number; message: string }> = {
  // Trùng khóa duy nhất: thường do hai thao tác cùng lúc (tạo trùng, sắp xếp đồng thời)
  P2002: {
    status: HttpStatus.CONFLICT,
    message: 'Dữ liệu vừa được thay đổi bởi một thao tác khác hoặc đã tồn tại. Vui lòng tải lại và thử lại.',
  },
  // Vi phạm khóa ngoại: đối tượng liên quan không còn, hoặc quan hệ Restrict chặn xóa vì còn bài nộp /
  // lượt làm / điểm (CS-63). Lưới an toàn — các đường xóa nên tự kiểm tra trước và báo lỗi cụ thể hơn.
  P2003: {
    status: HttpStatus.CONFLICT,
    message:
      'Không thể thực hiện vì còn dữ liệu liên quan (bài nộp, lượt làm, điểm…) hoặc dữ liệu liên quan không còn tồn tại.',
  },
  // Xung đột ghi / lỗi tuần tự hóa giao dịch: hai thao tác sửa cùng dữ liệu một lúc (CS-66)
  P2034: { status: HttpStatus.CONFLICT, message: 'Dữ liệu vừa thay đổi, vui lòng thử lại.' },
  // Giao dịch hết thời gian / không mở được — cơ sở dữ liệu đang bận, lỗi tạm thời (CS-66)
  P2028: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message: 'Hệ thống đang bận nên chưa xử lý kịp yêu cầu. Vui lòng thử lại sau ít phút.',
  },
  // Bản ghi cần sửa / xóa không còn
  P2025: { status: HttpStatus.NOT_FOUND, message: 'Dữ liệu không tồn tại hoặc đã bị xóa.' },
  // Giá trị quá dài / vượt miền giá trị của cột
  P2000: { status: HttpStatus.BAD_REQUEST, message: 'Giá trị nhập vào vượt quá giới hạn cho phép.' },
  P2020: { status: HttpStatus.BAD_REQUEST, message: 'Giá trị nhập vào vượt quá giới hạn cho phép.' },
};

function safeStringify(value: unknown): string {
  try {
    const s = JSON.stringify(value);
    return typeof s === 'string' ? s : String(value);
  } catch {
    return String(value);
  }
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Đã có lỗi xảy ra trên hệ thống. Vui lòng thử lại sau.';
    let errors: Record<string, string> | string[] | undefined = undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();

      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object' && res !== null) {
        const resObj = res as Record<string, any>;
        message = resObj.message || exception.message;

        // Nếu là lỗi validation từ ValidationPipe (mảng string hoặc object)
        if (Array.isArray(resObj.message)) {
          message = 'Dữ liệu không hợp lệ. Vui lòng kiểm tra lại.';
          const fieldErrors: Record<string, string> = {};

          for (const msg of resObj.message) {
            if (typeof msg === 'string') {
              // Parse các message dạng "email must be an email" hoặc tương tự
              const firstWord = msg.split(' ')[0];
              if (!fieldErrors[firstWord]) {
                fieldErrors[firstWord] = msg;
              }
            }
          }
          errors = Object.keys(fieldErrors).length > 0 ? fieldErrors : resObj.message;
        } else if (resObj.errors) {
          errors = resObj.errors;
        }
      }
      // HttpException 5xx (vd. InternalServerErrorException do code tự ném) là lỗi máy chủ thật → phải có log
      if (status >= 500) {
        this.logger.error(
          `${request.method} ${(request.originalUrl || request.url || '').split('?')[0]} -> ${status}: ${exception.message}`,
          exception.stack,
        );
      }
    } else if (
      exception instanceof Prisma.PrismaClientKnownRequestError &&
      PRISMA_ERROR_RESPONSES[exception.code]
    ) {
      // Lỗi ràng buộc dữ liệu do hai thao tác chạy đồng thời hoặc dữ liệu vừa bị xóa: đây là lỗi phía
      // yêu cầu (409 / 404 / 400), không phải lỗi máy chủ — trả mã đúng thay vì 500 chung chung.
      ({ status, message } = PRISMA_ERROR_RESPONSES[exception.code]);
      // 503 tạm thời: gợi ý máy khách thử lại sau vài giây
      if (status === HttpStatus.SERVICE_UNAVAILABLE) response.setHeader('Retry-After', '5');
      this.logger.warn(
        `${request.method} ${(request.originalUrl || request.url || '').split('?')[0]} -> ${status} (Prisma ${exception.code})`,
      );
    } else if (exception instanceof Error) {
      this.logger.error(`Unhandled Exception: ${exception.message}`, exception.stack);
    } else {
      // SDK bên thứ ba (vd. Cloudinary) đôi khi reject object thường thay vì Error
      this.logger.error(
        `Unhandled non-Error exception: ${request.method} ${request.url} -> ${status}: ${safeStringify(exception)}`,
      );
    }

    // NC-A6: lỗi máy chủ (5xx) gửi lên Sentry nếu đã cấu hình — kèm mã yêu cầu để đối chiếu nhật ký
    if (status >= 500) {
      captureServerError(exception, {
        requestId: currentRequestContext()?.requestId,
        userId: (request as Request & { user?: { id?: string | number | bigint } }).user?.id,
        method: request.method,
        route: routeTemplate(request),
        statusCode: status,
      });
    }

    // Chỉ trả về pathname, không kèm query string (tránh phản chiếu token / tham số nhạy cảm trong phản hồi lỗi)
    const path = (request.originalUrl || request.url || '').split('?')[0];

    response.status(status).json({
      success: false,
      statusCode: status,
      message,
      errors,
      timestamp: new Date().toISOString(),
      path,
    });
  }
}
