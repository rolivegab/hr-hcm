import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TimeOffRequestsRepository } from '../src/database/time-off-requests.repository.js';
import {
  asAdmin,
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
  let adminClient: ReturnType<typeof asAdmin>;
  let timeOffRequestsRepository: TimeOffRequestsRepository;

  beforeEach(async () => {
    mockHcm = await startMockHcmApp();
    readyOn = await startReadyOnApp(mockHcm.baseUrl);
    employeeClient = asEmployee(readyOn.client, 'EMP-1');
    managerClient = asManager(readyOn.client);
    adminClient = asAdmin(readyOn.client);
    timeOffRequestsRepository = readyOn.app.get(TimeOffRequestsRepository);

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
    await adminClient.post('/manager-assignments').send({
      managerId: 'MGR-1',
      employeeId: 'EMP-1',
      locationId: 'LOC-1',
    }).expect(201);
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

  it('hydrates a missing balance scope from HCM during request creation', async () => {
    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-3',
        employeeName: 'Jordan Employee',
        locationId: 'LOC-3',
        locationName: 'Porto',
        balance: 6,
      },
    ]);

    const createResponse = await asEmployee(readyOn.client, 'EMP-3')
      .post('/time-off')
      .send({
        employeeId: 'EMP-3',
        locationId: 'LOC-3',
        amount: 2,
      })
      .expect(201);

    expect(createResponse.body.request.employeeId).toBe('EMP-3');
    expect(createResponse.body.balance.balance).toBe(6);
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
      })
      .expect(409);

    expect(response.body.message).toBe('HCM reports insufficient balance.');

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items[0].balance).toBe(4);
    expect(balances.body.items[0].status).toBe('SYNCED');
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
    expect(timeOffRequestsRepository.findById(requestId)?.status).toBe(
      'PENDING_SYNC',
    );

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items[0].balance).toBe(10);
  });

  it('retries approval successfully with the same request id after a pre-commit HCM outage', async () => {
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

    await managerClient.post(`/time-off/${requestId}/approve`).expect(503);
    expect(timeOffRequestsRepository.findById(requestId)?.status).toBe(
      'PENDING_SYNC',
    );

    mockHcm.service.setScenario({
      unavailableOperations: [],
    });

    const retriedApproval = await managerClient
      .post(`/time-off/${requestId}/approve`)
      .expect(201);

    expect(retriedApproval.body.request.status).toBe('APPROVED');
    expect(retriedApproval.body.balance.balance).toBe(8);

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items[0].balance).toBe(8);

    const hcmBalance = mockHcm.service.getBalance('EMP-1', 'LOC-1') as {
      balance: number;
    };
    expect(hcmBalance.balance).toBe(8);
  });

  it('returns approval-pending-sync requests to PENDING after a definitive HCM business rejection on retry', async () => {
    const createResponse = await employeeClient
      .post('/time-off')
      .send({
        employeeId: 'EMP-1',
        locationId: 'LOC-1',
        amount: 3,
      })
      .expect(201);

    const requestId = createResponse.body.request.id as string;

    mockHcm.service.setScenario({
      unavailableOperations: ['deduct'],
    });

    await managerClient.post(`/time-off/${requestId}/approve`).expect(503);
    expect(timeOffRequestsRepository.findById(requestId)?.status).toBe(
      'PENDING_SYNC',
    );

    mockHcm.service.setScenario({
      unavailableOperations: [],
    });

    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 1,
      },
    ]);

    const retryResponse = await managerClient
      .post(`/time-off/${requestId}/approve`)
      .expect(409);

    expect(retryResponse.body.message).toBe('Insufficient balance in HCM.');
    expect(timeOffRequestsRepository.findById(requestId)?.status).toBe('PENDING');

    const rejection = await managerClient
      .post(`/time-off/${requestId}/reject`)
      .expect(201);

    expect(rejection.body.request.status).toBe('REJECTED');

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items[0].balance).toBe(1);
    expect(balances.body.items[0].status).toBe('SYNCED');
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
    expect(balances.body.items[0].status).toBe('SYNCED');
  });

  it('retries approval safely when HCM committed the write but returned an invalid response', async () => {
    const createResponse = await employeeClient
      .post('/time-off')
      .send({
        employeeId: 'EMP-1',
        locationId: 'LOC-1',
        amount: 3,
      })
      .expect(201);

    const requestId = createResponse.body.request.id as string;

    mockHcm.service.setScenario({
      postCommitInvalidResponseOperations: ['deduct'],
    });

    await managerClient.post(`/time-off/${requestId}/approve`).expect(502);
    expect(timeOffRequestsRepository.findById(requestId)?.status).toBe(
      'PENDING_SYNC',
    );

    const firstBalances = await employeeClient.get('/balances').expect(200);
    expect(firstBalances.body.items[0].balance).toBe(7);

    const retriedApproval = await managerClient
      .post(`/time-off/${requestId}/approve`)
      .expect(201);

    expect(retriedApproval.body.request.status).toBe('APPROVED');
    expect(retriedApproval.body.balance.balance).toBe(7);

    const hcmBalance = mockHcm.service.getBalance('EMP-1', 'LOC-1') as {
      balance: number;
    };
    expect(hcmBalance.balance).toBe(7);
  });

  it('reconciles the local balance after an ambiguous post-commit approval failure', async () => {
    const createResponse = await employeeClient
      .post('/time-off')
      .send({
        employeeId: 'EMP-1',
        locationId: 'LOC-1',
        amount: 3,
      })
      .expect(201);

    const requestId = createResponse.body.request.id as string;

    mockHcm.service.setScenario({
      postCommitInvalidResponseOperations: ['deduct'],
    });

    await managerClient.post(`/time-off/${requestId}/approve`).expect(502);
    expect(timeOffRequestsRepository.findById(requestId)?.status).toBe(
      'PENDING_SYNC',
    );

    const balances = await employeeClient.get('/balances').expect(200);
    expect(balances.body.items[0].balance).toBe(7);
  });

  it('keeps cancellation retryable through PENDING_SYNC after an ambiguous restore failure', async () => {
    const createResponse = await employeeClient
      .post('/time-off')
      .send({
        employeeId: 'EMP-1',
        locationId: 'LOC-1',
        amount: 3,
      })
      .expect(201);

    const requestId = createResponse.body.request.id as string;

    await managerClient.post(`/time-off/${requestId}/approve`).expect(201);

    mockHcm.service.setScenario({
      postCommitInvalidResponseOperations: ['restore'],
    });

    await employeeClient.post(`/time-off/${requestId}/cancel`).expect(502);
    expect(timeOffRequestsRepository.findById(requestId)?.status).toBe(
      'PENDING_SYNC',
    );

    const balancesAfterFailure = await employeeClient.get('/balances').expect(200);
    expect(balancesAfterFailure.body.items[0].balance).toBe(10);

    const retriedCancellation = await employeeClient
      .post(`/time-off/${requestId}/cancel`)
      .expect(201);

    expect(retriedCancellation.body.request.status).toBe('CANCELLED');
    expect(retriedCancellation.body.balance.balance).toBe(10);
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

    await asEmployee(readyOn.client, 'EMP-2').get('/balances').expect(200);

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

  it('lists employee-owned requests and exposes request details', async () => {
    const createResponse = await employeeClient
      .post('/time-off')
      .send({
        employeeId: 'EMP-1',
        locationId: 'LOC-1',
        amount: 1,
      })
      .expect(201);

    const requestId = createResponse.body.request.id as string;

    const listedRequests = await employeeClient.get('/time-off').expect(200);
    expect(listedRequests.body.items).toHaveLength(1);
    expect(listedRequests.body.items[0].id).toBe(requestId);

    const fetchedRequest = await employeeClient
      .get(`/time-off/${requestId}`)
      .expect(200);

    expect(fetchedRequest.body.request.id).toBe(requestId);
    expect(fetchedRequest.body.request.employeeId).toBe('EMP-1');
  });

  it('only lets managers see requests for assigned employee/location scopes', async () => {
    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-2',
        employeeName: 'Morgan Employee',
        locationId: 'LOC-2',
        locationName: 'Lisbon',
        balance: 5,
      },
    ]);

    await asEmployee(readyOn.client, 'EMP-2').get('/balances').expect(200);

    const otherRequest = await asEmployee(readyOn.client, 'EMP-2')
      .post('/time-off')
      .send({
        employeeId: 'EMP-2',
        locationId: 'LOC-2',
        amount: 1,
      })
      .expect(201);

    const managerViewBeforeAssignment = await managerClient.get('/time-off').expect(200);
    expect(
      managerViewBeforeAssignment.body.items.some(
        (item: { id: string }) => item.id === otherRequest.body.request.id,
      ),
    ).toBe(false);

    await adminClient.post('/manager-assignments').send({
      managerId: 'MGR-1',
      employeeId: 'EMP-2',
      locationId: 'LOC-2',
    }).expect(201);

    const managerView = await managerClient.get('/time-off').expect(200);
    expect(
      managerView.body.items.some(
        (item: { id: string }) => item.id === otherRequest.body.request.id,
      ),
    ).toBe(true);

    const managerRequest = await managerClient
      .get(`/time-off/${otherRequest.body.request.id as string}`)
      .expect(200);

    expect(managerRequest.body.request.id).toBe(otherRequest.body.request.id);

    const response = await employeeClient
      .get(`/time-off/${otherRequest.body.request.id as string}`)
      .expect(403);

    expect(response.body.message).toBe(
      'Employees can only retrieve their own requests.',
    );
  });

  it('forbids managers from approving unassigned employee/location requests', async () => {
    await mockHcm.service.upsertBalances([
      {
        employeeId: 'EMP-2',
        employeeName: 'Morgan Employee',
        locationId: 'LOC-2',
        locationName: 'Lisbon',
        balance: 5,
      },
    ]);

    await asEmployee(readyOn.client, 'EMP-2').get('/balances').expect(200);

    const otherRequest = await asEmployee(readyOn.client, 'EMP-2')
      .post('/time-off')
      .send({
        employeeId: 'EMP-2',
        locationId: 'LOC-2',
        amount: 1,
      })
      .expect(201);

    const response = await managerClient
      .post(`/time-off/${otherRequest.body.request.id as string}/approve`)
      .expect(403);

    expect(response.body.message).toBe(
      'Managers can only approve requests for assigned employee/location scopes.',
    );
  });
});
