import { Transform } from 'class-transformer';
import { IsBoolean } from 'class-validator';

export class UpdateNotificationDto {
  /**
   * true: đánh dấu đã đọc, false: đánh dấu chưa đọc.
   * Lấy giá trị gốc trong body: ValidationPipe bật enableImplicitConversion sẽ ép mọi chuỗi
   * (kể cả "false") thành true, nên chỉ nhận đúng kiểu boolean của JSON.
   */
  @Transform(({ obj }: { obj: Record<string, unknown> }) => obj.read)
  @IsBoolean({ message: 'Trạng thái đã đọc không hợp lệ' })
  read!: boolean;
}
