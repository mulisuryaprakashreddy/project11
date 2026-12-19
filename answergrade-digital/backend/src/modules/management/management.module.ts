import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { ManagementController } from './management.controller.js';
import { ManagementService } from './management.service.js';
@Module({
  imports: [AuthModule],
  controllers: [ManagementController],
  providers: [ManagementService, AuthGuard],
})
export class ManagementModule {}
