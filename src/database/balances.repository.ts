import { Injectable } from '@nestjs/common';

import { DatabaseService } from './database.service.js';
import {
  BalanceFreshnessStatuses,
  BalanceStatuses,
  type BalanceRecord,
  type HcmBalanceSnapshot,
} from '../shared/domain.js';
import { nowIso } from '../shared/time.js';

interface BalanceRow {
  employee_id: string;
  employee_name: string;
  location_id: string;
  location_name: string;
  balance: number;
  version: number;
  synced_at: string | null;
  hcm_updated_at: string | null;
  source_version: number | null;
  status: string;
  freshness_status: string;
  last_refresh_attempt_at: string | null;
  last_refresh_error: string | null;
  created_at: string;
  updated_at: string;
}

@Injectable()
export class BalancesRepository {
  public constructor(private readonly databaseService: DatabaseService) {}

  public list(filters?: {
    employeeId?: string | undefined;
    locationId?: string | undefined;
  }): BalanceRecord[] {
    const clauses: string[] = [];
    const params: Record<string, string> = {};

    if (filters?.employeeId) {
      clauses.push('b.employee_id = @employeeId');
      params.employeeId = filters.employeeId;
    }

    if (filters?.locationId) {
      clauses.push('b.location_id = @locationId');
      params.locationId = filters.locationId;
    }

    const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.databaseService.connection
      .prepare(
        `
          SELECT
            b.employee_id,
            e.name AS employee_name,
            b.location_id,
            l.name AS location_name,
            b.balance,
            b.version,
            b.synced_at,
            b.hcm_updated_at,
            b.source_version,
            b.status,
            b.freshness_status,
            b.last_refresh_attempt_at,
            b.last_refresh_error,
            b.created_at,
            b.updated_at
          FROM balances b
          JOIN employees e ON e.id = b.employee_id
          JOIN locations l ON l.id = b.location_id
          ${whereClause}
          ORDER BY b.employee_id, b.location_id
        `,
      )
      .all(params) as BalanceRow[];

    return rows.map(mapBalanceRow);
  }

  public findByScope(
    employeeId: string,
    locationId: string,
  ): BalanceRecord | null {
    const row = this.databaseService.connection
      .prepare(
        `
          SELECT
            b.employee_id,
            e.name AS employee_name,
            b.location_id,
            l.name AS location_name,
            b.balance,
            b.version,
            b.synced_at,
            b.hcm_updated_at,
            b.source_version,
            b.status,
            b.freshness_status,
            b.last_refresh_attempt_at,
            b.last_refresh_error,
            b.created_at,
            b.updated_at
          FROM balances b
          JOIN employees e ON e.id = b.employee_id
          JOIN locations l ON l.id = b.location_id
          WHERE b.employee_id = ? AND b.location_id = ?
        `,
      )
      .get(employeeId, locationId) as BalanceRow | undefined;

    return row ? mapBalanceRow(row) : null;
  }

  public upsertAuthoritativeBalance(snapshot: HcmBalanceSnapshot): BalanceRecord {
    return this.persistAuthoritativeBalance(snapshot, {
      status: BalanceStatuses.Synced,
      syncedAt: nowIso(),
    });
  }

  public applyWebhookBalance(
    snapshot: HcmBalanceSnapshot,
  ): { applied: boolean; balance: BalanceRecord } {
    const current = this.findByScope(snapshot.employeeId, snapshot.locationId);
    if (
      current &&
      current.sourceVersion !== null &&
      snapshot.sourceVersion <= current.sourceVersion
    ) {
      return {
        applied: false,
        balance: current,
      };
    }

    return {
      applied: true,
      balance: this.persistAuthoritativeBalance(snapshot, {
        status: BalanceStatuses.Synced,
        syncedAt: nowIso(),
      }),
    };
  }

  public markDrifted(snapshot: HcmBalanceSnapshot): BalanceRecord {
    return this.persistAuthoritativeBalance(snapshot, {
      status: BalanceStatuses.Drifted,
      syncedAt: null,
    });
  }

  public markRefreshStale(
    employeeId: string,
    locationId: string,
    errorMessage: string,
  ): BalanceRecord | null {
    const balance = this.findByScope(employeeId, locationId);
    if (!balance) {
      return null;
    }

    const timestamp = nowIso();
    this.databaseService.connection
      .prepare(
        `
          UPDATE balances
          SET
            freshness_status = @freshnessStatus,
            last_refresh_attempt_at = @lastRefreshAttemptAt,
            last_refresh_error = @lastRefreshError,
            updated_at = @timestamp
          WHERE employee_id = @employeeId AND location_id = @locationId
        `,
      )
      .run({
        freshnessStatus: BalanceFreshnessStatuses.Stale,
        lastRefreshAttemptAt: timestamp,
        lastRefreshError: errorMessage,
        timestamp,
        employeeId,
        locationId,
      });

    return this.findByScope(employeeId, locationId);
  }

