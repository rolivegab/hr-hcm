import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { ZodValidationPipe } from '../shared/zod-validation.js';
import { MockHcmModule } from './mock-hcm.module.js';

export async function createMockHcmApp(): Promise<INestApplication> {
  const app = await NestFactory.create(MockHcmModule, {
    logger: false,
  });

  app.useGlobalPipes(new ZodValidationPipe());

  return app;
}
