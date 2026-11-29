import { HOUSEHOLD_PEOPLE } from "@/lib/billing/plans";
import { normalizedName } from "./planner-ids";
import { acceptingPeople, liveHousehold } from "./plan";
import { caseClient } from "@/lib/case/client";
import type { HouseholdMember } from "@/lib/case/types";
import type { Env } from "@/lib/server/env";
import { randomId } from "@/lib/server/util";

type Legacy = { id: string; name: string };

/** Pair identical ids first, then match names one-to-one (including households with two namesakes). */
function pairMembers(profile: HouseholdMember[], rows: Legacy[]) {
  const remaining = new Set(rows);
  const matches = new Map<HouseholdMember, Legacy>();
  for (const match of [
    (a: HouseholdMember, b: Legacy) => a.id === b.id,
    (a: HouseholdMember, b: Legacy) => normalizedName(a.name) === normalizedName(b.name),
  ]) {
    for (const member of profile) {
      if (matches.has(member)) continue;
      const row = [...remaining].find(row => match(member, row));
      if (row) {
        matches.set(member, row);
        remaining.delete(row);
      }
    }
  }
  return [
    ...profile.map(member => ({
      id: matches.get(member)?.id ?? randomId("p"), name: member.name, relation: member.relation,
      permit: member.permitType, legacy: member.id,
    })),
    ...Array.from(remaining, row => ({ ...row, relation: "friend", permit: null, legacy: null })),
  ];
}

export async function importHousehold(env: Env, accountId: string) {
  const q = (sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args);
  const pending = "EXISTS (SELECT 1 FROM people WHERE user_id=? AND id='me' AND imported=0)";
  if (!(await q(`SELECT 1 WHERE ${pending}`, accountId).first())) return;
  const now = Date.now();
  const canImport = `${pending} AND ${acceptingPeople} AND ${liveHousehold}`;
  const args = [accountId, accountId, accountId, accountId, now, now];
  if (!(await q(`SELECT 1 WHERE ${canImport}`, ...args).first())) {
    // A billing-only name has no planner relationship. Retain its source row for a future paid import.
    await q(`UPDATE people SET imported=1 WHERE user_id=? AND id='me'
      AND NOT EXISTS (SELECT 1 FROM household_members WHERE holder_id=?)`, accountId, accountId).run();
    return;
  }
  const [profile, legacy] = await Promise.all([
    caseClient(accountId, env).snapshot().then(snapshot => snapshot.profile),
    q("SELECT id,name FROM household_members WHERE holder_id=? ORDER BY created_at,id", accountId).all<Legacy>(),
  ]);
  // Only the winning batch consumes the old rows. Failed or overlapping reads can retry without restoring deletions.
  await env.DB.batch([
    ...pairMembers(profile.household ?? [], legacy.results).map(m => q(
      `INSERT INTO people (user_id,id,name,relation,permit_type,legacy_profile_id,created_at)
       SELECT ?,?,?,?,?,?,? WHERE ${canImport}
       AND (SELECT COUNT(*) FROM people WHERE user_id=?)<?`,
      accountId, m.id, m.name, m.relation, m.permit, m.legacy, now, ...args, accountId, HOUSEHOLD_PEOPLE,
    )),
    q(`DELETE FROM household_members WHERE holder_id=? AND ${pending}
      AND id IN (SELECT id FROM people WHERE user_id=?)`, accountId, accountId, accountId),
    q(`UPDATE people SET imported=1 WHERE user_id=? AND id='me' AND ${canImport}`, accountId, ...args),
  ]);
}
