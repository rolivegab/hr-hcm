import type { HcmBalanceSnapshot } from '../shared/domain.js';

export const MockHcmOperations = [
  'getBalance',
  'deduct',
  'restore',
  'snapshot',
] as const;

export type MockHcmOperation = (typeof MockHcmOperations)[number];
export type MockHcmMutationOperation = Extract<
  MockHcmOperation,
  'deduct' | 'restore'
>;

export const MOCK_HCM_IDEMPOTENCY_RETENTION_HOURS = 72;
export const MOCK_HCM_IDEMPOTENCY_RETENTION_MS =
  MOCK_HCM_IDEMPOTENCY_RETENTION_HOURS * 60 * 60 * 1000;

export interface MockHcmScenario {
  unavailableOperations: MockHcmOperation[];
  invalidResponseOperations: MockHcmOperation[];
  postCommitInvalidResponseOperations: MockHcmMutationOperation[];
  injectMalformedSnapshotRow: boolean;
}

export interface MockHcmWebhookSubscription {
  subscriptionId: string;
  callbackUrl: string;
  secret: string;
  eventTypes: string[];
}

export interface MockHcmRecordedMutation {
  operation: MockHcmMutationOperation;
  requestId: string;
  employeeId: string;
  locationId: string;
  amount: number;
  response: HcmBalanceSnapshot;
  expiresAt: string;
}
