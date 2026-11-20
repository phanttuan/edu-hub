import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import type { PrismaService } from '../../../database/prisma.service.js';
import type { AiService } from '../../ai/ai.service.js';
import { LearningFollowUpService } from './learning-follow-up.service.js';

function setup(status = 'ACTIVE') {
  const db = {
    course: { findUnique: vi.fn().mockResolvedValue({ status }) },
    learningFollowUp: { findFirst: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(),
  };
  const ai = {
    generateStructured: vi.fn(),
  };
  return { db, ai, service: new LearningFollowUpService(db as unknown as PrismaService, ai as unknown as AiService) };
}

describe('LearningFollowUpService', () => {
  it('retries a skill approval that collided with a concurrent one, then reports a conflict', async () => {
    const serialization = () => new Prisma.PrismaClientKnownRequestError('Serialization failure', { code: 'P2034', clientVersion: '7.10.0' });
    const s = setup();
    s.db.$transaction.mockRejectedValueOnce(serialization()).mockResolvedValueOnce(undefined);
    await expect(s.service.approveSkill(2n, 5n, 'Mảng')).resolves.toBeUndefined();
    expect(s.db.$transaction).toHaveBeenCalledTimes(2);

    const busy = setup();
    busy.db.$transaction.mockRejectedValue(serialization());
    await expect(busy.service.approveSkill(2n, 5n, 'Mảng')).rejects.toBeInstanceOf(ConflictException);
    expect(busy.db.$transaction).toHaveBeenCalledTimes(3);

    // Lỗi khác không bị nuốt hay thử lại
    const broken = setup();
    broken.db.$transaction.mockRejectedValue(new Error('boom'));
    await expect(broken.service.approveSkill(2n, 5n, 'Mảng')).rejects.toThrow('boom');
    expect(broken.db.$transaction).toHaveBeenCalledTimes(1);
  });

  it('blocks skill labels and quiz links in an archived course', async () => {
    const s = setup('ARCHIVED');
    await expect(s.service.suggestSkill(2n, 1n, 5n)).rejects.toBeInstanceOf(BadRequestException);
    await expect(s.service.approveSkill(2n, 5n, 'Mảng')).rejects.toBeInstanceOf(BadRequestException);
    await expect(s.service.link(2n, 1n, '3')).rejects.toBeInstanceOf(BadRequestException);
    expect(s.ai.generateStructured).not.toHaveBeenCalled();
    expect(s.db.$transaction).not.toHaveBeenCalled();
  });
});
