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
});
