import { describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../../../database/prisma.service.js';
import type { AiService } from '../../ai/ai.service.js';
import { LearningFollowUpService } from './learning-follow-up.service.js';

const snapshot = {
  questionId: '5',
  content: 'Câu gốc: map trả về gì?',
  questionType: 'SINGLE',
  choices: [
    { id: '1', content: 'Mảng mới', isCorrect: true, orderIndex: 1 },
    { id: '2', content: 'Mảng gốc', isCorrect: false, orderIndex: 2 },
  ],
  skill: { id: '9', name: 'Mảng' },
};

function setup(status = 'ACTIVE', objective: unknown = { id: 40n, content: 'Vận dụng phương thức map', bloomLevel: 'APPLY' }) {
  const db = {
    course: { findUnique: vi.fn().mockResolvedValue({ status }) },
    quizQuestion: {
      findFirst: vi.fn().mockResolvedValue({ questionSnapshot: snapshot, quizId: 3n, quiz: { status: 'PUBLISHED' }, question: { objective } }),
    },
    learningFollowUp: { findFirst: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(),
  };
  const ai = {
    generateStructured: vi.fn().mockResolvedValue({
      data: { content: 'Câu mới?', explanation: 'Vì map tạo mảng mới.', choices: [{ content: 'X', isCorrect: true }, { content: 'Y', isCorrect: false }] },
      requestId: '7',
    }),
  };
  return { db, ai, service: new LearningFollowUpService(db as unknown as PrismaService, ai as unknown as AiService) };
}

describe('LearningFollowUpService', () => {
  it('keeps the source question objective and Bloom level for the review question', async () => {
    const s = setup();
    const draft = await s.service.draftQuestion(2n, 1n, 5n);
    expect(s.ai.generateStructured.mock.calls[0][0].input).toMatchObject({ objective: 'Vận dụng phương thức map', bloomLevel: 'APPLY', skill: 'Mảng' });
    expect(draft).toMatchObject({ objectiveId: '40', kind: 'SINGLE', explanation: 'Vì map tạo mảng mới.' });

    const plain = setup('ACTIVE', null);
    await expect(plain.service.draftQuestion(2n, 1n, 5n)).resolves.toMatchObject({ objectiveId: null });
    expect(plain.ai.generateStructured.mock.calls[0][0].input).not.toHaveProperty('bloomLevel');
  });

  it('blocks AI drafting, skill labels and quiz links in an archived course', async () => {
    const s = setup('ARCHIVED');
    await expect(s.service.draftQuestion(2n, 1n, 5n)).rejects.toBeInstanceOf(BadRequestException);
    await expect(s.service.suggestSkill(2n, 1n, 5n)).rejects.toBeInstanceOf(BadRequestException);
    await expect(s.service.approveSkill(2n, 5n, 'Mảng')).rejects.toBeInstanceOf(BadRequestException);
    await expect(s.service.link(2n, 1n, '3')).rejects.toBeInstanceOf(BadRequestException);
    expect(s.ai.generateStructured).not.toHaveBeenCalled();
    expect(s.db.$transaction).not.toHaveBeenCalled();
  });
});
