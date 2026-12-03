import { Global, Module } from '@nestjs/common';
import { FileUploads } from '../../common/files/file-uploads.js';
import { CloudinaryFileUploadsService } from './cloudinary-file-uploads.service.js';
import { UploadsController } from './uploads.controller.js';

/**
 * Tải tệp thẳng lên kho (NC-A8). Global: API nghiệp vụ tiêm `FileUploads` để `consume` tệp trong giao dịch của mình.
 * Không phụ thuộc ResourceModule (gọi SDK Cloudinary trực tiếp) để ResourceModule tiêm lại được mà không vòng.
 */
@Global()
@Module({
  controllers: [UploadsController],
  providers: [{ provide: FileUploads, useClass: CloudinaryFileUploadsService }],
  exports: [FileUploads],
})
export class UploadsModule {}
