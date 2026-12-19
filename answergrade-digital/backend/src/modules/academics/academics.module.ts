import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AcademicsController } from './academics.controller.js';
import { AcademicsService } from './academics.service.js';
import { AcademicsGuard } from './academics.guard.js';
@Module({
  imports: [AuthModule],
  controllers: [AcademicsController],
  providers: [AcademicsService, AcademicsGuard],
})
export class AcademicsModule {}