  public adjustBalance(
    employeeId: string,
    locationId: string,
    delta: number,
  ): BalanceRecord {
    const balance = this.findByScope(employeeId, locationId);
    if (!balance) {
      throw new Error('Balance not found for adjustment.');
    }

    const nextBalance = balance.balance + delta;
    if (nextBalance < 0) {
      throw new Error('Balance adjustment would make the balance negative.');
    }

    const timestamp = nowIso();
    this.databaseService.connection
      .prepare(
        `
          UPDATE balances
          SET
            balance = @nextBalance,
            version = version + 1,
            status = @status,
            freshness_status = @freshnessStatus,
            last_refresh_attempt_at = @lastRefreshAttemptAt,
            last_refresh_error = @lastRefreshError,
            updated_at = @timestamp
          WHERE employee_id = @employeeId AND location_id = @locationId
        `,
      )
      .run({
        nextBalance,
        status: BalanceStatuses.Drifted,
        freshnessStatus: BalanceFreshnessStatuses.Stale,
        lastRefreshAttemptAt: timestamp,
        lastRefreshError: 'Local balance adjusted without HCM confirmation.',
        timestamp,
        employeeId,
        locationId,
      });

    const updated = this.findByScope(employeeId, locationId);
    if (!updated) {
      throw new Error('Balance adjustment failed unexpectedly.');
    }

    return updated;
  }

  private persistAuthoritativeBalance(
    snapshot: HcmBalanceSnapshot,
    options: {
      status: (typeof BalanceStatuses)[keyof typeof BalanceStatuses];
      syncedAt: string | null;
    },
  ): BalanceRecord {
    const timestamp = nowIso();

    this.databaseService.transaction(() => {
      this.databaseService.connection
        .prepare(
          `
            INSERT INTO employees (id, name, created_at, updated_at)
            VALUES (@employeeId, @employeeName, @timestamp, @timestamp)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              updated_at = excluded.updated_at
          `,
        )
        .run({
          employeeId: snapshot.employeeId,
          employeeName: snapshot.employeeName,
          timestamp,
        });

      this.databaseService.connection
        .prepare(
          `
            INSERT INTO locations (id, name, created_at, updated_at)
            VALUES (@locationId, @locationName, @timestamp, @timestamp)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              updated_at = excluded.updated_at
          `,
        )
        .run({
          locationId: snapshot.locationId,
          locationName: snapshot.locationName,
          timestamp,
        });

      this.databaseService.connection
        .prepare(
          `
            INSERT INTO balances (
              employee_id,
              location_id,
              balance,
              version,
              synced_at,
              hcm_updated_at,
              source_version,
              status,
              freshness_status,
              last_refresh_attempt_at,
              last_refresh_error,
              created_at,
              updated_at
            )
            VALUES (
              @employeeId,
              @locationId,
              @balance,
              1,
              @syncedAt,
              @hcmUpdatedAt,
              @sourceVersion,
              @status,
              @freshnessStatus,
              @lastRefreshAttemptAt,
              @lastRefreshError,
              @timestamp,
              @timestamp
            )
            ON CONFLICT(employee_id, location_id) DO UPDATE SET
              balance = excluded.balance,
              version = balances.version + 1,
              synced_at = excluded.synced_at,
              hcm_updated_at = excluded.hcm_updated_at,
              source_version = excluded.source_version,
              status = excluded.status,
              freshness_status = excluded.freshness_status,
              last_refresh_attempt_at = excluded.last_refresh_attempt_at,
              last_refresh_error = excluded.last_refresh_error,
              updated_at = excluded.updated_at
          `,
        )
        .run({
          employeeId: snapshot.employeeId,
          locationId: snapshot.locationId,
          balance: snapshot.balance,
          timestamp,
          syncedAt: options.syncedAt,
          hcmUpdatedAt: snapshot.updatedAt,
          sourceVersion: snapshot.sourceVersion,
          status: options.status,
          freshnessStatus: BalanceFreshnessStatuses.Fresh,
          lastRefreshAttemptAt: timestamp,
          lastRefreshError: null,
        });
    });

    const balance = this.findByScope(snapshot.employeeId, snapshot.locationId);
    if (!balance) {
      throw new Error('Balance persistence failed unexpectedly.');
    }

    return balance;
  }
}

function mapBalanceRow(row: BalanceRow): BalanceRecord {
  return {
    employeeId: row.employee_id,
    employeeName: row.employee_name,
    locationId: row.location_id,
    locationName: row.location_name,
    balance: row.balance,
    version: row.version,
    syncedAt: row.synced_at,
    hcmUpdatedAt: row.hcm_updated_at,
    sourceVersion: row.source_version,
    status:
      row.status === BalanceStatuses.Drifted
        ? BalanceStatuses.Drifted
        : BalanceStatuses.Synced,
    metadata: {
      freshnessStatus:
        row.freshness_status === BalanceFreshnessStatuses.Stale
          ? BalanceFreshnessStatuses.Stale
          : BalanceFreshnessStatuses.Fresh,
      lastRefreshAttemptAt: row.last_refresh_attempt_at,
      lastRefreshError: row.last_refresh_error,
      lastSuccessfulRefreshAt: row.synced_at,
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
