import { TransformInterceptor } from '../../../common/interceptors/transform.interceptor.js';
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
  const plans = {
    get: vi.fn(),
    requestSuggest: vi.fn(),
    apply: vi.fn(),
    stageFile: vi.fn(),
    deleteStagedFile: vi.fn(),
  };
  const course = { findUnique: vi.fn() };
  beforeEach(async () => {
    vi.clearAllMocks();
    course.findUnique.mockResolvedValue({
      id: 2n,
      ownerId: 1n,
      status: 'ACTIVE',
    });
    plans.get.mockResolvedValue({
      course: { id: '2', status: 'ACTIVE' },
      plan: null,
    });
    plans.requestSuggest.mockResolvedValue({ jobId: '77', joined: false });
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
    app.useGlobalInterceptors(new TransformInterceptor());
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
    expect(plans.requestSuggest).not.toHaveBeenCalled();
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
      .expect(201)
      .expect((res) =>
        expect(res.body.data).toEqual({ replayed: false, plan: { id: '10' } }),
      );
    expect(plans.apply).toHaveBeenCalledWith(1n, 2n, { applyKey: 'example' });
    plans.apply.mockResolvedValue({ replayed: true, plan: { id: '10' } });
    await request(app.getHttpServer())
      .post('/courses/2/teaching-plan/apply')
      .set('x-test-role', 'TEACHER')
      .send({})
      .expect(200)
      .expect((res) =>
        expect(res.body.data).toEqual({ replayed: true, plan: { id: '10' } }),
      );
    await request(app.getHttpServer())
      .get('/courses/2/teaching-plan')
      .set('x-test-role', 'TEACHER')
      .expect(200)
      .expect((res) => {
        expect(res.body.data).toEqual({
          course: { id: '2', status: 'ACTIVE' },
          plan: null,
        });
        expect(res.body.data.course.status).toBe('ACTIVE');
        expect(res.body.success).toBe(true);
      });
    await request(app.getHttpServer())
      .post('/courses/2/teaching-plan/suggest')
      .set('x-test-role', 'TEACHER')
      .send({})
      .expect(202)
      .expect((res) => expect(res.body.data).toEqual({ jobId: '77' }));
  });
  it('only bypasses the suggestion cache for an explicit refresh', async () => {
    for (const [suffix, refresh] of [
      ['', false],
      ['?refresh=false', false],
      ['?refresh=true', true],
    ] as const) {
      await request(app.getHttpServer())
        .post(`/courses/2/teaching-plan/suggest${suffix}`)
        .set('x-test-role', 'TEACHER')
        .send({})
        .expect(202);
      expect(plans.requestSuggest).toHaveBeenLastCalledWith(1n, 2n, {}, refresh);
    }
    await request(app.getHttpServer())
      .post('/courses/2/teaching-plan/suggest?refresh=invalid')
      .set('x-test-role', 'TEACHER')
      .send({})
      .expect(400);
    expect(plans.requestSuggest).toHaveBeenCalledTimes(3);
  });
  it('guards upload/delete routes before processing any files', async () => {
    for (const role of ['STUDENT', 'ADMIN']) {
      await request(app.getHttpServer())
        .post('/courses/2/teaching-plan/items/lesson/files')
        .set('x-test-role', role)
        .expect(403);
      await request(app.getHttpServer())
        .delete('/courses/2/teaching-plan/files')
        .set('x-test-role', role)
        .send({ token: 'fake' })
        .expect(403);
    }
    await request(app.getHttpServer())
      .post('/courses/2/teaching-plan/items/lesson/files')
      .set('x-test-role', 'TEACHER')
      .set('x-test-id', '3')
      .expect(403);
    expect(plans.stageFile).not.toHaveBeenCalled();
    expect(plans.deleteStagedFile).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .delete('/courses/2/teaching-plan/files')
      .set('x-test-role', 'TEACHER')
      .send({ token: 123 })
      .expect(400);
    // NC-A8: tệp đã tải thẳng lên kho gửi bằng JSON { uploadIds }
    plans.stageFile.mockResolvedValue([{ token: 't', fileName: 'a.pdf' }]);
    await request(app.getHttpServer())
      .post('/courses/2/teaching-plan/items/lesson/files')
      .set('x-test-role', 'TEACHER')
      .send({ uploadIds: ['u-1', ' u-1 ', 'u-2'] })
      .expect(201);
    expect(plans.stageFile).toHaveBeenLastCalledWith(1n, 2n, 'lesson', [], ['u-1', 'u-2']);
    await request(app.getHttpServer())
      .post('/courses/2/teaching-plan/items/lesson/files')
      .set('x-test-role', 'TEACHER')
      .send({ uploadIds: 'u-1' })
      .expect(400);
    expect(plans.stageFile).toHaveBeenCalledTimes(1);
    plans.deleteStagedFile.mockResolvedValue({ message: 'Removed' });
    await request(app.getHttpServer())
      .delete('/courses/2/teaching-plan/files')
      .set('x-test-role', 'TEACHER')
      .send({ token: 'signed' })
      .expect(200);
    expect(plans.deleteStagedFile).toHaveBeenCalledWith(1n, 2n, 'signed');
  });
});
