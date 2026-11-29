import { HOUSEHOLD_PEOPLE } from "@/lib/billing/plans";
import { caseClient, seedPersonProfile } from "@/lib/case/client";
import type { Env } from "@/lib/server/env";
import { ApiError } from "@/lib/server/http";
import { randomId } from "@/lib/server/util";
import { importHousehold } from "./backfill";
import { caseKey } from "./identity";
import { acceptingPeople, liveHousehold, seatError } from "./plan";
import type { PersonInput, PersonRow } from "./schema";

const fields = "id,name,relation,permit_type,seeded";
export const notYourPerson = () => new ApiError(403, "This person does not belong to your account", "not_your_person");

export async function personRows(env: Env, accountId: string) {
  await importHousehold(env, accountId);
  const { results } = await env.DB.prepare(
    `SELECT ${fields} FROM people WHERE user_id=? AND state='active' ORDER BY (id='me') DESC,created_at,id`,
  ).bind(accountId).all<PersonRow>();
  return results;
}

export async function ownedPerson(env: Env, accountId: string, id: string) {
  await importHousehold(env, accountId);
  const row = await env.DB.prepare(
    `SELECT ${fields} FROM people WHERE user_id=? AND id=? AND state='active'`,
  ).bind(accountId, id).first<PersonRow>();
  if (!row) throw notYourPerson();
  return row;
}

/** Retryable first access. The DO seeds an empty profile once, preserving edits after a partial D1 failure. */
export async function openPerson(env: Env, accountId: string, row: PersonRow) {
  const key = caseKey(accountId, row.id);
  if (!row.seeded) {
    await seedPersonProfile(env, key, { fullName: row.name, permitType: row.permit_type });
    await env.DB.prepare("UPDATE people SET seeded=1 WHERE user_id=? AND id=?").bind(accountId, row.id).run();
  }
  return caseClient(key, env);
}

export async function addPerson(env: Env, accountId: string, input: PersonInput): Promise<PersonRow> {
  await importHousehold(env, accountId);
  const id = randomId("p");
  const now = Date.now();
  const added = await env.DB.prepare(
    `INSERT INTO people (user_id,id,name,relation,permit_type,created_at)
     SELECT ?,?,?,?,?,? WHERE ${acceptingPeople} AND ${liveHousehold}
     AND (SELECT COUNT(*) FROM people WHERE user_id=?)<?`,
  ).bind(accountId, id, input.name, input.relation, input.permitType ?? null, now,
    accountId, accountId, accountId, now, now, accountId, HOUSEHOLD_PEOPLE).run();
  if (!added.meta?.changes) throw await seatError(env, accountId, now);
  return { id, name: input.name, relation: input.relation, permit_type: input.permitType ?? null, seeded: 0 };
}
