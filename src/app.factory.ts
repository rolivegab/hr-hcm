import { NestFactory, Reflector } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';

import { AppModule } from './app.module.js';
import { EmployeeHeaderGuard } from './auth/employee-header.guard.js';
import type { AppConfig } from './config/app-config.js';
import { ZodValidationPipe } from './shared/zod-validation.js';

export async function createReadyOnApp(
  config: AppConfig,
): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.register(config), {
    logger: false,
    rawBody: true,
  });

  app.useGlobalPipes(new ZodValidationPipe());
  app.useGlobalGuards(new EmployeeHeaderGuard(app.get(Reflector)));

  return app;
}
