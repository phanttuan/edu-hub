import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  lessonCount: vi.fn(),
  announcementCount: vi.fn(),
  assignmentCount: vi.fn(),
  quizCount: vi.fn(),
  gradeCount: vi.fn(),
  questionBankCount: vi.fn(),
  questionChoiceCount: vi.fn(),
  disconnect: vi.fn(),
  resources: vi.fn(),
  destroy: vi.fn(),
}));

vi.mock('dotenv/config', () => ({}));
vi.mock('cloudinary', () => ({
  v2: { config: vi.fn(), api: { resources: mocks.resources }, uploader: { destroy: mocks.destroy } },
}));
vi.mock('../src/generated/prisma/client.js', () => ({
  PrismaClient: class {
    lesson = { count: mocks.lessonCount };
    announcement = { count: mocks.announcementCount };
    assignment = { count: mocks.assignmentCount };
    quiz = { count: mocks.quizCount };
    grade = { count: mocks.gradeCount };
    questionBank = { count: mocks.questionBankCount };
    questionChoice = { count: mocks.questionChoiceCount };
    $disconnect = mocks.disconnect;
  },
}));

describe('cleanup-content-images protects saved content images across all modules', () => {
  const originalArgv = process.argv;
  const publicId = 'classroom-hub/content-images/1/shared-image';

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:5432/unused');
    for (const key of ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']) vi.stubEnv(key, 'test');
    process.argv = [...originalArgv, '--apply'];
    vi.spyOn(console, 'log').mockImplementation(() => {});
    mocks.resources.mockResolvedValue({ resources: [{ public_id: publicId, created_at: '2020-01-01T00:00:00Z', bytes: 1024 }] });
    mocks.destroy.mockResolvedValue({ result: 'ok' });
    mocks.disconnect.mockResolvedValue(undefined);
    mocks.lessonCount.mockResolvedValue(0);
    mocks.announcementCount.mockResolvedValue(0);
    mocks.assignmentCount.mockResolvedValue(0);
    mocks.quizCount.mockResolvedValue(0);
    mocks.gradeCount.mockResolvedValue(0);
    mocks.questionBankCount.mockResolvedValue(0);
    mocks.questionChoiceCount.mockResolvedValue(0);
  });

  afterEach(() => {
    process.argv = originalArgv;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([
    { ref: 'lessonCount', deleted: false },
    { ref: 'announcementCount', deleted: false },
    { ref: 'assignmentCount', deleted: false },
    { ref: 'quizCount', deleted: false },
    { ref: 'gradeCount', deleted: false },
    { ref: 'questionBankCount', deleted: false },
    { ref: 'questionChoiceCount', deleted: false },
    { ref: null, deleted: true },
  ] as const)('deletes only unreferenced images (%j)', async ({ ref, deleted }) => {
    if (ref) mocks[ref].mockResolvedValue(1);

    await import('./cleanup-content-images.js');
    await vi.waitFor(() => expect(mocks.disconnect).toHaveBeenCalledOnce());

    expect(mocks.destroy).toHaveBeenCalledTimes(deleted ? 1 : 0);
  });
});
