import "./assistant-nolive";
import { vi } from "vitest";
import { chatClient } from "@/lib/assistant/chat-client";
import { caseStub } from "@/lib/case/client";
import type { ServerEvent } from "@/lib/voice/protocol";
import { VoiceSession } from "@/lib/voice/server/session";
import { Microphone } from "@/lib/voice/server/microphone";
import { Speaker } from "@/lib/voice/server/speaker";
import * as llm from "@/lib/voice/server/llm";
import { world } from "./assistant-routes";

export async function voiceFixture() {
  const w = await world();
  const chat = chatClient(w.a, w.env);
  const events: ServerEvent[] = [];
  vi.spyOn(Microphone.prototype, "connect").mockResolvedValue(undefined);
  vi.spyOn(Speaker.prototype, "say").mockImplementation(() => {});
  const replies = vi.spyOn(llm, "streamLines").mockImplementation(async (_env, _args, hooks) => {
    hooks.onSentence?.("SAY", "Hello.");
    return { fields: { SAY: "Hello." }, model: "fixture", firstTokenMs: 0 };
  });
  const create = (threadId?: string, lang = "en", guide = true) => new VoiceSession({
    APP_ENV: "production", CASE_DO: { idFromName: name => name, get: id => caseStub(String(id), w.env) },
  }, {
    u: w.a, s: crypto.randomUUID(), l: lang, m: "agent", e: Date.now() + 120000,
    mila: { guide, sample: false, threadId },
  }, {
    kind: "browser", format: "pcm_16000", event: e => { events.push(e); },
    audio: () => {}, clear: () => {}, close: () => {},
  }, () => {});
  return { chat, create, events, replies, w };
}

