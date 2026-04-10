import { Injectable } from '@nestjs/common';

import { DatabaseService } from './database.service.js';
import {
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
  source_version: string | null;
  status: string;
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
              created_at,
              updated_at
            )
            VALUES (
              @employeeId,
              @locationId,
              @balance,
              1,
              @timestamp,
              @hcmUpdatedAt,
              @sourceVersion,
              @status,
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
              updated_at = excluded.updated_at
          `,
        )
        .run({
          employeeId: snapshot.employeeId,
          locationId: snapshot.locationId,
          balance: snapshot.balance,
          timestamp,
          hcmUpdatedAt: snapshot.updatedAt,
          sourceVersion: snapshot.sourceVersion ?? null,
          status: BalanceStatuses.Synced,
        });
    });

    const balance = this.findByScope(snapshot.employeeId, snapshot.locationId);
    if (!balance) {
      throw new Error('Balance upsert failed unexpectedly.');
    }

    return balance;
  }

  public markDrifted(
    snapshot: HcmBalanceSnapshot,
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
              created_at,
              updated_at
            )
            VALUES (
              @employeeId,
              @locationId,
              @balance,
              1,
              NULL,
              @hcmUpdatedAt,
              @sourceVersion,
              @status,
              @timestamp,
              @timestamp
            )
            ON CONFLICT(employee_id, location_id) DO UPDATE SET
              balance = excluded.balance,
              version = balances.version + 1,
              hcm_updated_at = excluded.hcm_updated_at,
              source_version = excluded.source_version,
              status = excluded.status,
              updated_at = excluded.updated_at
          `,
        )
        .run({
          employeeId: snapshot.employeeId,
          locationId: snapshot.locationId,
          balance: snapshot.balance,
          timestamp,
          hcmUpdatedAt: snapshot.updatedAt,
          sourceVersion: snapshot.sourceVersion ?? null,
          status: BalanceStatuses.Drifted,
        });
    });

    const balance = this.findByScope(snapshot.employeeId, snapshot.locationId);
    if (!balance) {
      throw new Error('Balance drift reconciliation failed unexpectedly.');
    }

    return balance;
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
            updated_at = @timestamp
          WHERE employee_id = @employeeId AND location_id = @locationId
        `,
      )
      .run({
        nextBalance,
        status: BalanceStatuses.Drifted,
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
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
