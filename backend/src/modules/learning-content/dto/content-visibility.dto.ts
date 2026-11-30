import { IsBoolean, IsIn } from 'class-validator';

export class ContentVisibilityDto {
  @IsIn(['module', 'assignment', 'quiz'])
  kind!: 'module' | 'assignment' | 'quiz';

  @IsBoolean()
  hidden!: boolean;
}
