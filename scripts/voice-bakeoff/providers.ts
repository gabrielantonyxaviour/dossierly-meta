import { openaiStt } from "../../src/lib/voice/providers/openai-stt";
import { openaiTts } from "../../src/lib/voice/providers/openai-tts";
import { geminiStt, geminiTts } from "../../src/lib/voice/providers/gemini";
import { sarvamStt, sarvamTts } from "../../src/lib/voice/providers/sarvam";
import { elevenStt, elevenTts } from "../../src/lib/voice/providers/elevenlabs";
import type { SpeechProviderName } from "../../src/lib/voice/providers/types";
import { openSocket } from "./socket";

export function adapters(
  name: SpeechProviderName, usage: (usd: number) => void, report: (code: string) => void,
) {
  const env = {
    VOICE_STT_CHAIN: name, VOICE_TTS_CHAIN: name, ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY, OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    SARVAM_API_KEY: process.env.SARVAM_API_KEY,
  };
  let readerAttempts = 0;
  switch (name) {
    case "openai":
      return {
        stt: openaiStt(env), tts: openaiTts(env, {
          maxOutputTokens: 512,
          onBeforeAttempt() {
            if (++readerAttempts > 1) throw new Error("One reader attempt per benchmark line");
          },
          onAttempt: a => usage(a.costUsd),
          openSocket: (url, headers, signal) => openSocket(url, headers, signal, report),
        }),
      };
    case "gemini": return { stt: geminiStt(env), tts: geminiTts(env, fetch, 512) };
    case "elevenlabs": return { stt: elevenStt(env), tts: elevenTts(env) };
    case "sarvam": return { stt: sarvamStt(env), tts: sarvamTts(env) };
  }
}
