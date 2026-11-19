import { IsString, Matches, MaxLength } from 'class-validator';

export class CreateLearningFollowUpDto {
  @IsString()
  @MaxLength(100)
  key!: string;

  @Matches(/^[a-f0-9]{64}$/)
  revision!: string;

  @IsString()
  @Matches(/\S/)
  @MaxLength(1000)
  action!: string;
}

export class LinkLearningQuizDto {
  @Matches(/^[1-9]\d{0,18}$/)
  quizId!: string;
}

export class ApproveLearningSkillDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  name!: string;
}
