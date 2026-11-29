// Server-side factories. Only the selected adapter receives audio and credentials.
import { speechProvider, type EnvLike } from "../../model/roles";
import { elevenStt, elevenTts } from "./elevenlabs";
import { openaiStt, openaiTts } from "./openai";
import type { SttProvider, TtsProvider } from "./types";

export function getSttProvider(env: EnvLike): SttProvider {
  return speechProvider("asr", env) === "openai" ? openaiStt(env) : elevenStt(env);
}

export function getTtsProvider(env: EnvLike): TtsProvider {
  return speechProvider("tts", env) === "openai" ? openaiTts(env) : elevenTts(env);
}
