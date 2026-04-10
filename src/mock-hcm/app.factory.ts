import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { MockHcmModule } from './mock-hcm.module.js';

export async function createMockHcmApp(): Promise<INestApplication> {
  const app = await NestFactory.create(MockHcmModule, {
    logger: false,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );

  return app;
}
