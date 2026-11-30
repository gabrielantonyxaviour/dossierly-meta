/*
 * The model and tool loop: at most 6 rounds, 4 tool calls a round, 8 a turn. Every call is validated and
 * answered (a refused call still gets a result the model can read). When a cap is hit the loop stops and the
 * caller writes the deterministic summary instead of letting the model run on.
 */
import type { ToolMessage, ToolReply, ToolSpec } from "../model/anthropic-tools";
import { TURN } from "./limits";
import type { StageKey } from "./registry/labels";
import { assistTool, READ_TOOL_DEFS, TOOL_DEFS, type ToolCtx } from "./tools";
import type { Env } from "../server/env";
import { logRefusal } from "./guide/refusal";
import { advanceScope } from "./guide/scope";
import type { UiAction } from "./schema";
import { toolError, type ReadToolCtx } from "./tools/types";

export interface LoopResult {
  /** The model's reply, or null when a cap stopped the turn first. */
  text: string | null;
  toolsUsed: Set<string>;
  rounds: number;
  toolCalls: number;
}

const STAGE_OF: Record<string, StageKey> = {
  count_deadline: "stage.counting", app_guide: "stage.finding_place", point_at: "stage.finding_place",
  navigate: "stage.finding_place", start_walkthrough: "stage.finding_place",
  get_case_item: "stage.reading_case", get_letter: "stage.reading_letter",
  quote_article: "stage.quoting", residence_status: "stage.reading_case",
};

export async function runLoop(args: {
  call: (messages: ToolMessage[], tools: ToolSpec[]) => Promise<ToolReply>;
  messages: ToolMessage[];
  tools: ToolCtx | ReadToolCtx;
  env: Env;
  signal?: AbortSignal;
  stage: (key: StageKey) => void;
}): Promise<LoopResult> {
  const { call, messages, tools, stage } = args;
  const guideTools = "guide" in tools ? tools : undefined;
  const defs = guideTools ? TOOL_DEFS : READ_TOOL_DEFS;
  const used = new Set<string>();
  let toolCalls = 0;
  for (let round = 1; round <= TURN.maxRounds; round++) {
    args.signal?.throwIfAborted();
    const reply = await call(messages, defs);
    args.signal?.throwIfAborted();
    if (!reply.toolCalls.length) return { text: reply.content, toolsUsed: used, rounds: round, toolCalls };
    messages.push({ role: "assistant", content: reply.content, tool_calls: reply.toolCalls, raw: reply.raw });
    let capped = false;
    reply.toolCalls.forEach((tc, i) => {
      let content: string;
      if (i >= TURN.maxCallsPerRound) {
        content = toolError(`At most ${TURN.maxCallsPerRound} tool calls a round. Ask for fewer.`);
      } else if (toolCalls >= TURN.maxCallsPerTurn) {
        content = toolError("No more tool calls this turn.");
        capped = true;
      } else {
        toolCalls++;
        used.add(tc.function.name);
        const key = STAGE_OF[tc.function.name];
        if (key && defs.some(tool => tool.function.name === tc.function.name)) stage(key);
        const name = tc.function.name;
        const outcome = assistTool(name, tc.function.arguments, tools);
        content = outcome.content;
        if (guideTools && outcome.refusal) {
          let raw: unknown;
          try { raw = JSON.parse(tc.function.arguments); } catch { /* no usable keys */ }
          logRefusal(args.env, TOOL_DEFS.some(d => d.function.name === name) ? name : "unknown", raw, outcome.refusal);
          guideTools.guide.refusals.push(outcome.refusal);
          if (outcome.refusal === "not_in_case") {
            guideTools.guide.entityRefused = true;
            guideTools.guide.actions = [];
          }
        } else if (guideTools && outcome.actions) {
          const actions = new Map(guideTools.guide.actions.map(a => [a.type, a]));
          for (const action of outcome.actions) {
            if (action.type === "navigate") actions.delete("point");
            actions.set(action.type, action);
          }
          const order: UiAction["type"][] = ["navigate", "point", "walkthrough"];
          guideTools.guide.actions = order.flatMap(type => actions.get(type) ?? []);
          advanceScope(guideTools.scope, outcome.actions);
        }
        if (guideTools && outcome.selected) guideTools.scope.selected = outcome.selected;
      }
      messages.push({ role: "tool", tool_call_id: tc.id, content });
    });
    if (capped) return { text: null, toolsUsed: used, rounds: round, toolCalls };
  }
  return { text: null, toolsUsed: used, rounds: TURN.maxRounds, toolCalls };
}
