import { HOUSEHOLD_PEOPLE } from "../billing/plans";
import { removePerson } from "../account/remove-person";
import { caseClient } from "../case/client";
import { COLLECTIONS } from "../case/types";
import { caseKey, HOLDER } from "../people/identity";
import { acceptingPeople, liveHousehold, seatError } from "../people/plan";
import type { Env } from "../server/env";
import { ApiError } from "../server/http";
import { archiveCase } from "./archive";
import { ONBOARDING_COLUMNS, archivePrefix, copyBlob, deletePrefix, loadCase, readManifest } from "./storage";

type Row = { person_id: string; name: string | null; relation: string; permit_type: string | null };

/** Whether the holder has started a new case since: anything in it, or setup begun. */
async function holderInUse(env: Env, accountId: string) {
  const snap = await caseClient(accountId, env).snapshot();
  if (COLLECTIONS.some((k) => snap[k].length > 0)) return true;
  return Boolean(await env.DB.prepare("SELECT 1 FROM onboarding_progress WHERE account_id = ? AND person_id = ?")
    .bind(accountId, HOLDER).first());
}

/**
 * Brings a deleted case back exactly as it was. The holder's case replaces the current one; if a new case was
 * already started, that one is deleted first (kept 30 days, like any other). Anyone else rejoins the household
 * under their old id, which needs a free place on a Household year.
 */
export async function restoreCase(env: Env, accountId: string, archiveId: string): Promise<{ personId: string }> {
  const now = Date.now();
  const row = await env.DB.prepare(`UPDATE case_archives SET state = 'restoring', updated_at = ?
    WHERE id = ? AND account_id = ? AND state = 'archived' AND purge_at > ?
    AND NOT EXISTS (SELECT 1 FROM case_archives o WHERE o.account_id = case_archives.account_id
      AND o.person_id = case_archives.person_id AND o.state IN ('archiving','restoring'))
    RETURNING person_id, name, relation, permit_type`).bind(now, archiveId, accountId, now).first<Row>();
  if (!row) throw new ApiError(404, "This deleted case is no longer available", "archive_not_found");
  const personId = row.person_id;
  let inserted = false;
  try {
    const manifest = await readManifest(env, accountId, archiveId);
    if (!manifest || manifest.personId !== personId) throw new ApiError(410, "This deleted case could not be read", "archive_missing");
    if (personId === HOLDER) {
      if (await holderInUse(env, accountId)) await archiveCase(env, accountId, HOLDER);
    } else {
      inserted = await rejoin(env, accountId, row);
    }
    const key = caseKey(accountId, personId);
    await loadCase(env, key, manifest.dump);
    for (const original of manifest.blobs) {
      await copyBlob(env, `${archivePrefix(accountId, archiveId)}blobs/${original}`, original);
    }
    if (manifest.onboarding) await restoreOnboarding(env, accountId, personId, manifest.onboarding);
    await env.DB.prepare("UPDATE people SET seeded = 1 WHERE user_id = ? AND id = ?").bind(accountId, personId).run();
    await env.DB.prepare("DELETE FROM case_archives WHERE id = ?").bind(archiveId).run();
    await deletePrefix(env, archivePrefix(accountId, archiveId)).catch(() => undefined);
    return { personId };
  } catch (error) {
    if (inserted) await removePerson(env, accountId, personId).catch(() => undefined);
    await env.DB.prepare("UPDATE case_archives SET state = 'archived', updated_at = ? WHERE id = ?")
      .bind(Date.now(), archiveId).run();
    throw error;
  }
}

/** Re-adds a household member under the same id, so the case key and its file paths line up again. */
async function rejoin(env: Env, accountId: string, row: Row): Promise<boolean> {
  const existing = await env.DB.prepare("SELECT state FROM people WHERE user_id = ? AND id = ?")
    .bind(accountId, row.person_id).first<{ state: string }>();
  if (existing?.state === "active") throw new ApiError(409, "This person already has a case", "person_exists");
  if (existing) await removePerson(env, accountId, row.person_id); // finish an interrupted removal first
  const now = Date.now();
  const added = await env.DB.prepare(`INSERT INTO people (user_id,id,name,relation,permit_type,created_at,seeded,imported)
    SELECT ?,?,?,?,?,?,1,1 WHERE ${acceptingPeople} AND ${liveHousehold}
    AND (SELECT COUNT(*) FROM people WHERE user_id=?)<?`)
    .bind(accountId, row.person_id, row.name, row.relation, row.permit_type, now,
      accountId, accountId, accountId, now, now, accountId, HOUSEHOLD_PEOPLE).run();
  if (!added.meta?.changes) throw await seatError(env, accountId, now);
  return true;
}

async function restoreOnboarding(env: Env, accountId: string, personId: string, saved: Record<string, unknown>) {
  const cols = ONBOARDING_COLUMNS;
  await env.DB.prepare(`INSERT OR REPLACE INTO onboarding_progress (account_id, person_id, ${cols.join(", ")})
    VALUES (?, ?, ${cols.map(() => "?").join(", ")})`)
    .bind(accountId, personId, ...cols.map((c) => saved[c] ?? null)).run();
}
