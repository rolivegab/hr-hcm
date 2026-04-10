import { Inject, Injectable } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import type { HcmBalanceSnapshot } from '../shared/domain.js';
import type { CreateHcmWebhookSubscriptionRequestDto } from './dto/create-hcm-webhook-subscription.dto.js';
import { parseHcmBalanceSnapshot } from './hcm.parsers.js';
import {
  HcmBusinessRuleError,
  HcmInvalidResponseError,
  HcmUnavailableError,
  type HcmOperation,
} from './hcm.types.js';

interface HcmErrorBody {
  code?: string;
  message?: string;
  balance?: unknown;
}

@Injectable()
export class HcmClient {
  public constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  public async getBalance(
    employeeId: string,
    locationId: string,
  ): Promise<HcmBalanceSnapshot> {
    const response = await this.request(
      'getBalance',
      `/hcm/balances/${encodeURIComponent(employeeId)}/${encodeURIComponent(locationId)}`,
      { method: 'GET' },
    );

    const json = await this.parseJson(response, 'getBalance');
    return parseHcmBalanceSnapshot(json, 'getBalance');
  }

  public async deductBalance(input: {
    employeeId: string;
    locationId: string;
    amount: number;
    requestId: string;
  }): Promise<HcmBalanceSnapshot> {
    const response = await this.request('deduct', '/hcm/time-off/deduct', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });

    const json = await this.parseJson(response, 'deduct');
    return parseHcmBalanceSnapshot(json, 'deduct');
  }

  public async restoreBalance(input: {
    employeeId: string;
    locationId: string;
    amount: number;
    requestId: string;
  }): Promise<HcmBalanceSnapshot> {
    const response = await this.request('restore', '/hcm/time-off/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });

    const json = await this.parseJson(response, 'restore');
    return parseHcmBalanceSnapshot(json, 'restore');
  }

  public async fetchBalanceSnapshot(): Promise<unknown[]> {
    const response = await this.request('snapshot', '/hcm/balances/snapshot', {
      method: 'GET',
    });

    const json = await this.parseJson(response, 'snapshot');
    if (!Array.isArray(json)) {
      throw new HcmInvalidResponseError('snapshot');
    }

    return json;
  }

  public async createWebhookSubscription(
    input: CreateHcmWebhookSubscriptionRequestDto,
  ): Promise<{ subscriptionId: string; secret: string }> {
    const response = await this.request('createWebhook', '/hcm/webhooks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });

    const json = await this.parseJson(response, 'createWebhook');
    if (!json || typeof json !== 'object') {
      throw new HcmInvalidResponseError('createWebhook');
    }

    const candidate = json as Record<string, unknown>;
    if (
      typeof candidate.subscriptionId !== 'string' ||
      typeof candidate.secret !== 'string'
    ) {
      throw new HcmInvalidResponseError('createWebhook');
    }

    return {
      subscriptionId: candidate.subscriptionId,
      secret: candidate.secret,
    };
  }

  private async request(
    operation: HcmOperation,
    path: string,
    init: RequestInit,
  ): Promise<Response> {
    let response: Response;

    try {
      response = await fetch(new URL(path, this.config.hcmBaseUrl), init);
    } catch {
      throw new HcmUnavailableError(operation);
    }

    if (response.status >= 500) {
      throw new HcmUnavailableError(operation);
    }

    if (response.ok) {
      return response;
    }

    const errorBody = (await safeParseJson(response)) as HcmErrorBody | null;
    if (response.status === 404 || response.status === 422) {
      throw new HcmBusinessRuleError(
        operation,
        'INVALID_DIMENSION',
        errorBody?.message ?? 'Invalid employee/location combination.',
        parseAuthoritativeBalance(errorBody?.balance),
      );
    }

    if (response.status === 409) {
      throw new HcmBusinessRuleError(
        operation,
        'INSUFFICIENT_BALANCE',
        errorBody?.message ?? 'Insufficient HCM balance.',
        parseAuthoritativeBalance(errorBody?.balance),
      );
    }

    throw new HcmInvalidResponseError(operation);
  }

  private async parseJson(
    response: Response,
    operation: HcmOperation,
  ): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      throw new HcmInvalidResponseError(operation);
    }
  }
}

async function safeParseJson(response: Response): Promise<unknown | null> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function parseAuthoritativeBalance(
  value: unknown,
): HcmBalanceSnapshot | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  try {
    return parseHcmBalanceSnapshot(value, 'snapshot');
  } catch {
    return undefined;
  }
}
