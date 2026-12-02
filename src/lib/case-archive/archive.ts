import { removePerson } from "../account/remove-person";
import { deleteAccountKV, deleteAccountR2 } from "../account/blobs";
import { caseClient } from "../case/client";
import { caseKey, HOLDER } from "../people/identity";
import { acceptingPeople } from "../people/plan";
import { ownedPerson } from "../people/store";
import type { Env } from "../server/env";
import { ApiError } from "../server/http";
import { recordLedger } from "../server/ledger";
import { SAMPLE_USER_ID } from "../server/session";
import { randomId } from "../server/util";
import {
  CASE_ROOTS, KEEP_MS, ONBOARDING_COLUMNS, archivePrefix, clearCase, copyBlob, deletePrefix, exportCase, listKeys,
  manifestKey, type Manifest,
} from "./storage";

export type ArchiveSummary = {
  id: string; personId: string; name: string | null; relation: string; archivedAt: number; purgeAt: number;
};

/**
 * Deletes one person's case, keeping it restorable for 30 days. The case is copied out first (every case row,
 * Mila's chats, setup progress, files) and the live case is cleared only if nothing changed since the copy, so a
 * failure before that point leaves the case exactly as it was. The account holder's case empties and setup starts
 * again; anyone else is removed from the household as before. Money, connections, the letter address and usage stay.
 */
export async function archiveCase(env: Env, accountId: string, personId: string): Promise<ArchiveSummary> {
  if (accountId === SAMPLE_USER_ID) throw new ApiError(403, "The sample case cannot be deleted", "sample_account");
  if (!(await env.DB.prepare(`SELECT 1 WHERE ${acceptingPeople}`).bind(accountId, accountId).first())) {
    throw new ApiError(409, "Account deletion is in progress", "account_deleting");
  }
  const row = await ownedPerson(env, accountId, personId);
  const key = caseKey(accountId, personId);
  const profile = (await caseClient(key, env).snapshot()).profile;
  const id = randomId("arc");
  const now = Date.now();
  const summary: ArchiveSummary = {
    id, personId, name: profile.fullName ?? row.name ?? null, relation: profile.relation ?? row.relation,
    archivedAt: now, purgeAt: now + KEEP_MS,
  };
  try {
    await env.DB.prepare(`INSERT INTO case_archives
      (id,account_id,person_id,name,relation,permit_type,state,archived_at,purge_at,updated_at)
      VALUES (?,?,?,?,?,?,'archiving',?,?,?)`)
      .bind(id, accountId, personId, summary.name, summary.relation, profile.permitType ?? row.permit_type ?? null,
        now, summary.purgeAt, now).run();
  } catch {
    throw new ApiError(409, "This case is already being deleted", "case_busy");
  }

  try {
    const { dump, digest } = await exportCase(env, key);
    const onboarding = await env.DB.prepare(
      `SELECT ${ONBOARDING_COLUMNS.join(",")} FROM onboarding_progress WHERE account_id = ? AND person_id = ?`,
    ).bind(accountId, personId).first<Record<string, unknown>>();
    const blobs: string[] = [];
    for (const root of CASE_ROOTS) {
      for (const original of await listKeys(env, `${root}/${key}/`)) {
        if (await copyBlob(env, original, `${archivePrefix(accountId, id)}blobs/${original}`)) blobs.push(original);
      }
    }
    const manifest: Manifest = { v: 1, personId, dump, onboarding: onboarding ?? null, blobs };
    await env.BLOBS.put(manifestKey(accountId, id), JSON.stringify(manifest));
    await clearCase(env, key, digest);
  } catch (error) {
    await deletePrefix(env, archivePrefix(accountId, id)).catch(() => undefined);
    await env.DB.prepare("DELETE FROM case_archives WHERE id = ?").bind(id).run();
    throw error;
  }

  // From here the case lives in the archive. Finishing the live side must not undo that.
  if (personId === HOLDER) await resetHolder(env, accountId);
  else await removePerson(env, accountId, personId).catch(() => logCleanup(env, accountId, "person"));
  await env.DB.prepare("UPDATE case_archives SET state = 'archived', updated_at = ? WHERE id = ?")
    .bind(Date.now(), id).run();
  return summary;
}

/** The holder keeps the account, plan, connections and letter address; the case and its setup start from empty. */
async function resetHolder(env: Env, accountId: string) {
  const q = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values);
  for (const [store, wipe] of [
    ["r2", () => deleteAccountR2(env, accountId)],
    ["kv", () => deleteAccountKV(env, accountId)],
    ["rows", () => env.DB.batch([
      q("DELETE FROM tasks WHERE user_id = ?", accountId),
      q("DELETE FROM asr_jobs WHERE user_id = ?", accountId),
      q("DELETE FROM mcp_tokens WHERE account_id = ? AND case_user_id = ?", accountId, accountId),
      q("DELETE FROM onboarding_progress WHERE account_id = ? AND person_id = ?", accountId, HOLDER),
      q("UPDATE people SET seeded = 0, permit_type = NULL WHERE user_id = ? AND id = ?", accountId, HOLDER),
    ])],
  ] as const) {
    try { await wipe(); } catch { await logCleanup(env, accountId, store); }
  }
}

async function logCleanup(env: Env, accountId: string, store: string) {
  try {
    await recordLedger(env, { userId: null, kind: "job", what: "case.archive.cleanup_failure", detail: { accountId, store } });
  } catch { /* Logging must never fail a deletion that already holds the case safely. */ }
}
