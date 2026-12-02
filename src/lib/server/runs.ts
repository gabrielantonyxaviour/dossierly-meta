import type { Provider } from "../config";
import type { Env } from "./env";
import { splitCaseKey } from "../people/identity";
import { randomId } from "./util";

export type RanOn = "cloud" | "sandbox" | "replay";
export type Run = {
  model: string;
  provider?: Provider;
  ms: number;
  tokensIn: number;
  tokensOut: number;
  cachedTokens: number;
  costUsd: number;
  ranOn: RanOn;
};

export function runStatement(env: Env, userId: string | null, run: Run, feature?: string, ts = Date.now()) {
  const owner = userId === null ? null : splitCaseKey(userId);
  return env.DB.prepare(
    `INSERT INTO runs
      (id, user_id, person_id, ts, feature, model, ms, tokens_in, tokens_out, cached_tokens,
       cost_micro, ran_on, provider)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(
    randomId("r"), owner?.accountId ?? null, owner?.personId ?? null, ts, feature ?? null,
    run.model, Math.round(run.ms), run.tokensIn, run.tokensOut,
    run.cachedTokens, Math.round(run.costUsd * 1_000_000), run.ranOn, run.provider ?? null,
  );
}

export async function recordRun(env: Env, userId: string | null, run: Run, feature?: string): Promise<void> {
  await runStatement(env, userId, run, feature).run();
}

export async function listRuns(env: Env, userId: string, limit = 50) {
  const owner = splitCaseKey(userId);
  const { results } = await env.DB.prepare(
    `SELECT ts, feature, model, provider, ms, tokens_in, tokens_out, cached_tokens, cost_micro, ran_on
      FROM runs WHERE user_id = ? AND person_id = ? ORDER BY ts DESC LIMIT ?`,
  ).bind(owner.accountId, owner.personId, Math.min(Math.max(limit, 1), 200)).all<{
    provider: Provider | null;
    ts: number; feature: string | null; model: string; ms: number; tokens_in: number; tokens_out: number;
    cached_tokens: number; cost_micro: number; ran_on: RanOn;
  }>();
  return results.map((r) => ({
    ...(r.provider ? { provider: r.provider } : {}),
    personId: owner.personId, ts: r.ts, feature: r.feature, model: r.model, ms: r.ms, tokensIn: r.tokens_in, tokensOut: r.tokens_out,
    cachedTokens: r.cached_tokens, costUsd: r.cost_micro / 1_000_000, ranOn: r.ran_on,
  }));
}
