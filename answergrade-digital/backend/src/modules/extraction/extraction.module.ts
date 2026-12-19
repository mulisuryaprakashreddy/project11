import { Controller, Get, Global, Module, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../../common/guards/auth.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import { ExtractionService } from './extraction.service.js';

@ApiTags('extraction')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('extraction')
class ExtractionController {
  constructor(private readonly service: ExtractionService) {}

  @Get('models')
  @ApiOperation({ summary: 'Models on this server and whether each one is installed' })
  models() {
    return this.service.models();
  }
}

@Global()
@Module({
  imports: [AuthModule],
  controllers: [ExtractionController],
  providers: [ExtractionService, AuthGuard],
  exports: [ExtractionService],
})
export class ExtractionModule {}
