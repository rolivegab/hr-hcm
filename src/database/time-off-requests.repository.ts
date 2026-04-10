import { Injectable } from '@nestjs/common';

import { DatabaseService } from './database.service.js';
import {
  RequestStatuses,
  type RequestStatus,
  type TimeOffRequestRecord,
} from '../shared/domain.js';
import { nowIso } from '../shared/time.js';

interface TimeOffRequestRow {
  id: string;
  employee_id: string;
  location_id: string;
  amount: number;
  status: string;
  deducted_at: string | null;
  last_error: string | null;
  created_with_hcm_validation: number;
  created_at: string;
  updated_at: string;
}

@Injectable()
export class TimeOffRequestsRepository {
  public constructor(private readonly databaseService: DatabaseService) {}

  public create(input: {
    id: string;
    employeeId: string;
    locationId: string;
    amount: number;
    createdWithHcmValidation: boolean;
  }): TimeOffRequestRecord {
    const timestamp = nowIso();
    this.databaseService.connection
      .prepare(
        `
          INSERT INTO time_off_requests (
            id,
            employee_id,
            location_id,
            amount,
            status,
            deducted_at,
            last_error,
            created_with_hcm_validation,
            created_at,
            updated_at
          )
          VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)
        `,
      )
      .run(
        input.id,
        input.employeeId,
        input.locationId,
        input.amount,
        RequestStatuses.Pending,
        input.createdWithHcmValidation ? 1 : 0,
        timestamp,
        timestamp,
      );

    const request = this.findById(input.id);
    if (!request) {
      throw new Error('Time-off request creation failed unexpectedly.');
    }

    return request;
  }

  public findById(id: string): TimeOffRequestRecord | null {
    const row = this.databaseService.connection
      .prepare(
        `
          SELECT
            id,
            employee_id,
            location_id,
            amount,
            status,
            deducted_at,
            last_error,
            created_with_hcm_validation,
            created_at,
            updated_at
          FROM time_off_requests
          WHERE id = ?
        `,
      )
      .get(id) as TimeOffRequestRow | undefined;

    return row ? mapTimeOffRequestRow(row) : null;
  }

  public list(filters?: {
    employeeId?: string | undefined;
    status?: RequestStatus | undefined;
  }): TimeOffRequestRecord[] {
    const clauses: string[] = [];
    const params: Record<string, string> = {};

    if (filters?.employeeId) {
      clauses.push('employee_id = @employeeId');
      params.employeeId = filters.employeeId;
    }

    if (filters?.status) {
      clauses.push('status = @status');
      params.status = filters.status;
    }

    const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.databaseService.connection
      .prepare(
        `
          SELECT
            id,
            employee_id,
            location_id,
            amount,
            status,
            deducted_at,
            last_error,
            created_with_hcm_validation,
            created_at,
            updated_at
          FROM time_off_requests
          ${whereClause}
          ORDER BY created_at DESC, id DESC
        `,
      )
      .all(params) as TimeOffRequestRow[];

    return rows.map(mapTimeOffRequestRow);
  }

  public updateState(input: {
    id: string;
    status: RequestStatus;
    deductedAt?: string | null;
    lastError?: string | null;
  }): TimeOffRequestRecord {
    const current = this.findById(input.id);
    if (!current) {
      throw new Error('Time-off request not found for update.');
    }

    const timestamp = nowIso();
    this.databaseService.connection
      .prepare(
        `
          UPDATE time_off_requests
          SET
            status = @status,
            deducted_at = @deductedAt,
            last_error = @lastError,
            updated_at = @timestamp
          WHERE id = @id
        `,
      )
      .run({
        id: input.id,
        status: input.status,
        deductedAt:
          input.deductedAt === undefined ? current.deductedAt : input.deductedAt,
        lastError: input.lastError === undefined ? current.lastError : input.lastError,
        timestamp,
      });

    const updated = this.findById(input.id);
    if (!updated) {
      throw new Error('Time-off request update failed unexpectedly.');
    }

    return updated;
  }
}

function mapTimeOffRequestRow(row: TimeOffRequestRow): TimeOffRequestRecord {
  return {
    id: row.id,
    employeeId: row.employee_id,
    locationId: row.location_id,
    amount: row.amount,
    status: normalizeRequestStatus(row.status),
    deductedAt: row.deducted_at,
    lastError: row.last_error,
    createdWithHcmValidation: Boolean(row.created_with_hcm_validation),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeRequestStatus(status: string): RequestStatus {
  switch (status) {
    case RequestStatuses.PendingSync:
      return RequestStatuses.PendingSync;
    case RequestStatuses.Approved:
      return RequestStatuses.Approved;
    case RequestStatuses.Rejected:
      return RequestStatuses.Rejected;
    case RequestStatuses.Cancelled:
      return RequestStatuses.Cancelled;
    default:
      return RequestStatuses.Pending;
  }
}
