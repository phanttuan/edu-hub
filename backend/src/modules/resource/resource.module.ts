import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MulterModule } from '@nestjs/platform-express';
import {
  ResourceController,
  LessonResourceController,
} from './resource.controller.js';
import { ResourceService } from './resource.service.js';
import { CloudinaryService } from './cloudinary.service.js';
import { DatabaseModule } from '../../database/database.module.js';
import { ResourceUploadController } from './resource-upload.controller.js';
import { ResourceUploadService, resolveMaxFileBytes } from './resource-upload.service.js';

@Module({
  imports: [
    DatabaseModule,
    JwtModule.register({}),
    // Multer chặn tệp vượt UPLOAD_MAX_FILE_MB ngay khi nhận, không đợi ghi hết 100MB rồi mới kiểm tra
    MulterModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        limits: { fileSize: resolveMaxFileBytes(config.get<string>('UPLOAD_MAX_FILE_MB')) },
      }),
    }),
  ],
  controllers: [ResourceController, LessonResourceController, ResourceUploadController],
  providers: [ResourceService, CloudinaryService, ResourceUploadService],
  exports: [ResourceService, CloudinaryService, ResourceUploadService, MulterModule],
})
export class ResourceModule {}
