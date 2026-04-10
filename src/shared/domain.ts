export const RequestStatuses = {
  Pending: 'PENDING',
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

export interface BalanceRecord {
  employeeId: string;
  employeeName: string;
  locationId: string;
  locationName: string;
  balance: number;
  version: number;
  syncedAt: string | null;
  hcmUpdatedAt: string | null;
  sourceVersion: string | null;
  status: BalanceStatus;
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
  sourceVersion?: string | null;
}

export interface BalanceSyncResult {
  processed: number;
  updated: number;
  failed: number;
  errors: string[];
  items: BalanceRecord[];
}
