import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  asEmployee,
  closeApps,
  startMockHcmApp,
  startReadyOnApp,
} from './helpers/apps.js';

describe('balances sync', () => {
  let mockHcm: Awaited<ReturnType<typeof startMockHcmApp>>;
  let readyOn: Awaited<ReturnType<typeof startReadyOnApp>>;
  let employeeClient: ReturnType<typeof asEmployee>;

  beforeEach(async () => {
    mockHcm = await startMockHcmApp();
    readyOn = await startReadyOnApp(mockHcm.baseUrl);
    employeeClient = asEmployee(readyOn.client, 'EMP-1');
  });

  afterEach(async () => {
    await closeApps(readyOn?.app, mockHcm?.app);
  });

  it('imports authoritative balances from the HCM snapshot', async () => {
    mockHcm.service.upsertBalances([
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

    const syncResponse = await employeeClient.post('/balances/sync').expect(201);

    expect(syncResponse.body.processed).toBe(1);
    expect(syncResponse.body.updated).toBe(1);
    expect(syncResponse.body.failed).toBe(0);

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items).toHaveLength(1);
    expect(balances.body.items[0].employeeId).toBe('EMP-1');
  });

  it('survives a malformed row during batch sync and reports partial failure', async () => {
    mockHcm.service.upsertBalances([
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

    const syncResponse = await employeeClient.post('/balances/sync').expect(201);

    expect(syncResponse.body.processed).toBe(1);
    expect(syncResponse.body.updated).toBe(1);
    expect(syncResponse.body.failed).toBe(0);

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items).toHaveLength(1);
  });

  it('forbids querying another employee balance scope', async () => {
    mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 8,
      },
    ]);

    await employeeClient.post('/balances/sync').expect(201);

    const response = await employeeClient
      .get('/balances?employeeId=EMP-2')
      .expect(403);

    expect(response.body.message).toBe(
      'Employees can only retrieve their own balances.',
    );
  });

  it('returns bad gateway when HCM returns a fully invalid snapshot response', async () => {
    mockHcm.service.upsertBalances([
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

    const response = await employeeClient.post('/balances/sync').expect(502);
    expect(response.body.message).toContain('snapshot');
  });

  it('accepts public HCM webhook updates and applies newer versions', async () => {
    mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 10,
        sourceVersion: 1,
      },
    ]);

    await employeeClient.post('/balances/sync').expect(201);

    const webhookResponse = await readyOn.client
      .post('/webhooks/hcm/balances')
      .send({
        events: [
          {
            employeeId: 'EMP-1',
            employeeName: 'Taylor Employee',
            locationId: 'LOC-1',
            locationName: 'Recife',
            balance: 6,
            updatedAt: '2026-04-10T10:00:00.000Z',
            sourceVersion: 2,
          },
        ],
      })
      .expect(201);

    expect(webhookResponse.body.applied).toBe(1);
    expect(webhookResponse.body.ignored).toBe(0);

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items[0].balance).toBe(6);
    expect(balances.body.items[0].sourceVersion).toBe(2);
  });

  it('ignores stale webhook updates when an older version arrives later', async () => {
    mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 10,
        sourceVersion: 2,
      },
    ]);

    await employeeClient.post('/balances/sync').expect(201);

    await readyOn.client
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
            sourceVersion: 3,
          },
        ],
      })
      .expect(201);

    const staleWebhook = await readyOn.client
      .post('/webhooks/hcm/balances')
      .send({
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
      })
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
});
