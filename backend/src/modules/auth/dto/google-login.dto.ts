import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class GoogleLoginDto {
  @IsNotEmpty({ message: 'Thiếu mã xác thực Google.' })
  @IsString({ message: 'Mã xác thực Google không hợp lệ.' })
  @MaxLength(4096, { message: 'Mã xác thực Google không hợp lệ.' })
  idToken: string;
}
