import { GEMINI_STT_USD_PER_MINUTE, GEMINI_STT_LIVE_USD_PER_MINUTE, geminiTtsPrices } from "../../config";
import { asrCostUsd } from "../../model/cost";
import { openAiSpeechCost } from "../server/meter";
import type { SpeechProviderName } from "./chain";
import { sarvamSttCost, sarvamTtsCost } from "./sarvam-cost";
import type { SpeechInput } from "./types";

export function clipCost(name: SpeechProviderName, seconds: number, live = false): number {
  if (name === "openai") return openAiSpeechCost(live ? "live_stt" : "stt", seconds);
  if (name === "gemini") return seconds * (live ? GEMINI_STT_LIVE_USD_PER_MINUTE : GEMINI_STT_USD_PER_MINUTE) / 60;
  if (name === "sarvam") return sarvamSttCost(seconds);
  return asrCostUsd(seconds);
}

export function ttsCost(name: SpeechProviderName, input: SpeechInput, bytes: number) {
  if (name === "sarvam") return sarvamTtsCost(Array.from(input.text).length);
  if (name === "gemini") {
    const rate = geminiTtsPrices();
    const seconds = bytes / (input.format === "ulaw_8000" ? 8000 : 32000);
    return (Math.ceil(input.text.length / 3) * rate.input + Math.ceil(seconds * 25) * rate.output) / 1e6;
  }
  // ElevenLabs uses its plan's character allowance; OpenAI books its own token usage.
  return 0;
}
