// List prices from CAPABILITIES.md, 2026-11-30.
import { GEMINI_STT_USD_PER_MINUTE, GEMINI_STT_LIVE_USD_PER_MINUTE, geminiTtsPrices } from "../../config";
import { openAiSpeechCost } from "../server/meter";
import type { SpeechProviderName } from "./chain";
import { sarvamSttCost, sarvamTtsCost } from "./sarvam-cost";
import type { SpeechInput } from "./types";

export function clipCost(name: SpeechProviderName, seconds: number, live = false, env?: object): number {
  if (name === "openai") return openAiSpeechCost(live ? "live_stt" : "stt", seconds);
  if (name === "gemini") return seconds * (live ? GEMINI_STT_LIVE_USD_PER_MINUTE : GEMINI_STT_USD_PER_MINUTE) / 60;
  if (name === "sarvam") return sarvamSttCost(seconds, env);
  return live ? seconds * 0.22 / 3600 : seconds * 0.20 / 3600;
}

export function ttsCost(name: SpeechProviderName, input: SpeechInput, bytes: number, env?: object, model?: string) {
  if (name === "sarvam") return sarvamTtsCost(Array.from(input.text).length, env);
  if (name === "gemini") {
    const rate = geminiTtsPrices();
    const seconds = bytes / (input.format === "ulaw_8000" ? 8000 : 32000);
    return (Math.ceil(input.text.length / 3) * rate.input + Math.ceil(seconds * 25) * rate.output) / 1e6;
  }
  if (name === "elevenlabs") return Array.from(input.text).length * (model === "eleven_v4" ? 0.08 : 0.04) / 1000;
  // OpenAI supplies measured usage from its reader.
  return 0;
}
