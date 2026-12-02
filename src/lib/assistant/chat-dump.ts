import type { SqlLike } from "../case/store";

/* Mila's chats for a deleted-case archive: every row of the three chat tables, by fixed column lists. */

const TABLES = {
  chat_threads: ["id", "title", "pinned", "origin", "origin_page", "version", "created_at", "updated_at", "archived_at"],
  chat_messages: ["id", "thread_id", "role", "content", "page", "created_at"],
  chat_drafts: ["id", "thread_id", "kind", "fields", "saved_ref", "status", "created_at", "updated_at"],
} as const;
type Table = keyof typeof TABLES;
export type ChatRows = Record<Table, Record<string, unknown>[]>;

const names = Object.keys(TABLES) as Table[];

export function dumpChat(sql: SqlLike): ChatRows {
  const out = {} as ChatRows;
  for (const t of names) out[t] = sql.exec(`SELECT ${TABLES[t].join(", ")} FROM ${t} ORDER BY id`);
  return out;
}

/** Threads first, so messages and drafts land beside their thread. The caller clears storage first. */
export function loadChat(sql: SqlLike, rows: ChatRows): void {
  sql.transactionSync(() => {
    for (const t of names) {
      const cols = TABLES[t];
      const insert = `INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`;
      for (const row of rows[t] ?? []) sql.exec(insert, ...cols.map((c) => row[c] ?? null));
    }
  });
}
