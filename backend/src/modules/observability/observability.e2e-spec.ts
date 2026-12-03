import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../app.module.js';
import { requestContextMiddleware } from '../../common/audit/request-context.js';

/** NC-A6 / NC-A3 / NC-A8: đường dẫn vận hành nằm ngoài tiền tố API, công khai; API việc nền / tải tệp cần đăng nhập */
describe('Ops endpoints (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.use(requestContextMiddleware);
    app.setGlobalPrefix('api/v1', { exclude: ['/', 'health', 'ready', 'metrics'] });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health and /ready answer without authentication, unwrapped, with a request id', async () => {
    const health = await request(app.getHttpServer()).get('/health').expect(200);
    expect(health.body).toMatchObject({ status: 'ok' });
    expect(health.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);

    const ready = await request(app.getHttpServer()).get('/ready');
    expect([200, 503]).toContain(ready.status);
    expect(ready.body.checks.database.status).toBe('ok');
  });

  it('GET /metrics serves Prometheus text (Bearer METRICS_TOKEN when configured, open outside production otherwise)', async () => {
    const token = process.env.METRICS_TOKEN?.trim();
    if (token) {
      await request(app.getHttpServer()).get('/metrics').expect(401);
      await request(app.getHttpServer()).get('/metrics').set('Authorization', 'Bearer wrong-token-xxxxxxxx').expect(401);
    }
    const req = request(app.getHttpServer()).get('/metrics');
    const res = await (token ? req.set('Authorization', `Bearer ${token}`) : req).expect(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.text).toContain('eduhub_');
  });

  it('job status and upload signing require a signed-in user', async () => {
    await request(app.getHttpServer()).get('/api/v1/jobs/1').expect(401);
    await request(app.getHttpServer()).delete('/api/v1/jobs/1').expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/uploads/sign')
      .send({ purpose: 'lesson-file', fileName: 'a.pdf', mimeType: 'application/pdf', fileSize: 10 })
      .expect(401);
  });
});
