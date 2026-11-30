// voice-spec 2026-11-30
import { z } from "zod";

export const SPEECH_PROVIDERS = ["openai", "gemini", "elevenlabs", "sarvam"] as const;
export const CAPS = ["stt", "stt_stream", "tts", "tts_stream"] as const;
export type SpeechProviderName = typeof SPEECH_PROVIDERS[number];
export type Capability = typeof CAPS[number];
export type Feature = "CALL" | "DICTATION" | "READ";

const list = z.string().transform(raw => raw.split(",").map(s => s.trim().toLowerCase()))
  .pipe(z.array(z.enum(SPEECH_PROVIDERS)).min(1).refine(names => new Set(names).size === names.length));
const chainKey = /^VOICE_(STT_STREAM|TTS_STREAM|STT|TTS)_CHAIN(?:_(CALL|DICTATION|READ))?(?:_([A-Z]{2}))?$/;
const modelKey = /^VOICE_(OPENAI|GEMINI|ELEVENLABS|SARVAM)_(STT|TTS|STT_STREAM)_MODEL$/;
const voiceKey = /^VOICE_(OPENAI|GEMINI|ELEVENLABS|SARVAM)_VOICE_(DEFAULT|AGENT|OFFICIAL|TESTER)(?:_[A-Z]{2})?$/;
const identifier = z.string().trim().regex(/^[a-zA-Z0-9_:.-]{1,128}$/);
const aliases = new Set(["VOICE_STT_PROVIDER", "VOICE_TTS_PROVIDER"]);
const appSettings = new Set(["VOICE_TEXT_ONLY_LANGS", "VOICE_DO_LOCATION", "VOICE_AGENT_ROLE", "VOICE_DO"]);
const reported = new Set<string>();

export function isSpeechProvider(name: string): name is SpeechProviderName {
  return SPEECH_PROVIDERS.some(candidate => candidate === name);
}

export function voiceVars(env: object | undefined) {
  const values: Record<string, unknown> = {};
  for (const source of [typeof process === "undefined" ? undefined : process.env, env]) {
    for (const key in source) {
      if (!key.startsWith("VOICE_") || appSettings.has(key)) continue;
      const value = (source as Record<string, unknown>)[key];
      if (value !== undefined) values[key] = value;
    }
  }
  return values;
}

export function validateVars(values: Record<string, unknown>) {
  const invalid: string[] = [];
  const chains: Record<string, SpeechProviderName[]> = {};
  for (const [key, value] of Object.entries(values)) {
    if (chainKey.test(key) || aliases.has(key)) {
      const result = list.safeParse(value);
      if (result.success) chains[key] = result.data;
      else invalid.push(key);
    } else if (key === "VOICE_INR_PER_USD" && z.coerce.number().finite().positive().safeParse(value).success) {
      continue;
    } else if (!(modelKey.test(key) || voiceKey.test(key)) || !identifier.safeParse(value).success) {
      invalid.push(key);
    }
  }
  return { invalid, chains };
}

export function reportInvalid(kind: "config_invalid" | "override_invalid", keys: string[]) {
  for (const key of keys) {
    if (reported.has(kind + key)) continue;
    reported.add(kind + key);
    // eslint-disable-next-line no-console -- Log only the setting name, once per isolate.
    console.warn(kind, key);
  }
}

export function parseChain(env: object | undefined, cap: Capability, lang = "auto", feature?: Feature) {
  const { invalid, chains } = validateVars(voiceVars(env));
  reportInvalid("config_invalid", invalid);
  const warning = invalid.some(key => {
    const affected = /^VOICE_(STT_STREAM|TTS_STREAM|STT|TTS)(?:_|$)/.exec(key)?.[1];
    return !affected || affected === cap.toUpperCase();
  });
  const prefix = "VOICE_" + cap.toUpperCase() + "_CHAIN";
  const language = lang.split(/[-_]/)[0].toUpperCase();
  const keys = [feature && prefix + "_" + feature + "_" + language, feature && prefix + "_" + feature,
    prefix + "_" + language, prefix, "VOICE_" + cap.split("_")[0].toUpperCase() + "_PROVIDER"];
  for (const key of keys) if (!warning && key && chains[key]) return { names: chains[key], warning };
  return { names: [...SPEECH_PROVIDERS], warning };
}

export function logicalVoice(env: object | undefined, provider: SpeechProviderName, role: string, lang: string) {
  const vars = env as Record<string, unknown> | undefined;
  const base = "VOICE_" + provider.toUpperCase() + "_VOICE_";
  const locale = lang.split(/[-_]/)[0].toUpperCase();
  for (const key of [role.toUpperCase(), "DEFAULT"]) {
    for (const suffix of ["_" + locale, ""]) {
      const value = vars?.[base + key + suffix] ?? process.env[base + key + suffix];
      const parsed = identifier.safeParse(value);
      if (parsed.success) return parsed.data;
    }
  }
}
