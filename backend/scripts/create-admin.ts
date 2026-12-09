/**
 * Tạo (hoặc nâng quyền) tài khoản quản trị viên từ biến môi trường — cách duy nhất để có admin ở production (CS-41).
 *
 *   ADMIN_EMAIL=admin@truong.edu.vn ADMIN_PASSWORD='MatKhau@Manh123' ADMIN_FULL_NAME='Quản trị hệ thống' npm run admin:create
 *
 * - Mật khẩu phải theo đúng chính sách như form đăng ký (≥ 8 ký tự, có chữ hoa, chữ thường, chữ số).
 * - Tài khoản được đánh dấu mustChangePassword: lần đăng nhập đầu phải đổi mật khẩu (mật khẩu đã nằm trong
 *   lịch sử lệnh / biến môi trường của máy chạy script).
 * - Email đã có tài khoản: chỉ nâng lên ADMIN khi có ADMIN_PROMOTE_EXISTING=true (tránh vô tình chiếm tài khoản).
 * - Không in mật khẩu ra màn hình.
 */
import { existsSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { UserRole, UserStatus } from '../src/generated/prisma/enums.js';
import { buildPoolConfig } from '../src/database/prisma.service.js';
import { PASSWORD_HASH_ROUNDS, passwordPolicyError } from '../src/modules/auth/password-policy.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function fail(message: string): never {
  console.error(`❌ ${message}`);
  process.exit(1);
}

// Đọc .env nếu có (biến đã đặt sẵn trong môi trường được ưu tiên)
if (existsSync('.env')) process.loadEnvFile('.env');

const email = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD ?? '';
const fullName = (process.env.ADMIN_FULL_NAME ?? 'Quản trị hệ thống').trim();
const promoteExisting = process.env.ADMIN_PROMOTE_EXISTING === 'true';

if (!email || !EMAIL_PATTERN.test(email)) fail('Thiếu hoặc sai ADMIN_EMAIL (vd. admin@truong.edu.vn).');
if (!password) fail('Thiếu ADMIN_PASSWORD.');
const policyError = passwordPolicyError(password);
if (policyError) fail(`ADMIN_PASSWORD không đạt chính sách: ${policyError}`);
if (fullName.length < 2 || fullName.length > 100) fail('ADMIN_FULL_NAME phải từ 2 đến 100 ký tự.');
if (!process.env.DATABASE_URL) fail('Thiếu DATABASE_URL.');

const prisma = new PrismaClient({ adapter: new PrismaPg(buildPoolConfig(process.env.DATABASE_URL!)) });

try {
  const passwordHash = await bcrypt.hash(password, PASSWORD_HASH_ROUNDS);
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } });

  if (existing) {
    if (!promoteExisting) {
      fail(
        `Email ${email} đã có tài khoản (vai trò ${existing.role}). Đặt ADMIN_PROMOTE_EXISTING=true nếu muốn nâng tài khoản này lên quản trị viên và đặt lại mật khẩu.`,
      );
    }
    await prisma.$transaction([
      prisma.user.update({
        where: { id: existing.id },
        data: {
          role: UserRole.ADMIN,
          status: UserStatus.ACTIVE,
          lockReason: null,
          passwordHash,
          mustChangePassword: true,
        },
      }),
      // Mật khẩu đổi → các phiên cũ không còn hiệu lực
      prisma.refreshToken.updateMany({
        where: { userId: existing.id, revoked: false },
        data: { revoked: true, revokedAt: new Date() },
      }),
      prisma.auditLog.create({
        data: {
          actorId: null,
          actorType: 'SYSTEM',
          action: 'USER_ROLE_CHANGED',
          entityType: 'User',
          entityId: existing.id,
          beforeData: { role: existing.role },
          afterData: { role: UserRole.ADMIN, source: 'admin:create' },
        },
      }),
    ]);
    console.log(`✅ Đã nâng ${email} lên quản trị viên. Lần đăng nhập đầu sẽ phải đổi mật khẩu.`);
  } else {
    const user = await prisma.user.create({
      data: {
        email,
        fullName,
        passwordHash,
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
        mustChangePassword: true,
      },
      select: { id: true },
    });
    await prisma.auditLog.create({
      data: {
        actorId: null,
        actorType: 'SYSTEM',
        action: 'USER_INVITED',
        entityType: 'User',
        entityId: user.id,
        afterData: { email, role: UserRole.ADMIN, source: 'admin:create' },
      },
    });
    console.log(`✅ Đã tạo quản trị viên ${email}. Lần đăng nhập đầu sẽ phải đổi mật khẩu.`);
  }
} finally {
  await prisma.$disconnect();
}
