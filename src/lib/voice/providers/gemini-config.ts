import { ModelError } from "../../model/types";
import type { EnvLike } from "../../model/roles";
import { voiceIdentifier } from "./chain";
import { transcriptionHints } from "./transcription-hints";

export const GEMINI_STT_MODEL = "gemini-3.5-transcribe";
export const GEMINI_STT_LIVE_MODEL = "gemini-3.5-transcribe-live";
export const GEMINI_TTS_MODEL = "gemini-3.8-flash-lite-tts";
export const GEMINI_HOST = "https://generativelanguage.googleapis.com";

export function geminiSetting(env: EnvLike, key: string): string {
  const value = (env as Record<string, unknown> | undefined)?.[key] ?? process.env[key];
  return typeof value === "string" ? value.trim() : "";
}

// Restrict overrides to the dedicated audio model families, including dated releases.
export function geminiModel(env: EnvLike, setting: "GEMINI_STT_MODEL" | "GEMINI_STT_LIVE_MODEL" | "GEMINI_TTS_MODEL") {
  const defaults = {
    GEMINI_STT_MODEL, GEMINI_STT_LIVE_MODEL, GEMINI_TTS_MODEL,
  };
  const pattern = {
    GEMINI_STT_MODEL: /^gemini-[\d.]+-transcribe(?:-\d[\w.-]*)?$/,
    GEMINI_STT_LIVE_MODEL: /^gemini-[\d.]+-transcribe-live(?:-[\w.-]+)?$/,
    GEMINI_TTS_MODEL: /^gemini-[\w.-]+-tts(?:-[\w.-]+)?$/,
  };
  const canonical = "VOICE_" + setting.replace("STT_LIVE", "STT_STREAM");
  const value = voiceIdentifier(env, canonical) || geminiSetting(env, setting);
  return value && pattern[setting].test(value) ? value : defaults[setting];
}

const locale: Record<string, string> = {
  en: "en-IN", uk: "uk-UA", ru: "ru-RU", pl: "pl-PL", hi: "hi-IN", ta: "ta-IN",
  bn: "bn-IN", te: "te-IN", mr: "mr-IN", kn: "kn-IN", tl: "fil-PH", vi: "vi-VN",
  tr: "tr-TR", ar: "ar-EG", es: "es-419", zh: "cmn-Hans-CN", ja: "ja-JP",
};

export function geminiHints(languages: string[], terms: string[]) {
  const hints = transcriptionHints(languages, terms);
  return {
    mode: "VERBATIM",
    languageCodes: hints.languages.map(lang => locale[lang] ?? lang),
    customVocabulary: hints.keywords.slice(0, 1000),
  };
}

export function encodeGeminiAudio(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

export function geminiFailure(status: number) {
  const code = status === 401 || status === 403 ? "no_key" : status === 429 ? "rate_limited" : "provider_unavailable";
  return new ModelError("Speech service returned an error", code, status >= 400 ? status : 502);
}
