import type { SqlLike } from "../case/store";

type Statement = { all(...p: unknown[]): unknown[] };
type Database = { exec(sql: string): void; prepare(sql: string): Statement };

/**
 * A real SQLite behind the same SqlLike the Durable Object's storage gives ChatStore, for `next dev` (no CASE_DO
 * binding) and tests. Needs Node 22+ (node:sqlite), like the local D1. Never used inside Workers.
 */
export function localChatSql(): SqlLike {
  const sqlite = process.getBuiltinModule?.("node:sqlite") as unknown as
    | { DatabaseSync: new (path: string) => Database }
    | undefined;
  if (!sqlite) throw new Error("Local chat storage needs Node 22+ (node:sqlite)");
  const db = new sqlite.DatabaseSync(":memory:");
  let depth = 0;
  return {
    exec<T>(query: string, ...bindings: unknown[]): T[] {
      const args = bindings.map((b) => (b === undefined ? null : b));
      return db.prepare(query).all(...args).map((r) => ({ ...(r as object) }) as T);
    },
    transactionSync<T>(fn: () => T): T {
      if (depth > 0) return fn();
      db.exec("BEGIN");
      depth++;
      try {
        const out = fn();
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      } finally {
        depth--;
      }
    },
  };
}
