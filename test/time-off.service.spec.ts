import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { RequestStatuses } from '../src/shared/domain.js';
import { TimeOffService } from '../src/time-off/time-off.service.js';

describe('TimeOffService', () => {
  it('fails fast on insufficient local balance during request creation', async () => {
    const balancesRepository = {
      findByScope: vi.fn().mockReturnValue({
        employeeId: 'EMP-1',
        employeeName: 'Taylor Employee',
        locationId: 'LOC-1',
        locationName: 'Recife',
        balance: 1,
      }),
    };

    const timeOffRequestsRepository = {
      create: vi.fn(),
    };

    const service = new TimeOffService(
      { transaction: (handler: () => unknown) => handler() } as never,
      balancesRepository as never,
      timeOffRequestsRepository as never,
      { getBalance: vi.fn() } as never,
    );

    await expect(
      service.createRequest({
        employeeId: 'EMP-1',
        locationId: 'LOC-1',
        amount: 2,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(timeOffRequestsRepository.create).not.toHaveBeenCalled();
  });

  it('rejects invalid state transitions on rejection', () => {
    const service = new TimeOffService(
      { transaction: (handler: () => unknown) => handler() } as never,
      {
        findByScope: vi.fn().mockReturnValue({
          employeeId: 'EMP-1',
          employeeName: 'Taylor Employee',
          locationId: 'LOC-1',
          locationName: 'Recife',
          balance: 10,
        }),
      } as never,
      {
        findById: vi.fn().mockReturnValue({
          id: 'REQ-1',
          employeeId: 'EMP-1',
          locationId: 'LOC-1',
          amount: 2,
          status: RequestStatuses.Approved,
        }),
      } as never,
      {} as never,
    );

    expect(() => service.rejectRequest('REQ-1')).toThrow(ConflictException);
  });
});
