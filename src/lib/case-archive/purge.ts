import type { Env } from "../server/env";
import { ApiError } from "../server/http";
import { KEEP_MS, archivePrefix, deletePrefix, readManifest } from "./storage";
import type { ArchiveSummary } from "./archive";

const STUCK_MS = 60 * 60_000;
type Row = {
  id: string; account_id: string; person_id: string; name: string | null; relation: string; state: string;
  archived_at: number; purge_at: number;
};

export async function listArchives(env: Env, accountId: string, now = Date.now()): Promise<ArchiveSummary[]> {
  const { results } = await env.DB.prepare(`SELECT id, person_id, name, relation, archived_at, purge_at
    FROM case_archives WHERE account_id = ? AND state = 'archived' AND purge_at > ? ORDER BY archived_at DESC`)
    .bind(accountId, now).all<Row>();
  return results.map((r) => ({
    id: r.id, personId: r.person_id, name: r.name, relation: r.relation, archivedAt: r.archived_at, purgeAt: r.purge_at,
  }));
}

async function erase(env: Env, accountId: string, id: string) {
  await deletePrefix(env, archivePrefix(accountId, id));
  await env.DB.prepare("DELETE FROM case_archives WHERE id = ?").bind(id).run();
}

/** The person's own "Erase now": gone at once instead of after 30 days. */
export async function eraseArchive(env: Env, accountId: string, id: string): Promise<void> {
  const row = await env.DB.prepare("SELECT id FROM case_archives WHERE id = ? AND account_id = ? AND state = 'archived'")
    .bind(id, accountId).first<{ id: string }>();
  if (!row) throw new ApiError(404, "This deleted case is no longer available", "archive_not_found");
  await erase(env, accountId, id);
}

/** Account deletion: every deleted case's copy and index row. */
export async function eraseAccountArchives(env: Env, accountId: string): Promise<void> {
  await deletePrefix(env, archivePrefix(accountId));
  await env.DB.prepare("DELETE FROM case_archives WHERE account_id = ?").bind(accountId).run();
}

/**
 * Nightly: erases every deleted case past its 30 days. A deletion or restore interrupted for over an hour is
 * settled: a finished copy becomes a normal deleted case (restorable, erased on time); an unfinished copy is dropped,
 * because the live case was only cleared after the copy was complete.
 */
export async function purgeArchives(env: Env, now = Date.now()): Promise<{ erased: number; settled: number }> {
  let erased = 0;
  let settled = 0;
  const { results } = await env.DB.prepare(`SELECT id, account_id, person_id, state, archived_at, purge_at
    FROM case_archives WHERE (state = 'archived' AND purge_at <= ?)
    OR (state IN ('archiving','restoring') AND updated_at <= ?) LIMIT 200`)
    .bind(now, now - STUCK_MS).all<Row>();
  for (const r of results) {
    try {
      if (r.state === "archived") {
        await erase(env, r.account_id, r.id);
        erased++;
      } else if (r.state === "restoring" || (await readManifest(env, r.account_id, r.id))) {
        await env.DB.prepare("UPDATE case_archives SET state = 'archived', purge_at = ?, updated_at = ? WHERE id = ?")
          .bind(Math.max(r.purge_at, r.archived_at + KEEP_MS), now, r.id).run();
        settled++;
      } else {
        await erase(env, r.account_id, r.id);
        settled++;
      }
    } catch { /* The next night retries this row. */ }
  }
  return { erased, settled };
}
