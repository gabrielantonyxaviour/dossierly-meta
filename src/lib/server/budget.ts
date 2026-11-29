import type { Env } from "./env";
import { splitCaseKey } from "../people/identity";
import { dayKey } from "./util";

export type BudgetKind = "model_usd" | "search_calls" | "assistant_turns" | "assistant_usd";
const MICRO = 1_000_000;
/** Daily global caps; MODEL_DAILY_USD_CAP and SEARCH_DAILY_CAP override them. */
export const GLOBAL_CAPS: Record<BudgetKind, number> = { model_usd: 5, search_calls: 40, assistant_turns: 0, assistant_usd: 1.5 };
const USER_CAPS: Partial<Record<BudgetKind, number>> = { search_calls: 5 };

function globalCap(env: Env, kind: BudgetKind): number {
  const names: Record<BudgetKind, string> = {
    model_usd: "MODEL_DAILY_USD_CAP", search_calls: "SEARCH_DAILY_CAP",
    assistant_turns: "ASSISTANT_DAILY_TURNS_CAP", assistant_usd: "ASSISTANT_DAILY_USD_CAP",
  };
  const raw = (env as unknown as Record<string, unknown>)[names[kind]];
  const n = typeof raw === "string" ? Number(raw) : NaN;
  return Number.isFinite(n) && n > 0 ? n : GLOBAL_CAPS[kind];
}

/** Reserves `micro` in one (scope, kind) row of today when it stays within `capMicro`. */
export async function spend(env: Env, scope: string, kind: BudgetKind, micro: number, capMicro: number, day = dayKey()): Promise<boolean> {
  for (let i = 0; i < 2; i++) {
    const upd = await env.DB.prepare(
      "UPDATE budgets SET spent_micro = spent_micro + ? WHERE day = ? AND scope = ? AND kind = ? AND spent_micro + ? <= ?",
    ).bind(micro, day, scope, kind, micro, capMicro).run();
    if ((upd.meta?.changes ?? 0) > 0) return true;
    const exists = await env.DB.prepare("SELECT 1 AS x FROM budgets WHERE day = ? AND scope = ? AND kind = ?").bind(day, scope, kind).first();
    // A row that appeared between the update and this check may belong to a concurrent first spend: retry once.
    if (exists) {
      if (i === 0) continue;
      return false;
    }
    const ins = await env.DB.prepare(
      "INSERT OR IGNORE INTO budgets (day, scope, kind, spent_micro) SELECT ?, ?, ?, ? WHERE ? <= ?",
    ).bind(day, scope, kind, micro, micro, capMicro).run();
    if ((ins.meta?.changes ?? 0) > 0) return true;
    if (micro > capMicro) return false;
  }
  return false;
}

/** Atomically reserves `amount` against today's caps; false when it would exceed one. */
export async function checkAndSpend(
  env: Env,
  kind: BudgetKind,
  amount: number,
  opts?: { userId?: string; day?: string },
): Promise<boolean> {
  if (!(amount >= 0)) return false;
  const micro = Math.round(amount * MICRO);
  const day = opts?.day ?? dayKey();
  const userCap = USER_CAPS[kind];
  const userScope = opts?.userId && userCap !== undefined ? `user:${splitCaseKey(opts.userId).accountId}` : null;
  if (userScope && !(await spend(env, userScope, kind, micro, Math.round(userCap! * MICRO), day))) return false;
  if (await spend(env, "global", kind, micro, Math.round(globalCap(env, kind) * MICRO), day)) return true;
  if (userScope) {
    await env.DB.prepare("UPDATE budgets SET spent_micro = spent_micro - ? WHERE day = ? AND scope = ? AND kind = ?")
      .bind(micro, day, userScope, kind).run();
  }
  return false;
}

/** Gives a reservation in one (scope, kind) row back (never below 0). */
export async function refundScoped(env: Env, scope: string, kind: BudgetKind, micro: number, day = dayKey()): Promise<void> {
  await env.DB.prepare("UPDATE budgets SET spent_micro = MAX(0, spent_micro - ?) WHERE day = ? AND scope = ? AND kind = ?")
    .bind(micro, day, scope, kind).run();
}

/** What one (scope, kind) row of today holds, in micro units. */
export async function spentToday(env: Env, scope: string, kind: BudgetKind, day = dayKey()): Promise<number> {
  const row = await env.DB.prepare("SELECT spent_micro FROM budgets WHERE day = ? AND scope = ? AND kind = ?")
    .bind(day, scope, kind).first<{ spent_micro: number }>();
  return row?.spent_micro ?? 0;
}

/**
 * Adjusts today's global row by (actual - reserved), which may be negative. Used after a reserved call
 * finishes: the reservation becomes the real cost, or is released entirely when actual is 0. Never goes below 0.
 */
export async function settleSpend(env: Env, kind: BudgetKind, reservedUsd: number, actualUsd: number, day = dayKey()): Promise<void> {
  const delta = Math.round(actualUsd * MICRO) - Math.round(reservedUsd * MICRO);
  if (!Number.isFinite(delta) || delta === 0) return;
  await env.DB.prepare("UPDATE budgets SET spent_micro = MAX(0, spent_micro + ?) WHERE day = ? AND scope = 'global' AND kind = ?")
    .bind(delta, day, kind).run();
}

export async function getBudgets(env: Env) {
  const { results } = await env.DB.prepare("SELECT kind, spent_micro FROM budgets WHERE day = ? AND scope = 'global'")
    .bind(dayKey()).all<{ kind: BudgetKind; spent_micro: number }>();
  const spent = (k: BudgetKind) => (results.find((r) => r.kind === k)?.spent_micro ?? 0) / MICRO;
  const model = { spent: spent("model_usd"), cap: globalCap(env, "model_usd") };
  const search = { spent: spent("search_calls"), cap: globalCap(env, "search_calls") };
  // tf_usd / tavily_credits are the keys older clients read; they mirror the model and search rows.
  return { day: dayKey(), model_usd: model, search_calls: search, tf_usd: model, tavily_credits: search };
}
