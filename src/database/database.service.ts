import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import BetterSqlite3, { type Database as SqliteDatabase } from 'better-sqlite3';

import { APP_CONFIG, type AppConfig } from '../config/app-config.js';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private db!: SqliteDatabase;

  public constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  public onModuleInit(): void {
    this.db = new BetterSqlite3(this.config.databasePath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.ensureSchema();
  }

  public onModuleDestroy(): void {
    if (this.db?.open) {
      this.db.close();
    }
  }

  public get connection(): SqliteDatabase {
    return this.db;
  }

  public transaction<T>(handler: () => T): T {
    return this.connection.transaction(handler)();
  }

  private ensureSchema(): void {
    this.connection.exec(`
      CREATE TABLE IF NOT EXISTS employees (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS locations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS balances (
        employee_id TEXT NOT NULL,
        location_id TEXT NOT NULL,
        balance REAL NOT NULL CHECK (balance >= 0),
        version INTEGER NOT NULL DEFAULT 0,
        synced_at TEXT,
        hcm_updated_at TEXT,
        source_version INTEGER,
        status TEXT NOT NULL DEFAULT 'SYNCED',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (employee_id, location_id),
        FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
        FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS time_off_requests (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL,
        location_id TEXT NOT NULL,
        amount REAL NOT NULL CHECK (amount > 0),
        status TEXT NOT NULL,
        deducted_at TEXT,
        last_error TEXT,
        created_with_hcm_validation INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (employee_id) REFERENCES employees(id),
        FOREIGN KEY (location_id) REFERENCES locations(id)
      );

      CREATE TABLE IF NOT EXISTS hcm_webhook_subscriptions (
        provider TEXT PRIMARY KEY,
        subscription_id TEXT NOT NULL UNIQUE,
        secret TEXT NOT NULL,
        callback_url TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS manager_assignments (
        employee_id TEXT NOT NULL,
        location_id TEXT NOT NULL,
        manager_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (employee_id, location_id)
      );
    `);

    this.ensureBalanceMetadataColumns();
  }

  private ensureBalanceMetadataColumns(): void {
    const balanceColumns = this.connection
      .prepare("PRAGMA table_info('balances')")
      .all() as Array<{ name: string }>;
    const columnNames = new Set(balanceColumns.map((column) => column.name));

    if (!columnNames.has('freshness_status')) {
      this.connection.exec(`
        ALTER TABLE balances
        ADD COLUMN freshness_status TEXT NOT NULL DEFAULT 'FRESH'
      `);
    }

    if (!columnNames.has('last_refresh_attempt_at')) {
      this.connection.exec(`
        ALTER TABLE balances
        ADD COLUMN last_refresh_attempt_at TEXT
      `);
    }

    if (!columnNames.has('last_refresh_error')) {
      this.connection.exec(`
        ALTER TABLE balances
        ADD COLUMN last_refresh_error TEXT
      `);
    }
  }
}
