import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private available = false;
  async onModuleInit() {
    if (!process.env.DATABASE_URL) return;
    try { await this.$connect(); this.available = true; } catch (error) { console.warn('Database unavailable; API started without a database connection.', error instanceof Error ? error.message : error); }
  }
  isAvailable() { return this.available; }
  async onModuleDestroy() { await this.$disconnect(); }
}
