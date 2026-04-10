export const RequestStatuses = {
  Pending: 'PENDING',
  PendingSync: 'PENDING_SYNC',
  Approved: 'APPROVED',
  Rejected: 'REJECTED',
  Cancelled: 'CANCELLED',
} as const;

export type RequestStatus =
  (typeof RequestStatuses)[keyof typeof RequestStatuses];

export const BalanceStatuses = {
  Synced: 'SYNCED',
  Drifted: 'DRIFTED',
} as const;

export type BalanceStatus =
  (typeof BalanceStatuses)[keyof typeof BalanceStatuses];

export const BalanceFreshnessStatuses = {
  Fresh: 'FRESH',
  Stale: 'STALE',
} as const;

export type BalanceFreshnessStatus =
  (typeof BalanceFreshnessStatuses)[keyof typeof BalanceFreshnessStatuses];

export interface BalanceMetadata {
  freshnessStatus: BalanceFreshnessStatus;
  lastRefreshAttemptAt: string | null;
  lastRefreshError: string | null;
  lastSuccessfulRefreshAt: string | null;
}

export interface BalanceRecord {
  employeeId: string;
  employeeName: string;
  locationId: string;
  locationName: string;
  balance: number;
  version: number;
  syncedAt: string | null;
  hcmUpdatedAt: string | null;
  sourceVersion: number | null;
  status: BalanceStatus;
  metadata: BalanceMetadata;
  createdAt: string;
  updatedAt: string;
}

export interface TimeOffRequestRecord {
  id: string;
  employeeId: string;
  locationId: string;
  amount: number;
  status: RequestStatus;
  deductedAt: string | null;
  lastError: string | null;
  createdWithHcmValidation: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HcmBalanceSnapshot {
  employeeId: string;
  employeeName: string;
  locationId: string;
  locationName: string;
  balance: number;
  updatedAt: string;
  sourceVersion: number;
}

export interface HcmBalanceWebhookResult {
  processed: number;
  applied: number;
  ignored: number;
  items: BalanceRecord[];
  ignoredItems: Array<{
    employeeId: string;
    locationId: string;
    sourceVersion: number;
    reason: 'stale_or_duplicate_version';
  }>;
}

export interface HcmWebhookSubscriptionRecord {
  provider: string;
  subscriptionId: string;
  secret: string;
  callbackUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface ManagerAssignmentRecord {
  managerId: string;
  employeeId: string;
  locationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface BalanceSyncResult {
  processed: number;
  updated: number;
  failed: number;
  errors: string[];
  items: BalanceRecord[];
}
