import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class GoogleLoginDto {
  @IsNotEmpty({ message: 'Google ID Token không được để trống.' })
  @IsString({ message: 'Google ID Token phải là chuỗi ký tự.' })
  @MaxLength(4096, { message: 'Google ID Token không hợp lệ.' })
  idToken: string;
}
