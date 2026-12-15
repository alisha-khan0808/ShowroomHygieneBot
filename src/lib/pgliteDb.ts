import { AsyncLocalStorage } from "node:async_hooks";
import { types, type PGliteInterface } from "@electric-sql/pglite";
import type { Db, Queryable, QueryResult } from "./db";

// DATE as YYYY-MM-DD strings, matching the pg type parser used with Postgres.
export const PGLITE_QOPTS = { parsers: { [types.DATE]: (v: string) => v } };

/**
 * Embedded Postgres (PGlite) with the same ambient-transaction semantics as PgDb.
 * Used by the tests and by local mode (LOCAL_MODE=1). PGlite has a single connection, so statements outside a
 * transaction are serialised behind any running transaction.
 */
export class PgliteDb implements Db {
  private als = new AsyncLocalStorage<Queryable>();
  private chain: Promise<unknown> = Promise.resolve();
  private ready: Promise<PGliteInterface>;

  constructor(pg: PGliteInterface | Promise<PGliteInterface>) {
    this.ready = Promise.resolve(pg);
  }

  get pg(): Promise<PGliteInterface> {
    return this.ready;
  }

  private wrap(r: { rows: any[]; affectedRows?: number }): QueryResult<any> {
    // pg reports the row count for SELECTs too; PGlite reports affectedRows = 0 there.
    return { rows: r.rows, rowCount: r.rows.length || r.affectedRows || 0 };
  }

  async query<T = any>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const inTx = this.als.getStore();
    if (inTx) return inTx.query<T>(sql, params);
    const pg = await this.ready;
    const run = this.chain.then(() => pg.query(sql, params as any[], PGLITE_QOPTS));
    this.chain = run.catch(() => undefined);
    return this.wrap(await run);
  }

  async tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    const outer = this.als.getStore();
    if (outer) return fn(outer);
    const pg = await this.ready;
    const run = this.chain.then(() =>
      pg.transaction(async (tx) => {
        const q: Queryable = {
          query: async <R = any>(sql: string, params: unknown[] = []) => this.wrap(await tx.query<R>(sql, params as any[], PGLITE_QOPTS)) as QueryResult<R>,
        };
        return this.als.run(q, () => fn(q));
      }),
    );
    this.chain = run.catch(() => undefined);
    return run as Promise<T>;
  }
}
