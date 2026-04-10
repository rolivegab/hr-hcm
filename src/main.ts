import 'reflect-metadata';

import { createReadyOnApp } from './app.factory.js';
import { readAppConfigFromEnv } from './config/app-config.js';

async function bootstrap(): Promise<void> {
  const config = readAppConfigFromEnv();
  const app = await createReadyOnApp(config);
  await app.listen(config.port);
}

void bootstrap();
