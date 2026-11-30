import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsString, MaxLength, Min } from 'class-validator';
import type { SignUploadInput, UploadPurpose } from '../../../common/files/file-uploads.js';
import { UPLOAD_PURPOSES } from '../../../common/files/upload-rules.js';

export class SignUploadDto implements SignUploadInput {
  @IsIn(UPLOAD_PURPOSES as UploadPurpose[], { message: 'Mục đích tải tệp không hợp lệ' })
  purpose: UploadPurpose;

  @IsString({ message: 'Tên tệp không hợp lệ' })
  @IsNotEmpty({ message: 'Tên tệp không được để trống' })
  @MaxLength(255, { message: 'Tên tệp tối đa 255 ký tự' })
  fileName: string;

  @IsString({ message: 'Loại tệp không hợp lệ' })
  @MaxLength(100, { message: 'Loại tệp không hợp lệ' })
  mimeType: string;

  @Type(() => Number)
  @IsInt({ message: 'Dung lượng tệp không hợp lệ' })
  @Min(1, { message: 'Tệp rỗng' })
  fileSize: number;
}
