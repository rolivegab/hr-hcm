export const MockHcmOperations = [
  'getBalance',
  'deduct',
  'restore',
  'snapshot',
] as const;

export type MockHcmOperation = (typeof MockHcmOperations)[number];

export interface MockHcmScenario {
  unavailableOperations: MockHcmOperation[];
  invalidResponseOperations: MockHcmOperation[];
  injectMalformedSnapshotRow: boolean;
}

export interface MockHcmWebhookSubscription {
  subscriptionId: string;
  callbackUrl: string;
  secret: string;
  eventTypes: string[];
}
