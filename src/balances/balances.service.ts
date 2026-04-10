import {
  BadGatewayException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';

import {
  UserRoles,
  type AuthenticatedUser,
} from '../auth/authenticated-request.js';
import { BalancesRepository } from '../database/balances.repository.js';
import { HcmClient } from '../hcm/hcm.client.js';
import { parseHcmBalanceSnapshot } from '../hcm/hcm.parsers.js';
import {
  HcmInvalidResponseError,
  HcmUnavailableError,
} from '../hcm/hcm.types.js';
import type {
  BalanceSyncResult,
  HcmBalanceSnapshot,
  HcmBalanceWebhookResult,
} from '../shared/domain.js';

@Injectable()
export class BalancesService {
  public constructor(
    private readonly balancesRepository: BalancesRepository,
    private readonly hcmClient: HcmClient,
  ) {}

  public listBalances(
    user: AuthenticatedUser,
    filters?: {
      employeeId?: string | undefined;
      locationId?: string | undefined;
    },
  ) {
    this.assertEmployeeRole(user);

    if (filters?.employeeId && filters.employeeId !== user.userId) {
      throw new ForbiddenException(
        'Employees can only retrieve their own balances.',
      );
    }

    return this.balancesRepository.list({
      employeeId: user.userId,
      locationId: filters?.locationId,
    });
  }

  public async syncBalances(user: AuthenticatedUser): Promise<BalanceSyncResult> {
    this.assertEmployeeRole(user);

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
        return candidate.employeeId === user.userId;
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

  public applyHcmBalanceWebhook(
    events: HcmBalanceSnapshot[],
  ): HcmBalanceWebhookResult {
    const items = [];
    const ignoredItems: HcmBalanceWebhookResult['ignoredItems'] = [];

    for (const event of events) {
      const outcome = this.balancesRepository.applyWebhookBalance(event);
      if (outcome.applied) {
        items.push(outcome.balance);
        continue;
      }

      ignoredItems.push({
        employeeId: event.employeeId,
        locationId: event.locationId,
        sourceVersion: event.sourceVersion,
        reason: 'stale_or_duplicate_version',
      });
    }

    return {
      processed: events.length,
      applied: items.length,
      ignored: ignoredItems.length,
      items,
      ignoredItems,
    };
  }

  private assertEmployeeRole(user: AuthenticatedUser): void {
    if (!user.roles.includes(UserRoles.Employee)) {
      throw new ForbiddenException('Only employees can retrieve balances.');
    }
  }
}
