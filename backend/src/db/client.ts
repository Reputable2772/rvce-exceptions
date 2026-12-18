import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import type { DatabaseSync as NodeDatabaseSync } from "node:sqlite";
import { Pool, type PoolClient } from "pg";
import { SCHEMA_TABLES_SQL } from "./schema.js";

const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as {
  DatabaseSync: typeof NodeDatabaseSync;
};

export type SqlPrimitive = string | number | null;

export interface DbExecutor {
  readonly dialect: "sqlite" | "postgres";
  all<T extends Record<string, unknown>>(sql: string, params?: readonly SqlPrimitive[]): Promise<T[]>;
  get<T extends Record<string, unknown>>(
    sql: string,
    params?: readonly SqlPrimitive[],
  ): Promise<T | undefined>;
  run(sql: string, params?: readonly SqlPrimitive[]): Promise<{ changes: number }>;
}

export interface DbAdapter extends DbExecutor {
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  initSchema(): Promise<void>;
  close(): Promise<void>;
}

export function toPostgresParams(sql: string): string {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

export function lockClause(executor: DbExecutor, tableAlias?: string): string {
  if (executor.dialect !== "postgres") {
    return "";
  }
  return tableAlias ? ` FOR UPDATE OF ${tableAlias}` : " FOR UPDATE";
}

function normalizeSqlitePath(databaseUrl: string): string {
  if (databaseUrl === ":memory:" || databaseUrl === "sqlite::memory:") {
    return ":memory:";
  }
  if (databaseUrl.startsWith("sqlite:///")) {
    return databaseUrl.slice("sqlite:///".length);
  }
  if (databaseUrl.startsWith("sqlite:")) {
    return databaseUrl.slice("sqlite:".length);
  }
  return databaseUrl;
}

class SqliteExecutor implements DbExecutor {
  readonly dialect = "sqlite" as const;

  constructor(protected readonly db: NodeDatabaseSync) {}

  async all<T extends Record<string, unknown>>(
    sql: string,
    params: readonly SqlPrimitive[] = [],
  ): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    return stmt.all(...params) as T[];
  }

  async get<T extends Record<string, unknown>>(
    sql: string,
    params: readonly SqlPrimitive[] = [],
  ): Promise<T | undefined> {
    const stmt = this.db.prepare(sql);
    return stmt.get(...params) as T | undefined;
  }

  async run(sql: string, params: readonly SqlPrimitive[] = []): Promise<{ changes: number }> {
    const stmt = this.db.prepare(sql);
    const res = stmt.run(...params);
    return { changes: Number(res.changes ?? 0) };
  }
}

class SqliteAdapter extends SqliteExecutor implements DbAdapter {
  constructor(filename: string) {
    const db = new DatabaseSync(filename);
    db.exec("PRAGMA foreign_keys = ON;");
    if (filename !== ":memory:") {
      db.exec("PRAGMA journal_mode = WAL;");
      db.exec("PRAGMA busy_timeout = 5000;");
    }
    super(db);
  }

  async initSchema(): Promise<void> {
    for (const ddl of SCHEMA_TABLES_SQL) {
      this.db.exec(ddl);
    }
    for (const alter of [
      "ALTER TABLE suppliers ADD COLUMN location TEXT",
      "ALTER TABLE customer_orders ADD COLUMN delivery_location TEXT",
    ]) {
      try {
        this.db.exec(alter);
      } catch {
        // Column already exists
      }
    }
  }

  async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = await fn(this);
      this.db.exec("COMMIT");
      return result;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  async close(): Promise<void> {
    this.db.close();
  }
}

class PostgresClientExecutor implements DbExecutor {
  readonly dialect = "postgres" as const;

  constructor(private readonly client: PoolClient | Pool) {}

  async all<T extends Record<string, unknown>>(
    sql: string,
    params: readonly SqlPrimitive[] = [],
  ): Promise<T[]> {
    const res = await this.client.query(toPostgresParams(sql), [...params]);
    return res.rows as T[];
  }

  async get<T extends Record<string, unknown>>(
    sql: string,
    params: readonly SqlPrimitive[] = [],
  ): Promise<T | undefined> {
    const rows = await this.all<T>(sql, params);
    return rows[0];
  }

  async run(sql: string, params: readonly SqlPrimitive[] = []): Promise<{ changes: number }> {
    const res = await this.client.query(toPostgresParams(sql), [...params]);
    return { changes: res.rowCount ?? 0 };
  }
}

class PostgresAdapter extends PostgresClientExecutor implements DbAdapter {
  constructor(private readonly pool: Pool) {
    super(pool);
  }

  async initSchema(): Promise<void> {
    for (const ddl of SCHEMA_TABLES_SQL) {
      await this.pool.query(ddl);
    }
    for (const alter of [
      "ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS location TEXT",
      "ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS delivery_location TEXT",
    ]) {
      await this.pool.query(alter);
    }
  }

  async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const tx = new PostgresClientExecutor(client);
      const result = await fn(tx);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export async function createDb(databaseUrl?: string): Promise<DbAdapter> {
  const url = databaseUrl ?? process.env.DATABASE_URL ?? "sqlite:./dunder_mifflin.db";
  let adapter: DbAdapter;
  if (url.startsWith("postgres://") || url.startsWith("postgresql://")) {
    adapter = new PostgresAdapter(new Pool({ connectionString: url }));
  } else {
    adapter = new SqliteAdapter(normalizeSqlitePath(url));
  }
  await adapter.initSchema();
  return adapter;
}

let sharedDbPromise: Promise<DbAdapter> | null = null;

export function getDb(): Promise<DbAdapter> {
  if (!sharedDbPromise) {
    sharedDbPromise = createDb();
  }
  return sharedDbPromise;
}

export interface InventoryFreshnessInput {
  physical_quantity: number;
  reserved_quantity: number;
  safety_buffer_qty: number;
  last_verified_at: string;
  stock_source: string;
  is_stale: number | boolean;
}

export function computeAvailableToPromise(inv: InventoryFreshnessInput): number {
  return Math.max(0, inv.physical_quantity - inv.reserved_quantity - inv.safety_buffer_qty);
}

export function computeInventoryStale(
  inv: Pick<InventoryFreshnessInput, "last_verified_at" | "stock_source" | "is_stale">,
  nowMs: number = Date.now(),
): boolean {
  if (Boolean(inv.is_stale) || inv.stock_source === "UNVERIFIED") {
    return true;
  }
  const staleHours = Number(process.env.INVENTORY_STALE_HOURS ?? "24");
  const verifiedMs = Date.parse(inv.last_verified_at);
  if (Number.isNaN(verifiedMs)) {
    return true;
  }
  return nowMs - verifiedMs > staleHours * 3_600_000;
}

export function computeSnapshotHash(payload: unknown): string {
  const canonical = JSON.stringify(payload);
  return `sha256:${createHash("sha256").update(canonical).digest("hex")}`;
}
