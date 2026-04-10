import 'reflect-metadata';

import { createMockHcmApp } from './app.factory.js';

async function bootstrap(): Promise<void> {
  const port = Number(process.env.MOCK_HCM_PORT ?? '4100');
  const app = await createMockHcmApp();
  await app.listen(port);
}

void bootstrap();
