import type { HcmBalanceSnapshot } from '../shared/domain.js';

export type HcmOperation =
  | 'getBalance'
  | 'deduct'
  | 'restore'
  | 'snapshot'
  | 'createWebhook';

export class HcmUnavailableError extends Error {
  public constructor(
    public readonly operation: HcmOperation,
    message = `HCM is unavailable for ${operation}.`,
  ) {
    super(message);
  }
}

export class HcmInvalidResponseError extends Error {
  public constructor(
    public readonly operation: HcmOperation,
    message = `HCM returned an invalid response for ${operation}.`,
  ) {
    super(message);
  }
}

export class HcmBusinessRuleError extends Error {
  public constructor(
    public readonly operation: HcmOperation,
    public readonly code: 'INVALID_DIMENSION' | 'INSUFFICIENT_BALANCE',
    message: string,
    public readonly authoritativeBalance?: HcmBalanceSnapshot,
  ) {
    super(message);
  }
}
