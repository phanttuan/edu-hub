import { Transform } from 'class-transformer';
import { ArrayMinSize, IsArray, IsNotEmpty, Matches } from 'class-validator';

export class ReorderDto {
  @IsArray({ message: 'Danh sách sắp xếp không hợp lệ' })
  @ArrayMinSize(1, { message: 'Danh sách sắp xếp không được rỗng' })
  @IsNotEmpty({ message: 'Danh sách sắp xếp không được để trống' })
  // Chấp nhận cả số lẫn chuỗi từ client, chuẩn hóa về chuỗi rồi kiểm tra là số nguyên dương
  // (tránh BigInt('abc') ném lỗi 500 trong service)
  @Transform(({ value }) =>
    Array.isArray(value) ? value.map((v) => (typeof v === 'number' ? String(v) : v)) : value,
  )
  @Matches(/^[1-9]\d*$/, { each: true, message: 'Mã trong danh sách không hợp lệ' })
  itemIds: string[];
}
