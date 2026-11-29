import { HOUSEHOLD_PEOPLE } from "@/lib/billing/plans";
import type { Env } from "@/lib/server/env";
import { ApiError } from "@/lib/server/http";

/** Bind account id and the same timestamp twice inside the seat reservation statement. */
export const liveHousehold = `EXISTS (SELECT 1 FROM entitlements WHERE user_id=? AND plan='household_year'
  AND revoked_at IS NULL AND starts_at<=? AND expires_at>?)`;

export async function seatError(env: Env, accountId: string, now: number) {
  const grant = await env.DB.prepare(`SELECT 1 WHERE ${liveHousehold}`).bind(accountId, now, now).first();
  return grant
    ? new ApiError(409, `A Household year covers up to ${HOUSEHOLD_PEOPLE} people`, "household_full")
    : new ApiError(402, "Adding a person requires a Household year", "payment_required");
}
