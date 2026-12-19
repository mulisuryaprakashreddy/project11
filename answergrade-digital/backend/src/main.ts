import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { NestLensLogger } from 'nestlens';
import { AppModule } from './app.module.js';
import { checkEnvironment, configureApp } from './app.setup.js';
import { nestLensConfig } from './infrastructure/telemetry/nestlens.config.js';

async function bootstrap() {
  checkEnvironment();
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.useBodyParser('json', { limit: '5mb' });
  app.enableShutdownHooks();
  if (nestLensConfig().enabled) app.useLogger(app.get(NestLensLogger));
  configureApp(app);

  // Swagger UI: always in development; in production only when SWAGGER=true
  if (process.env.NODE_ENV !== 'production' || process.env.SWAGGER === 'true') {
    const config = new DocumentBuilder()
      .setTitle('Student Answer Evaluator API')
      .setDescription('Question paper extraction, handwritten sheet reading and marking. See docs/api/README.md.')
      .setVersion('2.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
  }
  await app.listen(process.env.PORT ?? 3020);
}
await bootstrap();
