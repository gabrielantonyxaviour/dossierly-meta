/*
 * The model and tool loop: at most 6 rounds, 4 tool calls a round, 8 a turn. Every call is validated and
 * answered (a refused call still gets a result the model can read). When a cap is hit the loop stops and the
 * caller writes the deterministic summary instead of letting the model run on.
 */
import type { ToolMessage, ToolReply, ToolSpec } from "../model/anthropic-tools";
import { TURN } from "./limits";
import type { StageKey } from "./registry/labels";
import { assistTool, TOOL_DEFS, type ToolCtx } from "./tools";
import { toolError } from "./tools/types";

export interface LoopResult {
  /** The model's reply, or null when a cap stopped the turn first. */
  text: string | null;
  toolsUsed: Set<string>;
  rounds: number;
  toolCalls: number;
}

const STAGE_OF: Record<string, StageKey> = {
  get_case_item: "stage.reading_case", get_letter: "stage.reading_letter",
  quote_article: "stage.quoting", residence_status: "stage.reading_case",
};

export async function runLoop(args: {
  call: (messages: ToolMessage[], tools: ToolSpec[]) => Promise<ToolReply>;
  messages: ToolMessage[];
  tools: ToolCtx;
  signal?: AbortSignal;
  stage: (key: StageKey) => void;
}): Promise<LoopResult> {
  const { call, messages, tools, stage } = args;
  const used = new Set<string>();
  let toolCalls = 0;
  for (let round = 1; round <= TURN.maxRounds; round++) {
    args.signal?.throwIfAborted();
    const reply = await call(messages, TOOL_DEFS);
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
        if (key) stage(key);
        content = assistTool(tc.function.name, tc.function.arguments, tools).content;
      }
      messages.push({ role: "tool", tool_call_id: tc.id, content });
    });
    if (capped) return { text: null, toolsUsed: used, rounds: round, toolCalls };
  }
  return { text: null, toolsUsed: used, rounds: TURN.maxRounds, toolCalls };
}
