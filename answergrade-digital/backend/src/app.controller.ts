import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppService } from './app.service.js';

@ApiTags('health')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('health')
  @ApiOperation({ summary: 'Is the server able to work: database reachable, Python worker present. No sign-in needed.' })
  async health() {
    const state = await this.appService.health();
    if (state.status !== 'ok') throw new ServiceUnavailableException(state);
    return state;
  }
}
