import { IsBoolean, IsOptional } from 'class-validator';

/** Body tùy chọn của thao tác có thể cho học viên đã xem đáp án làm lại (CS-12) */
export class AcknowledgeExposureDto {
  @IsOptional()
  @IsBoolean({ message: 'Xác nhận (acknowledgeAnswerExposure) phải là true/false' })
  acknowledgeAnswerExposure?: boolean;
}
