import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  HttpStatus,
} from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants.js';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { Prisma } from '../../generated/prisma/client.js';

/**
 * Hàm đệ quy chuyển đổi tất cả BigInt sang string để JSON.stringify không bị lỗi.
 * Prisma Decimal → chuỗi số ("10.50"); nếu duyệt như object thường sẽ ra các trường nội bộ (d, e, s).
 */
export function serializeBigInt(obj: any): any {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === 'bigint') return obj.toString();
  if (Prisma.Decimal.isDecimal(obj)) return obj.toString();
  if (Array.isArray(obj)) return obj.map(serializeBigInt);
  if (typeof obj === 'object' && !(obj instanceof Date)) {
    const newObj: Record<string, any> = {};
    for (const key of Object.keys(obj)) {
      newObj[key] = serializeBigInt(obj[key]);
    }
    return newObj;
  }
  return obj;
}

export interface ApiResponse<T> {
  success: boolean;
  statusCode: number;
  message?: string;
  data: T;
  timestamp: string;
}

@Injectable()
export class TransformInterceptor<T>
  implements NestInterceptor<T, ApiResponse<T>>
{
  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<ApiResponse<T>> {
    // Nest chỉ đặt mã trạng thái (201 cho POST, hoặc @HttpCode) SAU khi interceptor chạy xong,
    // nên đọc res.statusCode ở đây luôn ra 200 → tự tính giống cách Nest tính.
    const req = context.switchToHttp().getRequest<{ method?: string }>();
    const explicit = Reflect.getMetadata(HTTP_CODE_METADATA, context.getHandler()) as number | undefined;
    const statusCode =
      explicit ?? (req?.method === 'POST' ? HttpStatus.CREATED : HttpStatus.OK);

    return next.handle().pipe(
      map((raw) => {
        const serialized = serializeBigInt(raw);

        // Nếu handler đã trả về cấu trúc dạng { message, data, ... }
        if (
          serialized &&
          typeof serialized === 'object' &&
          'message' in serialized &&
          'data' in serialized
        ) {
          return {
            success: true,
            statusCode,
            message: serialized.message,
            data: serialized.data,
            timestamp: new Date().toISOString(),
          };
        }

        if (
          serialized &&
          typeof serialized === 'object' &&
          'message' in serialized &&
          !('data' in serialized)
        ) {
          const { message, ...rest } = serialized;
          return {
            success: true,
            statusCode,
            message,
            data: Object.keys(rest).length > 0 ? rest : null,
            timestamp: new Date().toISOString(),
          };
        }

        return {
          success: true,
          statusCode,
          data: serialized,
          timestamp: new Date().toISOString(),
        };
      }),
    );
  }
}
