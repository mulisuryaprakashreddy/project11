import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestLensModule } from 'nestlens';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { DatabaseModule } from './infrastructure/database/database.module.js';
import { nestLensConfig } from './infrastructure/telemetry/nestlens.config.js';
import { AcademicsModule } from './modules/academics/academics.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { ExamsModule } from './modules/exams/exams.module.js';
import { ExtractionModule } from './modules/extraction/extraction.module.js';
import { ManagementModule } from './modules/management/management.module.js';
import { SheetsModule } from './modules/sheets/sheets.module.js';
import { SubjectsModule } from './modules/subjects/subjects.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    NestLensModule.forRoot(nestLensConfig()),
    AuthModule,
    ExtractionModule,
    AcademicsModule,
    SubjectsModule,
    ManagementModule,
    ExamsModule,
    SheetsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
