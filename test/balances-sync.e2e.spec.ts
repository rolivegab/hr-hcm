import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { closeApps, startMockHcmApp, startReadyOnApp } from './helpers/apps.js';

describe('balances sync', () => {
  let mockHcm: Awaited<ReturnType<typeof startMockHcmApp>>;
  let readyOn: Awaited<ReturnType<typeof startReadyOnApp>>;

  beforeEach(async () => {
    mockHcm = await startMockHcmApp();
    readyOn = await startReadyOnApp(mockHcm.baseUrl);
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
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-2',
        locationName: 'Sao Paulo',
        balance: 4,
      },
    ]);

    const syncResponse = await readyOn.client.post('/balances/sync').expect(201);

    expect(syncResponse.body.processed).toBe(2);
    expect(syncResponse.body.updated).toBe(2);
    expect(syncResponse.body.failed).toBe(0);

    const balances = await readyOn.client.get('/balances').expect(200);
    expect(balances.body.items).toHaveLength(2);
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

    const syncResponse = await readyOn.client.post('/balances/sync').expect(201);

    expect(syncResponse.body.processed).toBe(3);
    expect(syncResponse.body.updated).toBe(2);
    expect(syncResponse.body.failed).toBe(1);
    expect(syncResponse.body.errors[0]).toContain('row 2');

    const balances = await readyOn.client.get('/balances').expect(200);
    expect(balances.body.items).toHaveLength(2);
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

    const response = await readyOn.client.post('/balances/sync').expect(502);
    expect(response.body.message).toContain('snapshot');
  });
});
