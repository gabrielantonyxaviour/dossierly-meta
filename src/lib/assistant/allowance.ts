/*
 * The questions a day each account may ask (budgets kind `assistant_turns`, scope `user:<account>`) and Mila's own
 * model-spend sub-cap (kind `assistant_usd`, scope `global`). The allowance is reserved before the model is called
 * and given back if the turn fails first. `budgets` is keyed by UTC day.
 */
import type { Env } from "../server/env";
import { refundScoped, spend, spentToday } from "../server/budget";
import { dayKey } from "../server/util";
import { ALLOWANCE, ASSISTANT_DAILY_USD_CAP_DEFAULT, type AssistantPlan } from "./limits";

const MICRO = 1_000_000;
const scope = (accountId: string) => `user:${accountId}`;

export const questionsPerDay = (plan: AssistantPlan) => ALLOWANCE[plan].questionsPerDay;

/** Takes one question from today's allowance; null when none is left. Returns how many remain. */
export async function reserveQuestion(
  env: Env,
  accountId: string,
  plan: AssistantPlan,
): Promise<{ left: number; day: string } | null> {
  const day = dayKey();
  const cap = questionsPerDay(plan);
  if (!(await spend(env, scope(accountId), "assistant_turns", MICRO, cap * MICRO, day))) return null;
  try {
    const used = await spentToday(env, scope(accountId), "assistant_turns", day);
    return { day, left: Math.max(0, cap - Math.round(used / MICRO)) };
  } catch (error) {
    await refundQuestion(env, accountId, day);
    throw error;
  }
}

export async function refundQuestion(env: Env, accountId: string, day: string): Promise<void> {
  await refundScoped(env, scope(accountId), "assistant_turns", MICRO, day);
}

export async function questionsLeft(env: Env, accountId: string, plan: AssistantPlan): Promise<number> {
  const used = Math.round((await spentToday(env, scope(accountId), "assistant_turns")) / MICRO);
  return Math.max(0, questionsPerDay(plan) - used);
}

export function assistantUsdCap(env: Pick<Env, "ASSISTANT_DAILY_USD_CAP">): number {
  const n = Number(env.ASSISTANT_DAILY_USD_CAP);
  return Number.isFinite(n) && n > 0 ? n : ASSISTANT_DAILY_USD_CAP_DEFAULT;
}

/** Reserves model spend against Mila's own daily cap. False when it would pass the cap. */
export const reserveAssistantUsd = (env: Env, usd: number, day: string): Promise<boolean> =>
  spend(env, "global", "assistant_usd", Math.round(usd * MICRO), Math.round(assistantUsdCap(env) * MICRO), day);

/** The two global spend reservations belong to the same round and settle in one database statement. */
export async function settleAssistantCall(env: Env, day: string, reserved: number, actual: number) {
  const delta = Math.round(actual * MICRO) - Math.round(reserved * MICRO);
  if (delta === 0) return;
  await env.DB.prepare(
    "UPDATE budgets SET spent_micro = MAX(0, spent_micro + ?) " +
    "WHERE day = ? AND scope = 'global' AND kind IN ('model_usd', 'assistant_usd')",
  ).bind(delta, day).run();
}
