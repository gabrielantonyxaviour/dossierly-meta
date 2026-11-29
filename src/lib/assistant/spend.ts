import { anthropicToolChat, type ToolMessage, type ToolSpec } from "../model/anthropic-tools";
import { makeRun, type Run } from "../model/cost";
import { assertModelsEnabled, estimateChatUsd, OVER_BUDGET_MESSAGE } from "../model/meter";
import type { FetchLike } from "../model/net";
import { resolveRole } from "../model/roles";
import { ModelError } from "../model/types";
import { checkAndSpend, settleSpend } from "../server/budget";
import type { Env } from "../server/env";
import { recordRun } from "../server/runs";
import { dayKey } from "../server/util";
import { reserveAssistantUsd, settleAssistantCall } from "./allowance";
import { TURN } from "./limits";

/** Charge each round at actual cost. Keep its dated receipt until the turn commits or Stop releases it. */
export function turnMeter(env: Env, userId: string, signal?: AbortSignal, provider?: FetchLike) {
  const cfg = resolveRole("agent", env, "user", "assistant_turn");
  const receipts: { day: string; run: Run }[] = [];
  async function call(messages: ToolMessage[], tools: ToolSpec[]) {
    signal?.throwIfAborted();
    assertModelsEnabled(env);
    const day = dayKey();
    const reserved = estimateChatUsd(cfg.model, { messages, tools }, TURN.maxOutputTokens);
    if (!(await checkAndSpend(env, "model_usd", reserved, { day }))) {
      throw new ModelError(OVER_BUDGET_MESSAGE, "over_budget", 429);
    }
    try {
      if (!(await reserveAssistantUsd(env, reserved, day)))
        throw new ModelError(OVER_BUDGET_MESSAGE, "over_budget", 429);
    } catch (error) {
      await settleSpend(env, "model_usd", reserved, 0, day);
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
      await settleAssistantCall(env, day, reserved, run?.costUsd ?? 0);
      if (run) receipts.push({ day, run });
    }
  }

  async function close(cancelled: boolean) {
    for (const { day, run } of receipts) {
      if (cancelled) await settleAssistantCall(env, day, run.costUsd, 0);
      else await recordRun(env, userId, run, "assistant").catch(() => undefined);
    }
  }
  return { call, close };
}
