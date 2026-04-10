import { ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { UserRoles } from '../src/auth/authenticated-request.js';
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
      { isAssigned: vi.fn() } as never,
      timeOffRequestsRepository as never,
      { getBalance: vi.fn() } as never,
    );

    await expect(
      service.createRequest(
        {
          userId: 'EMP-1',
          roles: [UserRoles.Employee],
        },
        {
          employeeId: 'EMP-1',
          locationId: 'LOC-1',
          amount: 2,
        },
      ),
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
      { isAssigned: vi.fn().mockReturnValue(true) } as never,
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

    expect(() =>
      service.rejectRequest(
        {
          userId: 'MGR-1',
          roles: [UserRoles.Manager],
        },
        'REQ-1',
      ),
    ).toThrow(ConflictException);
  });

  it('forbids creating a request for a different employee header', async () => {
    const service = new TimeOffService(
      { transaction: (handler: () => unknown) => handler() } as never,
      {
        findByScope: vi.fn(),
      } as never,
      { isAssigned: vi.fn() } as never,
      {
        create: vi.fn(),
      } as never,
      {} as never,
    );

    await expect(
      service.createRequest(
        {
          userId: 'EMP-1',
          roles: [UserRoles.Employee],
        },
        {
          employeeId: 'EMP-2',
          locationId: 'LOC-1',
          amount: 1,
        },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('forbids non-manager actors from rejecting requests', () => {
    const service = new TimeOffService(
      { transaction: (handler: () => unknown) => handler() } as never,
      {} as never,
      { isAssigned: vi.fn() } as never,
      {
        findById: vi.fn(),
      } as never,
      {} as never,
    );

    expect(() =>
      service.rejectRequest(
        {
          userId: 'EMP-1',
          roles: [UserRoles.Employee],
        },
        'REQ-1',
      ),
    ).toThrow(ForbiddenException);
  });
});
