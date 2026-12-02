import { getSettings } from "../admin/settings";
import { anthropicToolChat, type ToolMessage, type ToolSpec } from "../model/anthropic-tools";
import { makeRun, type Run } from "../model/cost";
import { assertModelsEnabled, estimateChatUsd, OVER_BUDGET_MESSAGE } from "../model/meter";
import type { FetchLike } from "../model/net";
import { resolveRole } from "../model/roles";
import { ModelError } from "../model/types";
import { splitCaseKey } from "../people/identity";
import { checkAndSpend, settleSpend } from "../server/budget";
import type { Env } from "../server/env";
import { runStatement } from "../server/runs";
import { loadUserState } from "../server/session";
import { dayKey } from "../server/util";
import { reserveAssistantUsd, settleAssistantCall } from "./allowance";
import { planOf, TURN, type AssistantPlan } from "./limits";
import { releaseMonthly, reserveMonthly, settleMonthly } from "./monthly-cap";

async function reserveGlobal(env: Env, reserved: number, day: string) {
  if (!(await checkAndSpend(env, "model_usd", reserved, { day })))
    throw new ModelError(OVER_BUDGET_MESSAGE, "over_budget", 429);
  try {
    if (!(await reserveAssistantUsd(env, reserved, day)))
      throw new ModelError(OVER_BUDGET_MESSAGE, "over_budget", 429);
  } catch (error) {
    await settleSpend(env, "model_usd", reserved, 0, day);
    throw error;
  }
}

/** Charge each round at actual cost. Keep its dated receipt until the turn commits or Stop releases it. */
export function turnMeter(
  env: Env, userId: string, signal?: AbortSignal, provider?: FetchLike,
  billing?: { accountId: string; plan: AssistantPlan },
) {
  const cfg = resolveRole("agent", env, "user", "assistant_turn");
  const receipts: { day: string; run: Run; hold: string; ts: number }[] = [];
  const accountId = billing?.accountId ?? splitCaseKey(userId).accountId;
  // The shared sample case charges the visiting account. Household cases keep their own person attribution.
  const runOwner = splitCaseKey(userId).accountId === accountId ? userId : accountId;
  let cap: Promise<number> | undefined;
  async function readCap() {
    const settings = await getSettings(env);
    if (billing) return settings.aiCapsUsdPerMonth[billing.plan];
    const state = await loadUserState(env, accountId);
    return settings.aiCapsUsdPerMonth[planOf(state?.plan.kind, state?.plan.trial)];
  }
  async function call(messages: ToolMessage[], tools: ToolSpec[]) {
    signal?.throwIfAborted();
    assertModelsEnabled(env);
    const limit = await (cap ??= readCap());
    const ts = Date.now();
    const day = dayKey(new Date(ts));
    const reserved = estimateChatUsd(cfg.model, { messages, tools }, TURN.maxOutputTokens);
    const hold = await reserveMonthly(env, accountId, limit, reserved, ts);
    try {
      await reserveGlobal(env, reserved, day);
    } catch (error) {
      await releaseMonthly(env, hold).run();
      throw error;
    }
    let run: Run | undefined;
    const started = Date.now();
    try {
      signal?.throwIfAborted();
      const reply = await anthropicToolChat(
        cfg,
        { messages, tools, maxTokens: TURN.maxOutputTokens, effort: "minimal" },
        { env, fetch: provider, signal, timeoutMs: TURN.callTimeoutMs, origin: "user" },
      );
      run = makeRun(cfg.model, Date.now() - started, reply.usage, "cloud");
      return reply;
    } catch (error) {
      if (error instanceof ModelError && error.usage)
        run = makeRun(cfg.model, Date.now() - started, error.usage, "cloud");
      throw error;
    } finally {
      if (run) {
        receipts.push({ day, run: { ...run, provider: cfg.provider }, hold, ts });
        await settleMonthly(env, hold, run.costUsd);
      } else await releaseMonthly(env, hold).run();
      await settleAssistantCall(env, day, reserved, run?.costUsd ?? 0);
    }
  }

  async function close(cancelled: boolean) {
    if (!cancelled) {
      const writes = receipts.flatMap(({ run, hold, ts }) => [
        runStatement(env, runOwner, run, "assistant", ts), releaseMonthly(env, hold),
      ]);
      // As with other run telemetry, a database outage after saving the chat must not invite a duplicate turn.
      // A failed batch retains the reservations until their expiry.
      if (writes.length) await env.DB.batch(writes).catch(() => undefined);
    } else {
      for (const { day, run, hold } of receipts) {
        await settleAssistantCall(env, day, run.costUsd, 0);
        await releaseMonthly(env, hold).run();
      }
    }
    receipts.length = 0;
  }
  return { call, close };
}
