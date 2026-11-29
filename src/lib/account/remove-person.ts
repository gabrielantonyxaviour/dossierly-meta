import { removeLegacyHouseholdMember } from "../case/client";
import { retirePersonAddress } from "../inbound/address";
import { caseKey } from "../people/identity";
import type { Env } from "../server/env";
import { ApiError } from "../server/http";
import { wipeCaseStorage } from "./case-storage";
import { scopedCaseRows } from "./rows";

export async function removePerson(env: Env, accountId: string, personId: string): Promise<void> {
  if (personId === "me") {
    throw new ApiError(409, "Delete the account to remove the account holder", "holder_protected");
  }
  const row = await env.DB.prepare(`UPDATE people SET state = 'deleting' WHERE user_id = ? AND id = ?
    RETURNING legacy_profile_id`).bind(accountId, personId).first<{ legacy_profile_id: string | null }>();
  if (!row) throw new ApiError(403, "This person does not belong to your account", "not_your_person");
  const key = caseKey(accountId, personId);
  await retirePersonAddress(env, accountId, personId);
  if (row.legacy_profile_id) await removeLegacyHouseholdMember(env, accountId, row.legacy_profile_id);
  await wipeCaseStorage(env, key);
  // Bar new requests throughout cleanup, and retain the deleting person on failure so a retry can finish.
  const rows = () => [
    ...scopedCaseRows(env, accountId, personId),
    env.DB.prepare("DELETE FROM watch_messages WHERE account_id = ? AND person_id = ?").bind(accountId, personId),
    env.DB.prepare("DELETE FROM ledger WHERE user_id = ? AND person_id = ?").bind(accountId, personId),
    env.DB.prepare("UPDATE runs SET user_id = NULL, person_id = NULL WHERE user_id = ? AND person_id = ?")
      .bind(accountId, personId),
  ];
  await env.DB.batch(rows());
  await wipeCaseStorage(env, key);
  await env.DB.batch([
    ...rows(),
    env.DB.prepare("DELETE FROM people WHERE user_id = ? AND id = ? AND state = 'deleting'").bind(accountId, personId),
  ]);
}
