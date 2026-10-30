import { describe, it, expect } from 'vitest';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { UpdateGradeConfigDto } from './update-grade-config.dto.js';

describe('UpdateGradeConfigDto', () => {
  it('validates valid weights within [0, 100]', async () => {
    const dto = plainToInstance(UpdateGradeConfigDto, {
      assignmentWeight: 40,
      quizWeight: 60,
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  it('rejects missing or empty fields', async () => {
    const dto = plainToInstance(UpdateGradeConfigDto, {});
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThanOrEqual(2);
  });

  it('rejects weights outside [0, 100]', async () => {
    const dto = plainToInstance(UpdateGradeConfigDto, {
      assignmentWeight: -5,
      quizWeight: 105,
    });
    const errors = await validate(dto);
    expect(errors.length).toBe(2);
  });

  it('rejects numbers with more than 2 decimal places', async () => {
    const dto = plainToInstance(UpdateGradeConfigDto, {
      assignmentWeight: 33.333,
      quizWeight: 66.667,
    });
    const errors = await validate(dto);
    expect(errors.length).toBe(2);
  });
});
