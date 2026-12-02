import { utcMonthStart } from "../admin/reporting";
import { ModelError } from "../model/types";
import type { Env } from "../server/env";
import { randomId } from "../server/util";

export const USER_CAP_MESSAGE = "You've used this month's AI allowance for your plan. It resets on the 1st.";
const HOLD_MS = 15 * 60_000; // Covers a full multi-round turn, and releases abandoned Worker reservations.

/** A single conditional insert checks posted runs, this turn's receipts and other in-flight turns. */
export async function reserveMonthly(env: Env, accountId: string, cap: number, estimate: number, now: number) {
  const id = randomId("hold", 12);
  const [, result] = await env.DB.batch([
    env.DB.prepare("DELETE FROM assistant_spend_holds WHERE expires_at <= ?").bind(now),
    env.DB.prepare(`INSERT INTO assistant_spend_holds (id, account_id, month_start, amount_micro, expires_at)
      SELECT ?1, ?2, ?3, ?4, ?5 WHERE ?4
        + (SELECT COALESCE(SUM(cost_micro),0) FROM runs WHERE user_id = ?2 AND ts BETWEEN ?3 AND ?6)
        + (SELECT COALESCE(SUM(amount_micro),0) FROM assistant_spend_holds WHERE account_id = ?2 AND month_start = ?3)
        <= ?7`).bind(id, accountId, utcMonthStart(now), Math.round(estimate * 1e6), now + HOLD_MS, now,
        Math.round(cap * 1e6)),
  ]) as { meta: { changes: number } }[];
  if (!result.meta.changes) throw new ModelError(USER_CAP_MESSAGE, "user_cap", 429);
  return id;
}

export const releaseMonthly = (env: Env, id: string) =>
  env.DB.prepare("DELETE FROM assistant_spend_holds WHERE id = ?").bind(id);

export async function settleMonthly(env: Env, id: string, actual: number) {
  await env.DB.prepare("UPDATE assistant_spend_holds SET amount_micro = ?, expires_at = ? WHERE id = ?")
    .bind(Math.round(actual * 1e6), Date.now() + HOLD_MS, id).run();
}
