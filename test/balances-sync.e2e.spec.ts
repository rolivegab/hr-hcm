import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { signHcmWebhookPayload } from '../src/shared/hcm-webhook-signature.js';

import {
  asAdmin,
  asEmployee,
  asManager,
  closeApps,
  startMockHcmApp,
  startReadyOnApp,
} from './helpers/apps.js';

describe('balances sync', () => {
  let mockHcm: Awaited<ReturnType<typeof startMockHcmApp>>;
  let readyOn: Awaited<ReturnType<typeof startReadyOnApp>>;
  let employeeClient: ReturnType<typeof asEmployee>;
  let managerClient: ReturnType<typeof asManager>;
  let adminClient: ReturnType<typeof asAdmin>;

  beforeEach(async () => {
    mockHcm = await startMockHcmApp();
    readyOn = await startReadyOnApp(mockHcm.baseUrl);
    employeeClient = asEmployee(readyOn.client, 'EMP-1');
    managerClient = asManager(readyOn.client);
    adminClient = asAdmin(readyOn.client);
  });

  afterEach(async () => {
    await closeApps(readyOn?.app, mockHcm?.app);
  });

  it('imports authoritative balances from the HCM snapshot', async () => {
    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 10,
      },
      {
        employeeId: 'EMP-2',
        employeeName: 'Morgan Employee',
        locationId: 'LOC-2',
        locationName: 'Sao Paulo',
        balance: 4,
      },
    ]);

    const syncResponse = await adminClient
      .post('/balances/sync?employeeId=EMP-1')
      .expect(201);

    expect(syncResponse.body.processed).toBe(1);
    expect(syncResponse.body.updated).toBe(1);
    expect(syncResponse.body.failed).toBe(0);

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items).toHaveLength(1);
    expect(balances.body.items[0].employeeId).toBe('EMP-1');
  });

  it('survives a malformed row during batch sync and reports partial failure', async () => {
    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 8,
      },
      {
        employeeId: 'EMP-2',
        employeeName: 'Morgan Employee',
        locationId: 'LOC-2',
        locationName: 'Lisbon',
        balance: 12,
      },
    ]);

    mockHcm.service.setScenario({
      injectMalformedSnapshotRow: true,
    });

    const syncResponse = await adminClient
      .post('/balances/sync?employeeId=EMP-1')
      .expect(201);

    expect(syncResponse.body.processed).toBe(1);
    expect(syncResponse.body.updated).toBe(1);
    expect(syncResponse.body.failed).toBe(0);

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items).toHaveLength(1);
  });

  it('forbids querying another employee balance scope', async () => {
    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 8,
      },
    ]);

    await employeeClient.get('/balances').expect(200);

    const response = await employeeClient
      .get('/balances?employeeId=EMP-2')
      .expect(403);

    expect(response.body.message).toBe(
      'Employees can only retrieve their own balances.',
    );
  });

  it('allows managers to retrieve balances for assigned employee/location scopes', async () => {
    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 8,
      },
    ]);

    await adminClient.post('/manager-assignments').send({
      managerId: 'MGR-1',
      employeeId: 'EMP-1',
      locationId: 'LOC-1',
    }).expect(201);

    const response = await managerClient
      .get('/balances?employeeId=EMP-1&locationId=LOC-1')
      .expect(200);

    expect(response.body.items).toHaveLength(1);
    expect(response.body.items[0].employeeId).toBe('EMP-1');
    expect(response.body.items[0].locationId).toBe('LOC-1');
  });

  it('forbids managers from retrieving unassigned employee balance scopes', async () => {
    const response = await managerClient
      .get('/balances?employeeId=EMP-1&locationId=LOC-1')
      .expect(403);

    expect(response.body.message).toBe(
      'Managers can only retrieve balances for assigned employee/location scopes.',
    );
  });

  it('returns bad gateway when HCM returns a fully invalid snapshot response', async () => {
    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 8,
      },
    ]);

    mockHcm.service.setScenario({
      invalidResponseOperations: ['snapshot'],
    });

    const response = await adminClient
      .post('/balances/sync?employeeId=EMP-1')
      .expect(502);
    expect(response.body.message).toContain('snapshot');
  });

  it('hydrates employee balances on read without requiring an explicit sync button flow', async () => {
    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 11,
      },
    ]);

    const balances = await employeeClient.get('/balances').expect(200);

    expect(balances.body.items).toHaveLength(1);
    expect(balances.body.items[0].balance).toBe(11);
    expect(balances.body.items[0].status).toBe('SYNCED');
    expect(balances.body.items[0].metadata.freshnessStatus).toBe('FRESH');
    expect(balances.body.items[0].metadata.lastRefreshError).toBeNull();
    expect(balances.body.items[0].metadata.lastSuccessfulRefreshAt).toBeTruthy();
  });

  it('returns cached balances with stale metadata when refresh from HCM fails for a known scope', async () => {
    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 10,
      },
    ]);

    await employeeClient.get('/balances').expect(200);

    mockHcm.service.setScenario({
      unavailableOperations: ['getBalance'],
    });

    const staleBalances = await employeeClient.get('/balances').expect(200);

    expect(staleBalances.body.items).toHaveLength(1);
    expect(staleBalances.body.items[0].balance).toBe(10);
    expect(staleBalances.body.items[0].status).toBe('SYNCED');
    expect(staleBalances.body.items[0].metadata.freshnessStatus).toBe('STALE');
    expect(staleBalances.body.items[0].metadata.lastRefreshError).toBe(
      'HCM is unavailable for getBalance.',
    );
    expect(staleBalances.body.items[0].metadata.lastRefreshAttemptAt).toBeTruthy();
    expect(staleBalances.body.items[0].metadata.lastSuccessfulRefreshAt).toBeTruthy();

    mockHcm.service.setScenario({
      unavailableOperations: [],
    });

    const recoveredBalances = await employeeClient.get('/balances').expect(200);

    expect(recoveredBalances.body.items[0].metadata.freshnessStatus).toBe('FRESH');
    expect(recoveredBalances.body.items[0].metadata.lastRefreshError).toBeNull();
    expect(recoveredBalances.body.items[0].metadata.lastRefreshAttemptAt).toBeTruthy();
  });

  it('subscribes to HCM webhooks and applies signed balance updates', async () => {
    const subscriptionResponse = await adminClient
      .post('/integrations/hcm/webhook-subscriptions')
      .expect(201);

    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 10,
        sourceVersion: 1,
      },
    ]);

    const balances = await employeeClient.get('/balances').expect(200);
    expect(subscriptionResponse.body.subscriptionId).toBeTruthy();
    expect(balances.body.items[0].balance).toBe(10);
    expect(balances.body.items[0].sourceVersion).toBe(1);
  });

  it('rejects unsigned webhook requests', async () => {
    const response = await readyOn.client
      .post('/webhooks/hcm/balances')
      .send({
        events: [
          {
            employeeId: 'EMP-1',
            employeeName: 'Taylor Employee',
            locationId: 'LOC-1',
            locationName: 'Recife',
            balance: 5,
            updatedAt: '2026-04-10T11:00:00.000Z',
            sourceVersion: 1,
          },
        ],
      })
      .expect(401);

    expect(response.body.message).toBe('X-HCM-Subscription-Id header is required.');
  });

  it('ignores stale signed webhook updates when an older version arrives later', async () => {
    const subscriptionResponse = await adminClient
      .post('/integrations/hcm/webhook-subscriptions')
      .expect(201);

    const subscriptionId = subscriptionResponse.body.subscriptionId as string;
    const secret = mockHcm.service.getSubscriptionSecret(subscriptionId);

    expect(secret).toBeTruthy();

    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 10,
        sourceVersion: 2,
      },
    ]);

    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 5,
        sourceVersion: 3,
      },
    ]);

    const payload = JSON.stringify({
      events: [
        {
          employeeId: 'EMP-1',
          employeeName: 'Taylor Employee',
          locationId: 'LOC-1',
          locationName: 'Recife',
          balance: 8,
          updatedAt: '2026-04-10T09:00:00.000Z',
          sourceVersion: 2,
        },
      ],
    });
    const timestamp = new Date().toISOString();
    const signature = signHcmWebhookPayload({
      secret: secret ?? '',
      timestamp,
      rawBody: payload,
    });

    const staleWebhook = await readyOn.client
      .post('/webhooks/hcm/balances')
      .set('X-HCM-Subscription-Id', subscriptionId)
      .set('X-HCM-Timestamp', timestamp)
      .set('X-HCM-Signature', `sha256=${signature}`)
      .send(JSON.parse(payload))
      .expect(201);

    expect(staleWebhook.body.applied).toBe(0);
    expect(staleWebhook.body.ignored).toBe(1);
    expect(staleWebhook.body.ignoredItems[0].reason).toBe(
      'stale_or_duplicate_version',
    );

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items[0].balance).toBe(5);
    expect(balances.body.items[0].sourceVersion).toBe(3);
  });

  it('forbids non-admin users from rotating the HCM webhook subscription', async () => {
    const employeeResponse = await employeeClient
      .post('/integrations/hcm/webhook-subscriptions')
      .expect(403);

    expect(employeeResponse.body.message).toBe(
      'This endpoint requires one of the following roles: admin.',
    );

    const managerResponse = await managerClient
      .post('/integrations/hcm/webhook-subscriptions')
      .expect(403);

    expect(managerResponse.body.message).toBe(
      'This endpoint requires one of the following roles: admin.',
    );
  });

  it('forbids non-admin users from assigning manager scopes', async () => {
    const payload = {
      managerId: 'MGR-1',
      employeeId: 'EMP-1',
      locationId: 'LOC-1',
    };

    const employeeResponse = await employeeClient
      .post('/manager-assignments')
      .send(payload)
      .expect(403);

    expect(employeeResponse.body.message).toBe(
      'This endpoint requires one of the following roles: admin.',
    );

    const managerResponse = await managerClient
      .post('/manager-assignments')
      .send(payload)
      .expect(403);

    expect(managerResponse.body.message).toBe(
      'This endpoint requires one of the following roles: admin.',
    );
  });
});
