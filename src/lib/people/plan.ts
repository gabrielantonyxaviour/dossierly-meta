import { HOUSEHOLD_PEOPLE } from "@/lib/billing/plans";
import type { Env } from "@/lib/server/env";
import { ApiError } from "@/lib/server/http";

/** Bind account id and the same timestamp twice inside the seat reservation statement. */
export const liveHousehold = `EXISTS (SELECT 1 FROM entitlements WHERE user_id=? AND plan='household_year'
  AND revoked_at IS NULL AND starts_at<=? AND expires_at>?)`;

// Check inside the insert so erasure and seat reservation cannot race.
export const acceptingPeople = `EXISTS (SELECT 1 FROM users WHERE id=? AND erasing_people=0)
  AND NOT EXISTS (SELECT 1 FROM account_deletions WHERE account_id=?)`;

export async function seatError(env: Env, accountId: string, now: number) {
  if (!(await env.DB.prepare(`SELECT 1 WHERE ${acceptingPeople}`).bind(accountId, accountId).first())) {
    return new ApiError(409, "Account deletion is in progress", "account_deleting");
  }
  const grant = await env.DB.prepare(`SELECT 1 WHERE ${liveHousehold}`).bind(accountId, now, now).first();
  return grant
    ? new ApiError(409, `A Household year covers up to ${HOUSEHOLD_PEOPLE} people`, "household_full")
    : new ApiError(402, "Adding a person requires a Household year", "payment_required");
}
