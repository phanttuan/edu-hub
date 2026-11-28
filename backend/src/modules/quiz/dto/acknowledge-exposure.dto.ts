import { IsBoolean, IsOptional } from 'class-validator';

/** Body tùy chọn của thao tác có thể cho học viên đã xem đáp án làm lại (CS-12) */
export class AcknowledgeExposureDto {
  @IsOptional()
  @IsBoolean({ message: 'Xác nhận lộ đáp án không hợp lệ' })
  acknowledgeAnswerExposure?: boolean;
}
