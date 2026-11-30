import "./assistant-nolive";
import { expect } from "vitest";
import { chatClient } from "@/lib/assistant/chat-client";
import { finalEventSchema, type TurnInput } from "@/lib/assistant/schema";
import { baseInput, callTools, deps, say, scripted, seedGuideLetters } from "./assistant-fixtures";
import { go, setup } from "./assistant-turn-helpers";

export async function guideWorld() {
  const { env, account } = await setup();
  await seedGuideLetters(env, account);
  const chat = chatClient(account, env);
  async function ask(over: Partial<TurnInput>, calls: [string, unknown][] = [], line = "Here it is.") {
    const provider = scripted([...(calls.length ? [() => callTools(calls)] : []), () => say(line)]);
    const input = baseInput({ text: "Where is the delivery date?", page_context: { page: "case" }, ...over });
    const { final, stages } = await go(deps(env, account, account, { guide: true, fetch: provider.fetch }), input);
    expect(finalEventSchema.safeParse(final).success).toBe(true);
    const { messages } = await chat.messages(final.thread_id);
    const saved = messages.at(-1)!;
    expect(saved.id).toBe(final.message_ids[1]);
    expect(saved.text).toBe(final.text);
    for (const k of ["blocks", "ui_actions", "suggestions"] as const) expect(saved[k] ?? []).toEqual(final[k] ?? []);
    return { final, stages, provider, trace: JSON.stringify(provider.calls.at(-1)?.messages ?? []) };
  }
  return { ask, env, account, chat };
}
