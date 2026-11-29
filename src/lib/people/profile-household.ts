import { HOUSEHOLD_PEOPLE } from "@/lib/billing/plans";
import type { CaseClient } from "@/lib/case/client";
import { profilePatchSchema, type HouseholdMember } from "@/lib/case/types";
import type { Env } from "@/lib/server/env";
import { ApiError } from "@/lib/server/http";
import { randomId } from "@/lib/server/util";
import { acceptingPeople, liveHousehold, seatError } from "./plan";
import { openPerson, ownedPerson } from "./store";

type Context = { env: Env; accountId: string; userId: string };

/** The older onboarding form also creates cases. Removing a name from a fee calculation never erases a case. */
export async function saveHouseholdProfile(client: CaseClient, ctx: Context, input: unknown) {
  const patch = profilePatchSchema.parse(input);
  if (!patch.household?.length || ctx.userId !== ctx.accountId) return client.patchProfile(patch);
  const { env, accountId } = ctx;
  const members = patch.household;
  if (new Set(members.map(m => m.id)).size !== members.length) {
    throw new ApiError(400, "A household member was repeated", "invalid_request");
  }

  const now = Date.now();
  const entitled = await env.DB.prepare(`SELECT 1 WHERE ${liveHousehold}`).bind(accountId, now, now).first();
  if (!entitled) return client.patchProfile(patch);

  const seeds = members.map(m => ({ ...m, personId: randomId("p") }));
  // One conditional statement reserves all newly requested seats, even when two forms are submitted together.
  await env.DB.prepare(`WITH requested AS (
      SELECT value AS m FROM json_each(?) WHERE NOT EXISTS (
        SELECT 1 FROM people WHERE user_id=? AND legacy_profile_id=json_extract(value,'$.id')
      )
    ) INSERT INTO people (user_id,id,name,relation,permit_type,legacy_profile_id,created_at)
    SELECT ?,json_extract(m,'$.personId'),json_extract(m,'$.name'),json_extract(m,'$.relation'),
      json_extract(m,'$.permitType'),json_extract(m,'$.id'),? FROM requested
    WHERE ${acceptingPeople} AND ${liveHousehold}
    AND (SELECT COUNT(*) FROM people WHERE user_id=?) + (SELECT COUNT(*) FROM requested)<=?`)
    .bind(JSON.stringify(seeds), accountId, accountId, now, accountId, accountId, accountId, now, now,
      accountId, HOUSEHOLD_PEOPLE).run();

  const linked = await env.DB.prepare(
    "SELECT legacy_profile_id,id FROM people WHERE user_id=? AND state='active' AND legacy_profile_id IS NOT NULL",
  ).bind(accountId).all<{ legacy_profile_id: string; id: string }>();
  const ids = new Map(linked.results.map(r => [r.legacy_profile_id, r.id]));
  if (members.some(m => !ids.has(m.id))) {
    const reason = await seatError(env, accountId, now);
    if (reason.code === "account_deleting") throw reason;
    return client.patchProfile(patch);
  }

  const prior = (await client.snapshot()).profile.household ?? [];
  for (const member of members) {
    const old = prior.find(m => m.id === member.id);
    const changes = changedFields(old, member);
    if (Object.keys(changes).length) {
      const row = await ownedPerson(env, accountId, ids.get(member.id)!);
      await (await openPerson(env, accountId, row)).patchProfile(changes);
    }
  }
  return client.patchProfile(patch);
}

function changedFields(old: HouseholdMember | undefined, member: HouseholdMember) {
  return {
    ...(old?.name === member.name ? {} : { fullName: member.name }),
    ...(old?.relation === member.relation ? {} : { relation: member.relation }),
    ...(old?.permitType === member.permitType ? {} : { permitType: member.permitType }),
  };
}
