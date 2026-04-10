import {
  BadGatewayException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';

import { BalancesRepository } from '../database/balances.repository.js';
import { HcmClient } from '../hcm/hcm.client.js';
import { parseHcmBalanceSnapshot } from '../hcm/hcm.parsers.js';
import {
  HcmInvalidResponseError,
  HcmUnavailableError,
} from '../hcm/hcm.types.js';
import type { BalanceSyncResult } from '../shared/domain.js';

@Injectable()
export class BalancesService {
  public constructor(
    private readonly balancesRepository: BalancesRepository,
    private readonly hcmClient: HcmClient,
  ) {}

  public listBalances(
    authEmployeeId: string,
    filters?: {
      employeeId?: string | undefined;
      locationId?: string | undefined;
    },
  ) {
    if (filters?.employeeId && filters.employeeId !== authEmployeeId) {
      throw new ForbiddenException(
        'Employees can only retrieve their own balances.',
      );
    }

    return this.balancesRepository.list({
      employeeId: authEmployeeId,
      locationId: filters?.locationId,
    });
  }

  public async syncBalances(authEmployeeId: string): Promise<BalanceSyncResult> {
    let snapshot;

    try {
      snapshot = await this.hcmClient.fetchBalanceSnapshot();
    } catch (error) {
      if (error instanceof HcmUnavailableError) {
        throw new ServiceUnavailableException(error.message);
      }

      if (error instanceof HcmInvalidResponseError) {
        throw new BadGatewayException(error.message);
      }

      throw error;
    }

    const items = snapshot
      .map((row) => row)
      .filter((row) => {
        if (!row || typeof row !== 'object') {
          return false;
        }

        const candidate = row as { employeeId?: unknown };
        return candidate.employeeId === authEmployeeId;
      });

    const syncedItems = [];
    const errors: string[] = [];

    for (const [index, row] of items.entries()) {
      try {
        const parsed = parseHcmBalanceSnapshot(row, 'snapshot', `row ${index}`);
        syncedItems.push(this.balancesRepository.upsertAuthoritativeBalance(parsed));
      } catch (error) {
        if (error instanceof HcmInvalidResponseError) {
          errors.push(error.message);
          continue;
        }

        throw error;
      }
    }

    return {
      processed: items.length,
      updated: syncedItems.length,
      failed: errors.length,
      errors,
      items: syncedItems,
    };
  }
}
