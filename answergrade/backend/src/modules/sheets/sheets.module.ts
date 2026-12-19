import { Module } from '@nestjs/common';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { ExamsModule } from '../exams/exams.module.js';
import { SheetsController, StudentsController } from './sheets.controller.js';
import { JudgeService } from './judge.service.js';
import { SheetsService } from './sheets.service.js';

@Module({
  imports: [AuthModule, ExamsModule],
  controllers: [StudentsController, SheetsController],
  providers: [SheetsService, JudgeService, AuthGuard],
})
export class SheetsModule {}
