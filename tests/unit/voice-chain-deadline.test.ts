import "./assistant-nolive";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { transcribeChain } from "@/lib/voice/providers/clip-chain";
import { chainLive } from "@/lib/voice/providers/live-chain";
import { ttsChainSession } from "@/lib/voice/providers/tts-chain";
import type { AsrHandlers, SpeechInput, SttProvider } from "@/lib/voice/providers/types";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const timeout = { failure: "timeout", status: 503 };
const hangs = () => new Promise<never>(() => {});
const handlers: AsrHandlers = {
  onSpeechStart() {}, onPartial() {}, onSpeechEnd() {}, onFinal() {}, onError() {}, onClose() {},
};

it("aborts the second clip at 90 seconds across two 60-second attempt budgets", async () => {
  const calls: AbortSignal[] = [];
  const transcribe: SttProvider["transcribe"] = async clip => { calls.push(clip.signal!); return hangs(); };
  const providers = (["openai", "gemini", "elevenlabs"] as const).map(name =>
    ({ name, configured: true, model: name, batchModel: name, live: vi.fn(), transcribe }));
  const result = transcribeChain({}, providers, { format: "wav", bytes: Uint8Array.of(1), durationSec: 180 });
  const check = expect(result).rejects.toMatchObject(timeout);
  await vi.advanceTimersByTimeAsync(89_999);
  expect(calls.map(signal => signal.aborted)).toEqual([true, false]);
  await vi.advanceTimersByTimeAsync(1);
  await check;
  expect(calls.map(signal => signal.aborted)).toEqual([true, true]);
});

it("bounds a stalled TTS reader after the first byte cancels its startup deadline", async () => {
  let signal: AbortSignal | undefined;
  const session = ttsChainSession({}, [{ name: "openai", model: "reader", configured: true,
    async *stream(input: SpeechInput) { signal = input.signal; yield Uint8Array.of(1); yield await hangs(); },
  }]);
  const audio = session.stream({ text: "Hello", lang: "en", role: "agent", format: "pcm_16000" });
  expect((await audio.next()).value).toEqual(Uint8Array.of(1));
  const check = expect(audio.next()).rejects.toMatchObject(timeout);
  await vi.advanceTimersByTimeAsync(89_999);
  expect(signal?.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await check;
  expect(signal?.aborted).toBe(true);
  session.close();
});

it("includes provider discovery in the live startup deadline", async () => {
  const live = chainLive({}, hangs, { languageBias: ["en"], keywords: [] }, handlers);
  const check = expect(live.connect()).rejects.toMatchObject(timeout);
  await vi.advanceTimersByTimeAsync(90_000);
  await check;
  live.close();
});

it("keeps an established listening session open beyond the startup deadline", async () => {
  const close = vi.fn();
  const provider = { name: "gemini" as const, configured: true, model: "live", batchModel: "clip", transcribe: vi.fn(),
    live: () => ({ connect: async () => {}, close, send: vi.fn(), isOpen: true, state: "ready", sentMs: 0,
      stats: { sent: 0, received: 0, dropped: 0, last: "" } }),
  };
  const live = chainLive({}, [provider], { languageBias: ["en"], keywords: [] }, handlers);
  await live.connect();
  await vi.advanceTimersByTimeAsync(180_000);
  expect(live.isOpen).toBe(true);
  expect(close).not.toHaveBeenCalled();
  live.close();
});
