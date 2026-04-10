import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  asEmployee,
  asManager,
  closeApps,
  startMockHcmApp,
  startReadyOnApp,
} from './helpers/apps.js';

describe('time-off lifecycle', () => {
  let mockHcm: Awaited<ReturnType<typeof startMockHcmApp>>;
  let readyOn: Awaited<ReturnType<typeof startReadyOnApp>>;
  let employeeClient: ReturnType<typeof asEmployee>;
  let managerClient: ReturnType<typeof asManager>;

  beforeEach(async () => {
    mockHcm = await startMockHcmApp();
    readyOn = await startReadyOnApp(mockHcm.baseUrl);
    employeeClient = asEmployee(readyOn.client, 'EMP-1');
    managerClient = asManager(readyOn.client);

    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 10,
      },
    ]);

    await employeeClient.post('/balances/sync').expect(201);
  });

  afterEach(async () => {
    await closeApps(readyOn?.app, mockHcm?.app);
  });

  it('creates and approves a request without double deducting on repeated approval', async () => {
    const createResponse = await employeeClient
      .post('/time-off')
      .send({
        employeeId: 'EMP-1',
        locationId: 'LOC-1',
        amount: 3,
      })
      .expect(201);

    const requestId = createResponse.body.request.id as string;

    const firstApproval = await managerClient
      .post(`/time-off/${requestId}/approve`)
      .expect(201);

    expect(firstApproval.body.request.status).toBe('APPROVED');
    expect(firstApproval.body.balance.balance).toBe(7);

    const secondApproval = await managerClient
      .post(`/time-off/${requestId}/approve`)
      .expect(201);

    expect(secondApproval.body.request.status).toBe('APPROVED');
    expect(secondApproval.body.balance.balance).toBe(7);

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items).toHaveLength(1);
    expect(balances.body.items[0].balance).toBe(7);
  });

  it('rejects a request without changing the balance', async () => {
    const createResponse = await employeeClient
      .post('/time-off')
      .send({
        employeeId: 'EMP-1',
        locationId: 'LOC-1',
        amount: 2,
      })
      .expect(201);

    const requestId = createResponse.body.request.id as string;

    const rejection = await managerClient
      .post(`/time-off/${requestId}/reject`)
      .expect(201);

    expect(rejection.body.request.status).toBe('REJECTED');
    expect(rejection.body.balance.balance).toBe(10);
  });

  it('cancels an approved request and safely ignores a repeated cancellation', async () => {
    const createResponse = await employeeClient
      .post('/time-off')
      .send({
        employeeId: 'EMP-1',
        locationId: 'LOC-1',
        amount: 4,
      })
      .expect(201);

    const requestId = createResponse.body.request.id as string;

    await managerClient.post(`/time-off/${requestId}/approve`).expect(201);

    const cancellation = await employeeClient
      .post(`/time-off/${requestId}/cancel`)
      .expect(201);

    expect(cancellation.body.request.status).toBe('CANCELLED');
    expect(cancellation.body.balance.balance).toBe(10);

    const repeatedCancellation = await employeeClient
      .post(`/time-off/${requestId}/cancel`)
      .expect(201);

    expect(repeatedCancellation.body.request.status).toBe('CANCELLED');
    expect(repeatedCancellation.body.balance.balance).toBe(10);
  });

  it('reconciles drift during create validation when HCM changed independently', async () => {
    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 4,
      },
    ]);

    const response = await employeeClient
      .post('/time-off')
      .send({
        employeeId: 'EMP-1',
        locationId: 'LOC-1',
        amount: 5,
        validateWithHcm: true,
      })
      .expect(409);

    expect(response.body.message).toBe('HCM reports insufficient balance.');

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items[0].balance).toBe(4);
    expect(balances.body.items[0].status).toBe('DRIFTED');
  });

  it('returns service unavailable on approval when HCM cannot be reached and keeps local balance unchanged', async () => {
    const createResponse = await employeeClient
      .post('/time-off')
      .send({
        employeeId: 'EMP-1',
        locationId: 'LOC-1',
        amount: 2,
      })
      .expect(201);

    const requestId = createResponse.body.request.id as string;

    mockHcm.service.setScenario({
      unavailableOperations: ['deduct'],
    });

    const response = await managerClient
      .post(`/time-off/${requestId}/approve`)
      .expect(503);

    expect(response.body.message).toBe('HCM is unavailable for deduct.');

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items[0].balance).toBe(10);
  });

  it('reconciles to the authoritative balance when HCM rejects approval due to stale local state', async () => {
    const createResponse = await employeeClient
      .post('/time-off')
      .send({
        employeeId: 'EMP-1',
        locationId: 'LOC-1',
        amount: 6,
      })
      .expect(201);

    const requestId = createResponse.body.request.id as string;

    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 4,
      },
    ]);

    const approval = await managerClient
      .post(`/time-off/${requestId}/approve`)
      .expect(409);

    expect(approval.body.message).toBe('Insufficient balance in HCM.');

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items[0].balance).toBe(4);
    expect(balances.body.items[0].status).toBe('DRIFTED');
  });

  it('requires X-User-Id on application requests', async () => {
    const response = await readyOn.client.get('/balances').expect(401);
    expect(response.body.message).toBe('X-User-Id header is required.');
  });

  it('forbids creating a request for another employee', async () => {
    const response = await employeeClient
      .post('/time-off')
      .send({
        employeeId: 'EMP-2',
        locationId: 'LOC-1',
        amount: 1,
      })
      .expect(403);

    expect(response.body.message).toBe(
      'Employees can only create requests for themselves.',
    );
  });

  it('forbids employees from approving requests', async () => {
    const createResponse = await employeeClient
      .post('/time-off')
      .send({
        employeeId: 'EMP-1',
        locationId: 'LOC-1',
        amount: 1,
      })
      .expect(201);

    const response = await employeeClient
      .post(`/time-off/${createResponse.body.request.id as string}/approve`)
      .expect(403);

    expect(response.body.message).toBe(
      'This endpoint requires one of the following roles: manager.',
    );
  });

  it('forbids employees from cancelling another employee request', async () => {
    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-2',
        employeeName: 'Morgan Employee',
        locationId: 'LOC-2',
        locationName: 'Lisbon',
        balance: 5,
      },
    ]);

    await asEmployee(readyOn.client, 'EMP-2').post('/balances/sync').expect(201);

    const otherRequest = await asEmployee(readyOn.client, 'EMP-2')
      .post('/time-off')
      .send({
        employeeId: 'EMP-2',
        locationId: 'LOC-2',
        amount: 1,
      })
      .expect(201);

    const response = await employeeClient
      .post(`/time-off/${otherRequest.body.request.id as string}/cancel`)
      .expect(403);

    expect(response.body.message).toBe(
      'Employees can only cancel their own requests.',
    );
  });
});
