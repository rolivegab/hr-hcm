import {
  BadGatewayException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

import {
  UserRoles,
  type AuthenticatedUser,
} from '../auth/authenticated-request.js';
import { BalancesRepository } from '../database/balances.repository.js';
import { ManagerAssignmentsRepository } from '../database/manager-assignments.repository.js';
import { HcmClient } from '../hcm/hcm.client.js';
import { parseHcmBalanceSnapshot } from '../hcm/hcm.parsers.js';
import {
  HcmInvalidResponseError,
  HcmBusinessRuleError,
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
    private readonly managerAssignmentsRepository: ManagerAssignmentsRepository,
    private readonly hcmClient: HcmClient,
  ) {}

  public async listBalances(
    user: AuthenticatedUser,
    filters?: {
      employeeId?: string | undefined;
      locationId?: string | undefined;
    },
  ) {
    if (user.roles.includes(UserRoles.Employee)) {
      return this.listEmployeeBalances(user, filters);
    }

    if (user.roles.includes(UserRoles.Manager)) {
      return this.listManagerBalances(user, filters);
    }

    throw new ForbiddenException('Only employees or managers can retrieve balances.');
  }

  public async syncBalances(filters?: {
    employeeId?: string | undefined;
  }): Promise<BalanceSyncResult> {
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
        if (!filters?.employeeId) {
          return true;
        }

        if (!row || typeof row !== 'object') {
          return false;
        }

        const candidate = row as { employeeId?: unknown };
        return candidate.employeeId === filters.employeeId;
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

  private async listEmployeeBalances(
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

    const employeeId = user.userId;
    if (filters?.locationId) {
      await this.refreshLocationBalance(employeeId, filters.locationId);
    } else {
      await this.refreshEmployeeBalances(employeeId);
    }

    return this.balancesRepository.list({
      employeeId,
      locationId: filters?.locationId,
    });
  }

  private async listManagerBalances(
    user: AuthenticatedUser,
    filters?: {
      employeeId?: string | undefined;
      locationId?: string | undefined;
    },
  ) {
    const assignments = this.managerAssignmentsRepository
      .listByManager(user.userId)
      .filter((assignment) => {
        if (filters?.employeeId && assignment.employeeId !== filters.employeeId) {
          return false;
        }

        if (filters?.locationId && assignment.locationId !== filters.locationId) {
          return false;
        }

        return true;
      });

    if (assignments.length === 0) {
      if (filters?.employeeId || filters?.locationId) {
        throw new ForbiddenException(
          'Managers can only retrieve balances for assigned employee/location scopes.',
        );
      }

      return [];
    }

    for (const assignment of assignments) {
      await this.refreshLocationBalance(
        assignment.employeeId,
        assignment.locationId,
      );
    }

    return assignments
      .map((assignment) =>
        this.balancesRepository.findByScope(
          assignment.employeeId,
          assignment.locationId,
        ),
      )
      .filter((balance): balance is NonNullable<typeof balance> => balance !== null);
  }

  private async refreshEmployeeBalances(employeeId: string): Promise<void> {
    const localBalances = this.balancesRepository.list({ employeeId });
    if (localBalances.length === 0) {
      await this.hydrateEmployeeBalancesFromSnapshot(employeeId);
      return;
    }

    await Promise.all(
      localBalances.map((balance) =>
        this.refreshKnownScope(balance.employeeId, balance.locationId),
      ),
    );
  }

  private async refreshLocationBalance(
    employeeId: string,
    locationId: string,
  ): Promise<void> {
    const localBalance = this.balancesRepository.findByScope(employeeId, locationId);
    if (!localBalance) {
      try {
        const authoritative = await this.hcmClient.getBalance(employeeId, locationId);
        this.balancesRepository.upsertAuthoritativeBalance(authoritative);
      } catch (error) {
        if (error instanceof HcmBusinessRuleError) {
          return;
        }

        if (error instanceof HcmUnavailableError) {
          throw new ServiceUnavailableException(error.message);
        }

        if (error instanceof HcmInvalidResponseError) {
          throw new BadGatewayException(error.message);
        }

        throw error;
      }

      return;
    }

    await this.refreshKnownScope(employeeId, locationId);
  }

  private async hydrateEmployeeBalancesFromSnapshot(
    employeeId: string,
  ): Promise<void> {
    const syncResult = await this.syncBalances({ employeeId });
    if (syncResult.items.length > 0 || syncResult.processed > 0) {
      return;
    }

    throw new NotFoundException('No balances found for the authenticated employee.');
  }

  private async refreshKnownScope(
    employeeId: string,
    locationId: string,
  ): Promise<void> {
    try {
      const authoritative = await this.hcmClient.getBalance(employeeId, locationId);
      this.balancesRepository.upsertAuthoritativeBalance(authoritative);
    } catch (error) {
      if (error instanceof HcmBusinessRuleError) {
        this.balancesRepository.markRefreshStale(
          employeeId,
          locationId,
          error.message,
        );
        return;
      }

      if (
        error instanceof HcmUnavailableError ||
        error instanceof HcmInvalidResponseError
      ) {
        this.balancesRepository.markRefreshStale(
          employeeId,
          locationId,
          error.message,
        );
        return;
      }

      throw error;
    }
  }
}
