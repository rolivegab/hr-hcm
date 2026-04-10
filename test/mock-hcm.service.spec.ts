import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MOCK_HCM_IDEMPOTENCY_RETENTION_MS,
} from '../src/mock-hcm/mock-hcm.types.js';
import { MockHcmService } from '../src/mock-hcm/mock-hcm.service.js';

describe('MockHcmService idempotency', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('replays a successful deduct mutation for the same request id within 72 hours', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-10T10:00:00.000Z'));

    const service = new MockHcmService();
    await service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 10,
      },
    ]);

    const first = (await service.deduct({
      employeeId: 'EMP-1',
      locationId: 'LOC-1',
      amount: 3,
      requestId: '0fdbd5f8-c149-4b06-8bba-a89401f4a9bf',
    })) as { balance: number; sourceVersion: number };

    const second = (await service.deduct({
      employeeId: 'EMP-1',
      locationId: 'LOC-1',
      amount: 3,
      requestId: '0fdbd5f8-c149-4b06-8bba-a89401f4a9bf',
    })) as { balance: number; sourceVersion: number };

    expect(second).toEqual(first);
    expect(
      (service.getBalance('EMP-1', 'LOC-1') as { balance: number }).balance,
    ).toBe(7);
  });

  it('expires recorded mutation ids after 72 hours', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-10T10:00:00.000Z'));

    const service = new MockHcmService();
    await service.upsertBalances([
      {
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 10,
      },
    ]);

    await service.deduct({
      employeeId: 'EMP-1',
      locationId: 'LOC-1',
      amount: 3,
      requestId: 'b14d147d-e8d7-4a02-9eb3-cd6f21f0f66a',
    });

    vi.advanceTimersByTime(MOCK_HCM_IDEMPOTENCY_RETENTION_MS + 1);

    const retried = (await service.deduct({
      employeeId: 'EMP-1',
      locationId: 'LOC-1',
      amount: 3,
      requestId: 'b14d147d-e8d7-4a02-9eb3-cd6f21f0f66a',
    })) as { balance: number };

    expect(retried.balance).toBe(4);
  });
});
