import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

import type { HcmBalanceSnapshot } from '../shared/domain.js';
import { nowIso } from '../shared/time.js';
import type { MockBalanceDto } from './dto/mock-balance.dto.js';
import type { MockHcmMutationDto } from './dto/mock-hcm-mutation.dto.js';
import type { MockHcmScenarioDto } from './dto/mock-hcm-scenario.dto.js';
import type { MockHcmOperation, MockHcmScenario } from './mock-hcm.types.js';

@Injectable()
export class MockHcmService {
  private readonly balances = new Map<string, HcmBalanceSnapshot>();
  private sequence = 1;
  private scenario: MockHcmScenario = {
    unavailableOperations: [],
    invalidResponseOperations: [],
    injectMalformedSnapshotRow: false,
  };

  public reset(): { ok: true } {
    this.balances.clear();
    this.sequence = 1;
    this.scenario = {
      unavailableOperations: [],
      invalidResponseOperations: [],
      injectMalformedSnapshotRow: false,
    };

    return { ok: true };
  }

  public upsertBalances(dto: MockBalanceDto[]): HcmBalanceSnapshot[] {
    const items = dto.map((item) => {
      const normalized: HcmBalanceSnapshot = {
        employeeId: item.employeeId,
        employeeName: item.employeeName,
        locationId: item.locationId,
        locationName: item.locationName,
        balance: item.balance,
        updatedAt: item.updatedAt ?? nowIso(),
        sourceVersion: item.sourceVersion ?? this.nextSourceVersion(),
      };

      this.balances.set(this.key(item.employeeId, item.locationId), normalized);
      return normalized;
    });

    return items;
  }

  public setScenario(dto: MockHcmScenarioDto): MockHcmScenario {
    this.scenario = {
      unavailableOperations:
        dto.unavailableOperations ?? this.scenario.unavailableOperations,
      invalidResponseOperations:
        dto.invalidResponseOperations ?? this.scenario.invalidResponseOperations,
      injectMalformedSnapshotRow:
        dto.injectMalformedSnapshotRow ?? this.scenario.injectMalformedSnapshotRow,
    };

    return this.scenario;
  }

  public getBalance(employeeId: string, locationId: string): unknown {
    this.ensureOperationAvailable('getBalance');
    if (this.shouldReturnInvalidResponse('getBalance')) {
      return { broken: true };
    }

    return this.requireBalance(employeeId, locationId);
  }

  public deduct(dto: MockHcmMutationDto): unknown {
    this.ensureOperationAvailable('deduct');
    if (this.shouldReturnInvalidResponse('deduct')) {
      return { broken: true };
    }

    const balance = this.requireBalance(dto.employeeId, dto.locationId);
    if (balance.balance < dto.amount) {
      throw new ConflictException({
        code: 'INSUFFICIENT_BALANCE',
        message: 'Insufficient balance in HCM.',
        balance,
      });
    }

    const updated = {
      ...balance,
      balance: Number((balance.balance - dto.amount).toFixed(2)),
      updatedAt: nowIso(),
      sourceVersion: this.nextSourceVersion(),
    };

    this.balances.set(this.key(dto.employeeId, dto.locationId), updated);
    return updated;
  }

  public restore(dto: MockHcmMutationDto): unknown {
    this.ensureOperationAvailable('restore');
    if (this.shouldReturnInvalidResponse('restore')) {
      return { broken: true };
    }

    const balance = this.requireBalance(dto.employeeId, dto.locationId);
    const updated = {
      ...balance,
      balance: Number((balance.balance + dto.amount).toFixed(2)),
      updatedAt: nowIso(),
      sourceVersion: this.nextSourceVersion(),
    };

    this.balances.set(this.key(dto.employeeId, dto.locationId), updated);
    return updated;
  }

  public snapshot(): unknown {
    this.ensureOperationAvailable('snapshot');
    if (this.shouldReturnInvalidResponse('snapshot')) {
      return { broken: true };
    }

    const rows = [...this.balances.values()].sort((left, right) =>
      `${left.employeeId}:${left.locationId}`.localeCompare(
        `${right.employeeId}:${right.locationId}`,
      ),
    );

    if (!this.scenario.injectMalformedSnapshotRow) {
      return rows;
    }

    return [
      ...rows,
      {
        employeeId: 'bad-row',
        locationId: 42,
      },
    ];
  }

  private requireBalance(
    employeeId: string,
    locationId: string,
  ): HcmBalanceSnapshot {
    const balance = this.balances.get(this.key(employeeId, locationId));
    if (!balance) {
      throw new NotFoundException({
        code: 'INVALID_DIMENSION',
        message: 'Unknown employee/location combination in HCM.',
      });
    }

    return balance;
  }

  private ensureOperationAvailable(operation: MockHcmOperation): void {
    if (this.scenario.unavailableOperations.includes(operation)) {
      throw new ServiceUnavailableException(
        `Mock HCM is unavailable for ${operation}.`,
      );
    }
  }

  private shouldReturnInvalidResponse(operation: MockHcmOperation): boolean {
    return this.scenario.invalidResponseOperations.includes(operation);
  }

  private nextSourceVersion(): string {
    const version = `mock-${this.sequence}`;
    this.sequence += 1;
    return version;
  }

  private key(employeeId: string, locationId: string): string {
    return `${employeeId}::${locationId}`;
  }
}
