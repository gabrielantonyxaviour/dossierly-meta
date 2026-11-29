/*
 * The questions a day each account may ask (budgets kind `assistant_turns`, scope `user:<account>`) and Mila's own
 * model-spend sub-cap (kind `assistant_usd`, scope `global`). The allowance is reserved before the model is called
 * and given back if the turn fails first. `budgets` is keyed by UTC day.
 */
import type { Env } from "../server/env";
import { refundScoped, settleSpend, spend, spentToday } from "../server/budget";
import { ALLOWANCE, ASSISTANT_DAILY_USD_CAP_DEFAULT, type AssistantPlan } from "./limits";

const MICRO = 1_000_000;
const scope = (accountId: string) => `user:${accountId}`;

export const questionsPerDay = (plan: AssistantPlan) => ALLOWANCE[plan].questionsPerDay;

/** Takes one question from today's allowance; null when none is left. Returns how many remain. */
export async function reserveQuestion(env: Env, accountId: string, plan: AssistantPlan): Promise<{ left: number } | null> {
  const cap = questionsPerDay(plan);
  if (!(await spend(env, scope(accountId), "assistant_turns", MICRO, cap * MICRO))) return null;
  return { left: Math.max(0, cap - Math.round((await spentToday(env, scope(accountId), "assistant_turns")) / MICRO)) };
}

export async function refundQuestion(env: Env, accountId: string): Promise<void> {
  await refundScoped(env, scope(accountId), "assistant_turns", MICRO).catch(() => undefined);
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
export const reserveAssistantUsd = (env: Env, usd: number): Promise<boolean> =>
  spend(env, "global", "assistant_usd", Math.round(usd * MICRO), Math.round(assistantUsdCap(env) * MICRO));

export const settleAssistantUsd = (env: Env, reserved: number, actual: number): Promise<void> =>
  settleSpend(env, "assistant_usd", reserved, actual).catch(() => undefined);
