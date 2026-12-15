import { AsyncLocalStorage } from "node:async_hooks";
import { Pool, types, type PoolClient } from "pg";

// DATE columns are business-local calendar dates: keep them as YYYY-MM-DD strings (no timezone shifting).
types.setTypeParser(1082, (v: string) => v);

export interface QueryResult<T> {
  rows: T[];
  rowCount: number;
}

/** Minimal query surface shared by the pg pool, a pg transaction client and PGlite (tests). */
export interface Queryable {
  query<T = any>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface Db extends Queryable {
  /**
   * Run fn inside a single transaction. While it runs, any `db.query` issued from the same async context joins the
   * transaction (so helpers that receive the Db instead of the handle still see and lock the same rows), and nested
   * `tx` calls reuse it.
   */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
}

export class PgDb implements Db {
  private als = new AsyncLocalStorage<Queryable>();
  constructor(private pool: Pool) {}

  static fromUrl(url: string): PgDb {
    return new PgDb(new Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10_000 }));
  }

  async query<T = any>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const inTx = this.als.getStore();
    if (inTx) return inTx.query<T>(sql, params);
    const r = await this.pool.query(sql, params as any[]);
    return { rows: r.rows as T[], rowCount: r.rowCount ?? 0 };
  }

  async tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    const outer = this.als.getStore();
    if (outer) return fn(outer);
    const client: PoolClient = await this.pool.connect();
    const q: Queryable = {
      query: async <R = any>(sql: string, params: unknown[] = []) => {
        const r = await client.query(sql, params as any[]);
        return { rows: r.rows as R[], rowCount: r.rowCount ?? 0 };
      },
    };
    try {
      await client.query("begin");
      const out = await this.als.run(q, () => fn(q));
      await client.query("commit");
      return out;
    } catch (e) {
      await client.query("rollback").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  async end(): Promise<void> {
    await this.pool.end();
  }
}

export async function one<T>(q: Queryable, sql: string, params: unknown[] = []): Promise<T | null> {
  const r = await q.query<T>(sql, params);
  return r.rows[0] ?? null;
}
