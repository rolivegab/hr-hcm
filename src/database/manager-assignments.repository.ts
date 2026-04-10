import { Injectable } from '@nestjs/common';

import type { ManagerAssignmentRecord } from '../shared/domain.js';
import { nowIso } from '../shared/time.js';
import { DatabaseService } from './database.service.js';

interface ManagerAssignmentRow {
  manager_id: string;
  employee_id: string;
  location_id: string;
  created_at: string;
  updated_at: string;
}

@Injectable()
export class ManagerAssignmentsRepository {
  public constructor(private readonly databaseService: DatabaseService) {}

  public upsert(input: {
    managerId: string;
    employeeId: string;
    locationId: string;
  }): ManagerAssignmentRecord {
    const timestamp = nowIso();
    this.databaseService.connection
      .prepare(
        `
          INSERT INTO manager_assignments (
            employee_id,
            location_id,
            manager_id,
            created_at,
            updated_at
          )
          VALUES (@employeeId, @locationId, @managerId, @timestamp, @timestamp)
          ON CONFLICT(employee_id, location_id) DO UPDATE SET
            manager_id = excluded.manager_id,
            updated_at = excluded.updated_at
        `,
      )
      .run({
        managerId: input.managerId,
        employeeId: input.employeeId,
        locationId: input.locationId,
        timestamp,
      });

    const assignment = this.findByScope(input.employeeId, input.locationId);
    if (!assignment) {
      throw new Error('Manager assignment upsert failed unexpectedly.');
    }

    return assignment;
  }

  public findByScope(
    employeeId: string,
    locationId: string,
  ): ManagerAssignmentRecord | null {
    const row = this.databaseService.connection
      .prepare(
        `
          SELECT
            manager_id,
            employee_id,
            location_id,
            created_at,
            updated_at
          FROM manager_assignments
          WHERE employee_id = ? AND location_id = ?
        `,
      )
      .get(employeeId, locationId) as ManagerAssignmentRow | undefined;

    return row ? mapManagerAssignmentRow(row) : null;
  }

  public listByManager(managerId: string): ManagerAssignmentRecord[] {
    const rows = this.databaseService.connection
      .prepare(
        `
          SELECT
            manager_id,
            employee_id,
            location_id,
            created_at,
            updated_at
          FROM manager_assignments
          WHERE manager_id = ?
          ORDER BY employee_id, location_id
        `,
      )
      .all(managerId) as ManagerAssignmentRow[];

    return rows.map(mapManagerAssignmentRow);
  }

  public isAssigned(
    managerId: string,
    employeeId: string,
    locationId: string,
  ): boolean {
    const row = this.databaseService.connection
      .prepare(
        `
          SELECT 1
          FROM manager_assignments
          WHERE manager_id = ? AND employee_id = ? AND location_id = ?
        `,
      )
      .get(managerId, employeeId, locationId) as { 1: number } | undefined;

    return Boolean(row);
  }
}

function mapManagerAssignmentRow(
  row: ManagerAssignmentRow,
): ManagerAssignmentRecord {
  return {
    managerId: row.manager_id,
    employeeId: row.employee_id,
    locationId: row.location_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
