import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import bcrypt from 'bcrypt';
import { AuthService } from './auth.service.js';

describe('Auth locked account regression (mocked dependencies)', () => {
  let service: AuthService;
  let db: any;
  let res: any;
  beforeEach(() => {
    db = {
      user: {
        findUnique: vi
          .fn()
          .mockResolvedValue({
            id: 2n,
            email: 'user@test.local',
            passwordHash: 'hash',
            status: 'LOCKED',
          }),
        update: vi.fn(),
      },
      refreshToken: {
        findUnique: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        create: vi.fn(),
      },
    };
    const jwt: any = {
      verify: vi.fn().mockReturnValue({ sub: '2', jti: '3' }),
      sign: vi.fn(),
    };
    const config: any = {
      get: (key: string) =>
        key.includes('SECRET') ? 'test-secret' : undefined,
    };
    service = new AuthService(db, jwt, config, {} as any);
    res = { cookie: vi.fn(), clearCookie: vi.fn() };
    vi.spyOn(bcrypt, 'compare').mockImplementation(async () => true);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it('blocks password login for locked user without issuing tokens', async () => {
    await expect(
      service.login({ email: 'user@test.local', password: 'password' }, res),
    ).rejects.toThrow(ForbiddenException);
    expect(db.refreshToken.create).not.toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
  });
  it('blocks Google login for locked user before profile mutation or tokens', async () => {
    vi.spyOn(service as any, 'verifyGoogleToken').mockResolvedValue({
      email: 'user@test.local',
      picture: 'new-avatar',
    });
    db.user.findUnique.mockResolvedValue({
      id: 2n,
      passwordHash: 'GOOGLE_OAUTH:id',
      status: 'LOCKED',
    });
    await expect(
      service.googleLogin({ idToken: 'mock-google-token' }, res),
    ).rejects.toThrow(ForbiddenException);
    expect(db.user.update).not.toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
  });
  it('blocks refresh while locked', async () => {
    await expect(service.refreshToken('old-token', res)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(db.refreshToken.update).not.toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
  });
  it('unlock does not resurrect a revoked refresh token', async () => {
    db.user.findUnique.mockResolvedValue({ id: 2n, status: 'ACTIVE' });
    db.refreshToken.findUnique.mockResolvedValue({
      id: 3n,
      userId: 2n,
      revoked: true,
      expiresAt: new Date(Date.now() + 60000),
    });
    await expect(service.refreshToken('old-token', res)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(db.refreshToken.update).not.toHaveBeenCalled();
    expect(db.refreshToken.updateMany).not.toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
  });
  it('only one of two concurrent refreshes wins; the loser keeps cookies intact', async () => {
    db.user.findUnique.mockResolvedValue({ id: 2n, status: 'ACTIVE' });
    db.refreshToken.findUnique.mockResolvedValue({
      id: 3n,
      userId: 2n,
      revoked: false,
      tokenHash: 'hash',
      expiresAt: new Date(Date.now() + 60000),
    });
    // Request khác đã thu hồi bản ghi giữa lúc đọc và lúc ghi
    db.refreshToken.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.refreshToken('old-token', res)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(db.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { id: 3n, revoked: false },
      data: { revoked: true },
    });
    expect(db.refreshToken.create).not.toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
    expect(res.clearCookie).not.toHaveBeenCalled();
  });
});
