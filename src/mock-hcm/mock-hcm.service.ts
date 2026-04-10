import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';

import type { HcmBalanceSnapshot } from '../shared/domain.js';
import { signHcmWebhookPayload } from '../shared/hcm-webhook-signature.js';
import { nowIso } from '../shared/time.js';
import type { MockBalanceDto } from './dto/mock-balance.dto.js';
import type { MockHcmMutationDto } from './dto/mock-hcm-mutation.dto.js';
import type { MockHcmScenarioDto } from './dto/mock-hcm-scenario.dto.js';
import type { MockHcmWebhookSubscriptionDto } from './dto/mock-hcm-webhook-subscription.dto.js';
import type {
  MockHcmRecordedMutation,
  MockHcmOperation,
  MockHcmScenario,
  MockHcmMutationOperation,
  MockHcmWebhookSubscription,
} from './mock-hcm.types.js';
import { MOCK_HCM_IDEMPOTENCY_RETENTION_MS } from './mock-hcm.types.js';

@Injectable()
export class MockHcmService {
  private readonly balances = new Map<string, HcmBalanceSnapshot>();
  private readonly recordedMutations = new Map<string, MockHcmRecordedMutation>();
  private readonly subscriptions = new Map<string, MockHcmWebhookSubscription>();
  private sequence = 1;
  private scenario: MockHcmScenario = {
    unavailableOperations: [],
    invalidResponseOperations: [],
    postCommitInvalidResponseOperations: [],
    injectMalformedSnapshotRow: false,
  };

  public reset(): { ok: true } {
    this.balances.clear();
    this.recordedMutations.clear();
    this.subscriptions.clear();
    this.sequence = 1;
    this.scenario = {
      unavailableOperations: [],
      invalidResponseOperations: [],
      postCommitInvalidResponseOperations: [],
      injectMalformedSnapshotRow: false,
    };

    return { ok: true };
  }

  public async upsertBalances(dto: MockBalanceDto[]): Promise<HcmBalanceSnapshot[]> {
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

    await this.dispatchBalanceEvents(items);
    return items;
  }

  public setScenario(dto: MockHcmScenarioDto): MockHcmScenario {
    this.scenario = {
      unavailableOperations:
        dto.unavailableOperations ?? this.scenario.unavailableOperations,
      invalidResponseOperations:
        dto.invalidResponseOperations ?? this.scenario.invalidResponseOperations,
      postCommitInvalidResponseOperations:
        dto.postCommitInvalidResponseOperations ??
        this.scenario.postCommitInvalidResponseOperations,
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

  public async deduct(dto: MockHcmMutationDto): Promise<unknown> {
    this.ensureOperationAvailable('deduct');
    const recorded = this.findRecordedMutation('deduct', dto);
    if (recorded) {
      return recorded;
    }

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
    this.recordSuccessfulMutation('deduct', dto, updated);
    await this.dispatchBalanceEvents([updated]);

    if (this.shouldReturnPostCommitInvalidResponse('deduct')) {
      return { broken: true };
    }

    return updated;
  }

  public async restore(dto: MockHcmMutationDto): Promise<unknown> {
    this.ensureOperationAvailable('restore');
    const recorded = this.findRecordedMutation('restore', dto);
    if (recorded) {
      return recorded;
    }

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
    this.recordSuccessfulMutation('restore', dto, updated);
    await this.dispatchBalanceEvents([updated]);

    if (this.shouldReturnPostCommitInvalidResponse('restore')) {
      return { broken: true };
    }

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

  public createWebhookSubscription(
    dto: MockHcmWebhookSubscriptionDto,
  ): { subscriptionId: string; secret: string } {
    const subscriptionId = randomUUID();
    const secret = randomBytes(32).toString('hex');

    this.subscriptions.set(subscriptionId, {
      subscriptionId,
      callbackUrl: dto.callbackUrl,
      secret,
      eventTypes: dto.eventTypes,
    });

    return { subscriptionId, secret };
  }

  public getSubscriptionSecret(subscriptionId: string): string | null {
    return this.subscriptions.get(subscriptionId)?.secret ?? null;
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

  private shouldReturnPostCommitInvalidResponse(
    operation: MockHcmMutationOperation,
  ): boolean {
    return this.scenario.postCommitInvalidResponseOperations.includes(operation);
  }

  private nextSourceVersion(): number {
    const version = this.sequence;
    this.sequence += 1;
    return version;
  }

  private key(employeeId: string, locationId: string): string {
    return `${employeeId}::${locationId}`;
  }

  private recordMutationKey(
    operation: MockHcmMutationOperation,
    requestId: string,
  ): string {
    return `${operation}::${requestId}`;
  }

  private findRecordedMutation(
    operation: MockHcmMutationOperation,
    dto: MockHcmMutationDto,
  ): HcmBalanceSnapshot | null {
    this.removeExpiredRecordedMutations();

    const recorded = this.recordedMutations.get(
      this.recordMutationKey(operation, dto.requestId),
    );

    if (!recorded) {
      return null;
    }

    return { ...recorded.response };
  }

  private recordSuccessfulMutation(
    operation: MockHcmMutationOperation,
    dto: MockHcmMutationDto,
    response: HcmBalanceSnapshot,
  ): void {
    this.removeExpiredRecordedMutations();

    this.recordedMutations.set(this.recordMutationKey(operation, dto.requestId), {
      operation,
      requestId: dto.requestId,
      employeeId: dto.employeeId,
      locationId: dto.locationId,
      amount: dto.amount,
      response: { ...response },
      expiresAt: new Date(Date.now() + MOCK_HCM_IDEMPOTENCY_RETENTION_MS).toISOString(),
    });
  }

  private removeExpiredRecordedMutations(): void {
    const now = Date.now();

    for (const [key, mutation] of this.recordedMutations.entries()) {
      if (Date.parse(mutation.expiresAt) > now) {
        continue;
      }

      this.recordedMutations.delete(key);
    }
  }

  private async dispatchBalanceEvents(
    events: HcmBalanceSnapshot[],
  ): Promise<void> {
    if (events.length === 0 || this.subscriptions.size === 0) {
      return;
    }

    const payload = JSON.stringify({ events });
    const timestamp = nowIso();

    for (const subscription of this.subscriptions.values()) {
      const signature = signHcmWebhookPayload({
        secret: subscription.secret,
        timestamp,
        rawBody: payload,
      });

      await fetch(subscription.callbackUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-hcm-subscription-id': subscription.subscriptionId,
          'x-hcm-timestamp': timestamp,
          'x-hcm-signature': `sha256=${signature}`,
        },
        body: payload,
      });
    }
  }
}
