import type { Env } from "../server/env";

/** D1 bind slots ?1 and ?2 are the account and person on both initial allocation and delivery retries. */
export const acceptsMail = `NOT EXISTS (SELECT 1 FROM account_deletions WHERE account_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM users WHERE id = ?1 AND erasing_people = 1)
  AND (?2 = 'me' OR EXISTS (SELECT 1 FROM people WHERE user_id = ?1 AND id = ?2 AND state = 'active'))`;

export async function canReceive(env: Env, accountId: string, personId = "me") {
  return !!(await env.DB.prepare(`SELECT 1 WHERE ${acceptsMail}`).bind(accountId, personId).first());
}
