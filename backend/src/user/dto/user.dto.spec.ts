import { describe, it, expect } from 'vitest';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { UpdateProfileDto } from './update-profile.dto.js';
import { ChangePasswordDto } from './change-password.dto.js';

describe('User DTOs Validation', () => {
  describe('UpdateProfileDto', () => {
    it('should pass with valid full name', async () => {
      const dto = plainToInstance(UpdateProfileDto, { fullName: 'Nguyễn Văn A' });
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('should fail when fullName is too short or empty', async () => {
      const dto = plainToInstance(UpdateProfileDto, { fullName: 'A' });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
    });

    it('should accept http(s) avatarUrl and empty string (clear avatar)', async () => {
      const valid = plainToInstance(UpdateProfileDto, {
        fullName: 'Nguyễn Văn A',
        avatarUrl: 'https://res.cloudinary.com/demo/image/upload/avatar.png',
      });
      expect((await validate(valid)).length).toBe(0);

      const cleared = plainToInstance(UpdateProfileDto, { fullName: 'Nguyễn Văn A', avatarUrl: '' });
      expect((await validate(cleared)).length).toBe(0);
    });

    it('should reject javascript:/blob: avatarUrl and overly long URL', async () => {
      const js = plainToInstance(UpdateProfileDto, { fullName: 'Nguyễn Văn A', avatarUrl: 'javascript:alert(1)' });
      expect((await validate(js)).length).toBeGreaterThan(0);

      const blob = plainToInstance(UpdateProfileDto, {
        fullName: 'Nguyễn Văn A',
        avatarUrl: 'blob:http://localhost:3000/5c3a7b1e',
      });
      expect((await validate(blob)).length).toBeGreaterThan(0);

      const tooLong = plainToInstance(UpdateProfileDto, {
        fullName: 'Nguyễn Văn A',
        avatarUrl: `https://example.com/${'a'.repeat(500)}.png`,
      });
      expect((await validate(tooLong)).length).toBeGreaterThan(0);
    });
  });

  describe('ChangePasswordDto', () => {
    it('should pass with valid password payload', async () => {
      const dto = plainToInstance(ChangePasswordDto, {
        currentPassword: 'oldPassword123',
        newPassword: 'NewPassword456',
      });
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('should fail when newPassword is less than 8 characters', async () => {
      const dto = plainToInstance(ChangePasswordDto, {
        currentPassword: 'oldPassword123',
        newPassword: '123',
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
    });

    it('should fail when newPassword lacks uppercase/lowercase/digit (same policy as register)', async () => {
      const dto = plainToInstance(ChangePasswordDto, {
        currentPassword: 'oldPassword123',
        newPassword: 'alllowercase',
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
    });
  });
});
