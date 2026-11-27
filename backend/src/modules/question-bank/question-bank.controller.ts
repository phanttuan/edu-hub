import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { QuestionBankService } from './question-bank.service.js';
import { CreateQuestionDto } from './dto/create-question.dto.js';
import { UpdateQuestionDto } from './dto/update-question.dto.js';
import { CreateQuestionSetDto } from './dto/create-question-set.dto.js';
import { UpdateQuestionSetDto } from './dto/update-question-set.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UserRole } from '../../generated/prisma/enums.js';
import type { RequestWithUser } from '../../common/interfaces/request-with-user.interface.js';

function parseId(raw: string, label: string): bigint {
  if (!/^[1-9]\d*$/.test(raw.trim())) {
    throw new BadRequestException(`${label} không hợp lệ`);
  }
  return BigInt(raw.trim());
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.TEACHER)
@Controller('question-bank')
export class QuestionBankController {
  constructor(private readonly questionBankService: QuestionBankService) {}

  // ==================== BỘ CÂU HỎI ====================
  // Các route tĩnh "sets" phải khai báo trước ":id" để không bị nuốt route.

  @Get('sets')
  async listSets(@Req() req: RequestWithUser) {
    const data = await this.questionBankService.findSets(
      BigInt(req.user!.id),
    );
    return { message: 'Lấy danh sách bộ câu hỏi thành công', data };
  }

  @Post('sets')
  @HttpCode(HttpStatus.CREATED)
  async createSet(
    @Req() req: RequestWithUser,
    @Body() dto: CreateQuestionSetDto,
  ) {
    const data = await this.questionBankService.createSet(
      BigInt(req.user!.id),
      dto,
    );
    return { message: 'Tạo bộ câu hỏi thành công', data };
  }

  @Patch('sets/:setId')
  async updateSet(
    @Req() req: RequestWithUser,
    @Param('setId') setId: string,
    @Body() dto: UpdateQuestionSetDto,
  ) {
    const data = await this.questionBankService.updateSet(
      BigInt(req.user!.id),
      parseId(setId, 'Mã bộ câu hỏi (setId)'),
      dto,
    );
    return { message: 'Đổi tên bộ câu hỏi thành công', data };
  }

  @Delete('sets/:setId')
  async removeSet(
    @Req() req: RequestWithUser,
    @Param('setId') setId: string,
  ) {
    const data = await this.questionBankService.removeSet(
      BigInt(req.user!.id),
      parseId(setId, 'Mã bộ câu hỏi (setId)'),
    );
    return { message: 'Xóa bộ câu hỏi thành công', data };
  }

  // ==================== CÂU HỎI ====================

  /** Câu hỏi thuộc ngân hàng của chính giáo viên đang đăng nhập */
  /** Mục tiêu học tập của các khóa đang dạy — để gắn câu hỏi với mục tiêu (khai báo trước ':id') */
  @Get('objectives')
  async listObjectives(@Req() req: RequestWithUser) {
    return {
      message: 'Mục tiêu học tập có thể gắn với câu hỏi',
      data: await this.questionBankService.listObjectives(BigInt(req.user!.id)),
    };
  }

  @Get()
  async listQuestions(
    @Req() req: RequestWithUser,
    @Query('search') search?: string,
    @Query('questionType') questionType?: string,
    @Query('setId') setId?: string,
    @Query('unfiled') unfiled?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    // CS-17: phân trang phía máy chủ; CS-18: status=HIDDEN xem câu đã ẩn
    const upper = status?.trim().toUpperCase();
    if (upper && upper !== 'ACTIVE' && upper !== 'HIDDEN') {
      throw new BadRequestException('Trạng thái lọc (status) phải là ACTIVE hoặc HIDDEN');
    }
    const toInt = (raw: string | undefined, label: string) => {
      if (raw === undefined || raw === '') return undefined;
      if (!/^[1-9]\d{0,5}$/.test(raw.trim())) throw new BadRequestException(`${label} phải là số nguyên dương`);
      return Number(raw.trim());
    };
    const data = await this.questionBankService.findAll(
      BigInt(req.user!.id),
      search,
      questionType,
      setId,
      unfiled === 'true',
      {
        status: upper as 'ACTIVE' | 'HIDDEN' | undefined,
        page: toInt(page, 'Số trang (page)'),
        limit: toInt(limit, 'Số câu mỗi trang (limit)'),
      },
    );
    return { message: 'Lấy ngân hàng câu hỏi thành công', data };
  }

  @Get(':id')
  async getQuestion(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
  ) {
    const data = await this.questionBankService.findOne(
      BigInt(req.user!.id),
      parseId(id, 'Mã câu hỏi'),
    );
    return { message: 'Lấy câu hỏi thành công', data };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createQuestion(
    @Req() req: RequestWithUser,
    @Body() dto: CreateQuestionDto,
  ) {
    const data = await this.questionBankService.create(
      BigInt(req.user!.id),
      dto,
    );
    return { message: 'Tạo câu hỏi thành công', data };
  }

  @Patch(':id')
  async updateQuestion(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Body() dto: UpdateQuestionDto,
  ) {
    const data = await this.questionBankService.update(
      BigInt(req.user!.id),
      parseId(id, 'Mã câu hỏi'),
      dto,
    );
    return { message: 'Cập nhật câu hỏi thành công', data };
  }

  /** Lịch sử phiên bản của câu hỏi (CS-18) */
  @Get(':id/versions')
  async listVersions(@Req() req: RequestWithUser, @Param('id') id: string) {
    const data = await this.questionBankService.findVersions(BigInt(req.user!.id), parseId(id, 'Mã câu hỏi'));
    return { message: 'Lấy lịch sử phiên bản thành công', data };
  }

  /** Khôi phục câu hỏi đã ẩn (CS-18) */
  @Post(':id/restore')
  @HttpCode(HttpStatus.OK)
  async restoreQuestion(@Req() req: RequestWithUser, @Param('id') id: string) {
    const data = await this.questionBankService.restore(BigInt(req.user!.id), parseId(id, 'Mã câu hỏi'));
    return { message: 'Đã khôi phục câu hỏi', data };
  }

  /** Ẩn câu hỏi; `?force=true` khi giáo viên đã xác nhận câu đang nằm trong đề nháp (CS-18) */
  @Delete(':id')
  async removeQuestion(
    @Req() req: RequestWithUser,
    @Param('id') id: string,
    @Query('force') force?: string,
  ) {
    const data = await this.questionBankService.remove(
      BigInt(req.user!.id),
      parseId(id, 'Mã câu hỏi'),
      force === 'true',
    );
    return { message: 'Xóa câu hỏi thành công', data };
  }
}
