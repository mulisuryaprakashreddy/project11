import { Injectable } from '@nestjs/common';
import { PrismaService } from './infrastructure/database/prisma.service.js';
import { ExtractionService } from './modules/extraction/extraction.service.js';

@Injectable()
export class AppService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly extraction: ExtractionService,
  ) {}

  /** What a monitor or the person installing the server needs to know. Never includes secrets or paths. */
  async health() {
    const database = await this.prisma.$queryRaw`SELECT 1`.then(() => true, () => false);
    const worker = this.extraction.pythonFound();
    return {
      status: database && worker ? 'ok' : 'degraded',
      database: database ? 'ok' : 'unreachable',
      worker: worker ? 'ok' : 'Python for the workers was not found (see OCR_PYTHON)',
      jobsWaiting: this.extraction.waiting,
    };
  }
}
