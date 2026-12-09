import { Global, type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { AuditLogService } from './audit-log.service.js';
import { requestContextMiddleware } from './request-context.js';

/** Global: mọi module gọi được AuditLogService mà không cần import (CS-47) */
@Global()
@Module({
  providers: [AuditLogService],
  exports: [AuditLogService],
})
export class AuditModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(requestContextMiddleware).forRoutes('*');
  }
}
