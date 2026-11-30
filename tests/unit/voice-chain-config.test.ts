import "./assistant-nolive";
import { expect, it } from "vitest";
import { parseChain, SPEECH_PROVIDERS } from "@/lib/voice/providers/chain";

it("uses the default, preserves order, and reports only a boolean warning", () => {
  expect(parseChain({}, "stt")).toEqual({ names: [...SPEECH_PROVIDERS], warning: false });
  expect(parseChain({ VOICE_STT_CHAIN: " SARVAM,invalid,gemini,sarvam " }, "stt"))
    .toEqual({ names: [...SPEECH_PROVIDERS], warning: true });
  for (const value of ["", "bogus"]) {
    expect(parseChain({ VOICE_TTS_CHAIN: value, VOICE_TTS_PROVIDER: "elevenlabs" }, "tts"))
      .toEqual({ names: [...SPEECH_PROVIDERS], warning: true });
  }
  expect(parseChain({ VOICE_TTS_PROVIDER: "gemini" }, "tts")).toEqual({ names: ["gemini"], warning: false });
});
