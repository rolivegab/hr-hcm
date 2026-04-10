import type { HcmBalanceSnapshot } from '../shared/domain.js';
import { HcmInvalidResponseError, type HcmOperation } from './hcm.types.js';

export function parseHcmBalanceSnapshot(
  value: unknown,
  operation: HcmOperation,
  context?: string,
): HcmBalanceSnapshot {
  if (!value || typeof value !== 'object') {
    throw new HcmInvalidResponseError(
      operation,
      `HCM returned a non-object balance payload${context ? ` for ${context}` : ''}.`,
    );
  }

  const candidate = value as Record<string, unknown>;
  const employeeId = candidate.employeeId;
  const employeeName = candidate.employeeName;
  const locationId = candidate.locationId;
  const locationName = candidate.locationName;
  const balance = candidate.balance;
  const updatedAt = candidate.updatedAt;
  const sourceVersion = candidate.sourceVersion;

  if (
    typeof employeeId !== 'string' ||
    typeof employeeName !== 'string' ||
    typeof locationId !== 'string' ||
    typeof locationName !== 'string' ||
    typeof balance !== 'number' ||
    Number.isNaN(balance) ||
    typeof updatedAt !== 'string' ||
    typeof sourceVersion !== 'number' ||
    !Number.isInteger(sourceVersion) ||
    sourceVersion <= 0
  ) {
    throw new HcmInvalidResponseError(
      operation,
      `HCM returned an invalid balance shape${context ? ` for ${context}` : ''}.`,
    );
  }

  return {
    employeeId,
    employeeName,
    locationId,
    locationName,
    balance,
    updatedAt,
    sourceVersion,
  };
}
