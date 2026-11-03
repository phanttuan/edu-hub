import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  lessonCount: vi.fn(),
  announcementCount: vi.fn(),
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
    $disconnect = mocks.disconnect;
  },
}));

describe('cleanup-content-images protects saved announcement images', () => {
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
  });

  afterEach(() => {
    process.argv = originalArgv;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([
    { lessons: 0, announcements: 1, deleted: false },
    { lessons: 1, announcements: 0, deleted: false },
    { lessons: 0, announcements: 0, deleted: true },
  ])('deletes only unreferenced images: %j', async ({ lessons, announcements, deleted }) => {
    mocks.lessonCount.mockResolvedValue(lessons);
    mocks.announcementCount.mockResolvedValue(announcements);

    await import('./cleanup-content-images.js');
    await vi.waitFor(() => expect(mocks.disconnect).toHaveBeenCalledOnce());

    expect(mocks.destroy).toHaveBeenCalledTimes(deleted ? 1 : 0);
    if (!lessons) {
      expect(mocks.announcementCount).toHaveBeenCalledWith({ where: { content: { contains: publicId } } });
    }
  });
});
