// Worker configuration is interpreted here so adapters never need to know the order or the legacy setting.
export const SPEECH_PROVIDERS = ["openai", "gemini", "elevenlabs", "sarvam"] as const;
export type SpeechProviderName = typeof SPEECH_PROVIDERS[number];
export type Capability = "stt" | "tts";

export function isSpeechProvider(name: string): name is SpeechProviderName {
  return SPEECH_PROVIDERS.some(candidate => candidate === name);
}

export function parseChain(env: object | undefined, cap: Capability) {
  const vars = env as Record<string, unknown> | undefined;
  const prefix = `VOICE_${cap.toUpperCase()}`;
  const read = (key: string) => vars?.[key] ?? (typeof process === "undefined" ? undefined : process.env[key]);
  const chain = read(prefix + "_CHAIN");
  const legacy = chain === undefined;
  const raw = legacy ? read(prefix + "_PROVIDER") : chain;
  const tokens = typeof raw === "string" ? (legacy ? [raw] : raw.split(",")) : [];
  const values = tokens.map(s => s.trim().toLowerCase()).filter(Boolean);
  const valid = [...new Set(values.filter(isSpeechProvider))];
  return {
    names: valid.length ? valid : [...SPEECH_PROVIDERS],
    warning: raw !== undefined && (!valid.length || values.some(name => !isSpeechProvider(name))),
  };
}
