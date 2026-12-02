import { eraseAccountArchives } from "../case-archive/purge";
import { retireAccountAddress } from "../inbound/address";
import { caseKey } from "../people/identity";
import { disconnectAll } from "../server/connections/delete";
import type { Env } from "../server/env";
import { ApiError } from "../server/http";
import { SAMPLE_USER_ID } from "../server/session";
import { sweepDeletedAccount, wipeCaseStorage } from "./case-storage";
import { personalDataStatements } from "./rows";

/** External cleanup precedes the atomic D1 erasure, leaving failed storage cleanup retryable. */
export async function deleteAccount(env: Env, userId: string): Promise<void> {
  if (userId === SAMPLE_USER_ID) throw new ApiError(403, "The sample account cannot be deleted", "sample_account");
  // The insert trigger bars new cases between this enumeration and the final D1 transaction.
  await env.DB.prepare("UPDATE users SET erasing_people = 1 WHERE id = ?").bind(userId).run();
  await env.DB.prepare("UPDATE people SET state = 'deleting' WHERE user_id = ?").bind(userId).run();
  const { results } = await env.DB.prepare("SELECT id FROM people WHERE user_id = ? AND id != 'me'")
    .bind(userId).all<{ id: string }>();
  const keys = [userId, ...results.map(row => caseKey(userId, row.id))];
  await disconnectAll(env, userId);
  await retireAccountAddress(env, userId);
  for (const key of keys) await wipeCaseStorage(env, key);
  await eraseAccountArchives(env, userId);
  await env.DB.batch(personalDataStatements(env, userId, Date.now(), results.map(row => row.id)));
  for (const key of keys) await sweepDeletedAccount(env, userId, key);
  await eraseAccountArchives(env, userId).catch(() => undefined);
}
