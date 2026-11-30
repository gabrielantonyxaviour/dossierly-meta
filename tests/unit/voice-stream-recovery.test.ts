import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { resetVoiceBreakers } from "@/lib/voice/providers/cooldown";
import { InterruptedSpeech } from "@/lib/voice/providers/interrupted";
import { ttsChainSession } from "@/lib/voice/providers/tts-chain";
import type { SpeechInput, TtsProvider } from "@/lib/voice/providers/types";
import { Speaker } from "@/lib/voice/server/speaker";
import { collectAudio } from "@/lib/voice/server/tts";

const sentence: SpeechInput = { text: "Your appointment is tomorrow.", role: "agent", format: "ulaw_8000", lang: "en" };
const first = { name: "openai", model: "reader", configured: true } as const;
const second = { name: "elevenlabs", model: "reader", configured: true } as const;
afterEach(() => { resetVoiceBreakers(); vi.useRealTimers(); });

it("reports a guarded raw byte as committed before it can reach the speaker", async () => {
  const backup = vi.fn(async function* () { yield Uint8Array.of(2); });
  const stream = ttsChainSession({}, [
    { ...first, async *stream(input) {
      input.onFirstAudio?.();
      yield await Promise.reject(new TypeError());
    } },
    { ...second, stream: backup },
  ]).stream(sentence);
  await expect(stream.next()).rejects.toMatchObject({ provider: "openai", failure: "network" });
  expect(backup).not.toHaveBeenCalled();
});

it.each([false, true])("retries only unspoken phone sentences (already playing %s)", async sent => {
  const audio = vi.fn();
  const errors = vi.fn();
  const calls: SpeechInput[] = [];
  const provider: TtsProvider = { ...first, async *stream(input) {
    calls.push(input);
    if (input.exclude) { yield Uint8Array.of(2); return; }
    if (sent) yield Uint8Array.of(1);
    throw new InterruptedSpeech("openai", "network");
  } };
  const speaker = new Speaker(provider, {
    kind: "twilio", format: "ulaw_8000", event: vi.fn(), audio, clear: vi.fn(), close: vi.fn(),
  }, { onError: errors });
  speaker.say("turn", sentence.text, { side: "user", lang: "en" });
  speaker.end("turn");
  await vi.waitFor(() => expect(speaker.busy).toBe(false));
  expect(errors).toHaveBeenCalledTimes(1);
  expect(calls.map(call => call.exclude)).toEqual(sent ? [undefined] : [undefined, "openai"]);
  expect(audio.mock.calls).toEqual([[Uint8Array.of(sent ? 1 : 2)]]);
  speaker.close();
});

it("enforces the batch TTS deadline even after raw bytes arrive", async () => {
  vi.useFakeTimers();
  const stream = ttsChainSession({}, [{ ...first, async *stream(input) {
    input.onFirstAudio?.();
    await new Promise(resolve => setTimeout(resolve, 16_000));
    yield Uint8Array.of(1);
  } }], "tts", "READ").stream(sentence);
  const rejected = expect(collectAudio(stream)).rejects.toMatchObject({ failure: "timeout" });
  await vi.advanceTimersByTimeAsync(15_000);
  await rejected;
});
