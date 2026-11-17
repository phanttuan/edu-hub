import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import {
  UnauthorizedException,
  type ExecutionContext,
  type INestApplication,
} from '@nestjs/common';
import request from 'supertest';
import { TeachingPlanController } from './teaching-plan.controller.js';
import { TeachingPlanService } from './teaching-plan.service.js';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../../common/guards/roles.guard.js';
import { CourseOwnerGuard } from '../../../common/guards/course-owner.guard.js';
import type { PrismaService } from '../../../database/prisma.service.js';

describe('Teaching plan HTTP (real role/owner guards; mocked authentication and DB)', () => {
  let app: INestApplication;
  const plans = { get: vi.fn(), suggest: vi.fn(), apply: vi.fn() };
  const course = { findUnique: vi.fn() };
  beforeEach(async () => {
    vi.clearAllMocks();
    course.findUnique.mockResolvedValue({
      id: 2n,
      ownerId: 1n,
      status: 'ACTIVE',
    });
    plans.get.mockResolvedValue({ plan: null });
    plans.suggest.mockResolvedValue({ proposal: [] });
    plans.apply.mockResolvedValue({ replayed: false, plan: { id: '10' } });
    const module = await Test.createTestingModule({
      controllers: [TeachingPlanController],
      providers: [{ provide: TeachingPlanService, useValue: plans }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate(context: ExecutionContext) {
          const req = context.switchToHttp().getRequest();
          if (!req.headers['x-test-role']) throw new UnauthorizedException();
          req.user = {
            id: req.headers['x-test-id'] ?? '1',
            role: req.headers['x-test-role'],
          };
          return true;
        },
      })
      .overrideGuard(RolesGuard)
      .useValue(new RolesGuard(new Reflector()))
      .overrideGuard(CourseOwnerGuard)
      .useValue(new CourseOwnerGuard({ course } as unknown as PrismaService))
      .compile();
    app = module.createNestApplication();
    await app.init();
  });
  afterEach(async () => {
    await app?.close();
  });

  it('requires authentication and blocks student/admin/other teacher on all routes', async () => {
    for (const suffix of ['', '/suggest', '/apply']) {
      const send = () =>
        suffix
          ? request(app.getHttpServer())
              .post(`/courses/2/teaching-plan${suffix}`)
              .send({})
          : request(app.getHttpServer()).get('/courses/2/teaching-plan');
      await send().expect(401);
      await send().set('x-test-role', 'STUDENT').expect(403);
      await send().set('x-test-role', 'ADMIN').expect(403);
      await send()
        .set('x-test-role', 'TEACHER')
        .set('x-test-id', '3')
        .expect(403);
    }
    expect(plans.get).not.toHaveBeenCalled();
    expect(plans.suggest).not.toHaveBeenCalled();
    expect(plans.apply).not.toHaveBeenCalled();
  });

  it('validates course id and missing course before dispatch', async () => {
    await request(app.getHttpServer())
      .get('/courses/nope/teaching-plan')
      .set('x-test-role', 'TEACHER')
      .expect(400);
    course.findUnique.mockResolvedValue(null);
    await request(app.getHttpServer())
      .get('/courses/2/teaching-plan')
      .set('x-test-role', 'TEACHER')
      .expect(404);
  });

  it('returns 201 for first apply and 200 for replay, scoped to authenticated owner', async () => {
    await request(app.getHttpServer())
      .post('/courses/2/teaching-plan/apply')
      .set('x-test-role', 'TEACHER')
      .send({ applyKey: 'example' })
      .expect(201);
    expect(plans.apply).toHaveBeenCalledWith(1n, 2n, { applyKey: 'example' });
    plans.apply.mockResolvedValue({ replayed: true, plan: { id: '10' } });
    await request(app.getHttpServer())
      .post('/courses/2/teaching-plan/apply')
      .set('x-test-role', 'TEACHER')
      .send({})
      .expect(200);
    await request(app.getHttpServer())
      .get('/courses/2/teaching-plan')
      .set('x-test-role', 'TEACHER')
      .expect(200, { data: { plan: null } });
    await request(app.getHttpServer())
      .post('/courses/2/teaching-plan/suggest')
      .set('x-test-role', 'TEACHER')
      .send({})
      .expect(200);
  });
});
