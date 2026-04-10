import { ZodValidationPipe } from './shared/zod-validation.js';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';

import { AppModule } from './app.module.js';
import type { AppConfig } from './config/app-config.js';

export async function createReadyOnApp(
  config: AppConfig,
): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.register(config), {
    logger: false,
  });

  app.useGlobalPipes(new ZodValidationPipe());

  return app;
}
