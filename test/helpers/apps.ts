import type { INestApplication } from '@nestjs/common';
import request, { type Test } from 'supertest';

import { UserRoles, type UserRole } from '../../src/auth/authenticated-request.js';
import { createReadyOnApp } from '../../src/app.factory.js';
import { createMockHcmApp } from '../../src/mock-hcm/app.factory.js';
import { MockHcmService } from '../../src/mock-hcm/mock-hcm.service.js';

export interface StartedReadyOnApp {
  app: INestApplication;
  client: ReturnType<typeof request>;
}

export interface StartedMockHcmApp {
  app: INestApplication;
  client: ReturnType<typeof request>;
  baseUrl: string;
  service: MockHcmService;
}

export async function startMockHcmApp(): Promise<StartedMockHcmApp> {
  const app = await createMockHcmApp();
  await app.listen(0);

  const address = app.getHttpServer().address();
  if (!address || typeof address === 'string') {
    throw new Error('Unable to determine mock HCM server address.');
  }

  return {
    app,
    client: request(app.getHttpServer()),
    baseUrl: `http://127.0.0.1:${address.port}`,
    service: app.get(MockHcmService),
  };
}

export async function startReadyOnApp(
  hcmBaseUrl: string,
): Promise<StartedReadyOnApp> {
  const app = await createReadyOnApp({
    port: 0,
    databasePath: ':memory:',
    hcmBaseUrl,
  });
  await app.listen(0);

  return {
    app,
    client: request(app.getHttpServer()),
  };
}

export async function closeApps(
  ...apps: Array<INestApplication | undefined>
): Promise<void> {
  for (const app of apps) {
    if (app) {
      await app.close();
    }
  }
}

export function asEmployee(
  client: ReturnType<typeof request>,
  employeeId: string,
): {
  get: (url: string) => Test;
  post: (url: string) => Test;
} {
  return asUser(client, employeeId, [UserRoles.Employee]);
}

export function asManager(
  client: ReturnType<typeof request>,
  userId = 'MGR-1',
): {
  get: (url: string) => Test;
  post: (url: string) => Test;
} {
  return asUser(client, userId, [UserRoles.Manager]);
}

export function asAdmin(
  client: ReturnType<typeof request>,
  userId = 'ADMIN-1',
): {
  get: (url: string) => Test;
  post: (url: string) => Test;
} {
  return asUser(client, userId, [UserRoles.Admin]);
}

export function asUser(
  client: ReturnType<typeof request>,
  userId: string,
  roles: UserRole[],
): {
  get: (url: string) => Test;
  post: (url: string) => Test;
} {
  const roleHeader = roles.join(',');

  return {
    get: (url: string) =>
      client
        .get(url)
        .set('X-User-Id', userId)
        .set('X-User-Roles', roleHeader),
    post: (url: string) =>
      client
        .post(url)
        .set('X-User-Id', userId)
        .set('X-User-Roles', roleHeader),
  };
}
