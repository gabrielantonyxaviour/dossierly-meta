import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { streamLines } from "@/lib/voice/server/llm";
import { openaiTts } from "@/lib/voice/providers/openai-tts";
import { FakeReaderSocket } from "./reader-socket";

const beforeAmount = vi.fn<() => void>();
const opening = "The office has reviewed your file,";
const ending = " and asks for 150 zł.";
vi.mock("@/lib/model/meta", () => ({
  async *metaChatStream() {
    yield { type: "delta", text: "SAY: " + opening + " and" };
    beforeAmount();
    yield { type: "delta", text: ending.slice(4) };
  },
}));
afterEach(() => { vi.restoreAllMocks(); });

it.each(["openai", "elevenlabs"])("releases the first clause according to the %s guard", async provider => {
  const said: string[] = [];
  beforeAmount.mockImplementationOnce(() => {
    expect(said).toEqual(provider === "openai" ? [] : [opening]);
  });
  const env = { VOICE_TTS_PROVIDER: provider, OPENAI_API_KEY: "fixture", ANTHROPIC_API_KEY: "fixture" };
  await streamLines(env, { role: "interpret", messages: [], system: "", speak: ["SAY"] }, {
    onSentence: (_key, line) => said.push(line),
  });
  if (provider === "elevenlabs") {
    expect(said).toEqual([opening, ending.trim()]);
    return;
  }
  expect(said).toEqual([opening + ending]);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const ws = new FakeReaderSocket();
  ws.onResponse = () => { ws.audio(); ws.finish(opening + " and asks for 15 zł."); };
  const reader = openaiTts(env, { openSocket: async () => ws as unknown as WebSocket });
  const audio = reader.stream({ text: said[0], lang: "en", format: "pcm_16000", role: "agent" });
  await expect(audio.next()).rejects.toMatchObject({ code: "tts_drift" });
});
