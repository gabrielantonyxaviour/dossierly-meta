/*
 * One metered model call for a turn. Every provider attempt reserves an upper-bound estimate against the global
 * daily model cap and Mila's own sub-cap, settles both to the real cost, obeys MODELS_DISABLED, and writes one
 * `runs` row (feature "assistant"). The content origin is always "user", so the role gate keeps every call on
 * Claude and no Meta URL can ever be reached by a turn.
 */
import { anthropicToolChat, type ToolReply, type ToolMessage, type ToolSpec } from "../model/anthropic-tools";
import { costUsd, makeRun } from "../model/cost";
import { assertModelsEnabled, estimateChatUsd, OVER_BUDGET_MESSAGE, reserveModelSpend, settleModelSpend } from "../model/meter";
import type { FetchLike } from "../model/net";
import { resolveRole, type RoleConfig } from "../model/roles";
import { ModelError } from "../model/types";
import type { Env } from "../server/env";
import { recordRun } from "../server/runs";
import { reserveAssistantUsd, settleAssistantUsd } from "./allowance";
import { TURN } from "./limits";

/** Claude Haiku 5.5 by default (USER_TASK_MODEL), user origin, so a Meta route is refused before any request. */
export const assistantRole = (env: Env): RoleConfig => resolveRole("agent", env, "user", "assistant_turn");

export interface CallOpts { env: Env; cfg: RoleConfig; userId: string | null; fetch?: FetchLike }

export async function meteredToolChat(
  o: CallOpts, req: { messages: ToolMessage[]; tools?: ToolSpec[] },
): Promise<ToolReply> {
  const { env, cfg } = o;
  assertModelsEnabled(env);
  const reserved = estimateChatUsd(cfg.model, { messages: req.messages, tools: req.tools }, TURN.maxOutputTokens);
  await reserveModelSpend(env, reserved);
  if (!(await reserveAssistantUsd(env, reserved))) {
    await settleModelSpend(env, reserved, 0);
    throw new ModelError(OVER_BUDGET_MESSAGE, "over_budget", 429);
  }
  const started = Date.now();
  const settle = async (actual: number) => {
    await settleModelSpend(env, reserved, actual);
    await settleAssistantUsd(env, reserved, actual);
  };
  try {
    const reply = await anthropicToolChat(cfg, { ...req, maxTokens: TURN.maxOutputTokens, effort: "minimal" },
      { env, fetch: o.fetch, timeoutMs: TURN.callTimeoutMs, origin: "user" });
    await settle(costUsd(cfg.model, reply.usage));
    await recordRun(env, o.userId, makeRun(cfg.model, Date.now() - started, reply.usage, "cloud"), "assistant").catch(() => undefined);
    return reply;
  } catch (err) {
    const billed = err instanceof ModelError ? err.usage : undefined;
    await settle(billed ? costUsd(cfg.model, billed) : 0);
    if (billed) await recordRun(env, o.userId, makeRun(cfg.model, Date.now() - started, billed, "cloud"), "assistant").catch(() => undefined);
    throw err;
  }
}
