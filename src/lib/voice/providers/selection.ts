import type { Capability, SpeechProviderName } from "./chain";
import { coolingFor, hydrate, providerHistory, recordFailure } from "./cooldown";
import { baseLanguage, supportsLanguage } from "./langs";
import type { Failure } from "./http-failure";

export type Available = { name: SpeechProviderName; configured: boolean };
export type Need = "wordTimestamps" | "diarize" | "mp3";

export function skipReason(cap: Capability, p: Available, languages: string[], needs: Need[] = []) {
  if (!p.configured) return "no_key";
  if (needs.some(need => {
    if (need === "mp3") return p.name === "openai" || p.name === "gemini";
    return p.name === "openai" || (cap === "stt_stream" && p.name !== "elevenlabs");
  })) return "no_capability";
  const missing = languages.find(lang => !supportsLanguage(p.name, lang, cap));
  if (missing) return "no_language:" + baseLanguage(missing);
}

export function providerStatus(p: Available, cap: Capability = "stt", langs: string[] = []) {
  const cool = coolingFor(p.name, cap, langs);
  const state = !p.configured ? "no_key" : cool ? "cooling:" + cool.failure : "ok";
  return { name: p.name, state, ok: state === "ok", ...providerHistory(p.name, cap),
    ...(p.configured && cool && { until: cool.until, ...(cool.failure === "auth" && { auth: true }) }) };
}

export async function plan<T extends Available>(
  env: object | undefined, cap: Capability, providers: T[], languages: string[], needs: Need[] = [],
) {
  await Promise.all(providers.map(p => hydrate(env, p.name, cap)));
  const rows = providers.map(provider => {
    const skip = skipReason(cap, provider, languages, needs);
    const cooling = coolingFor(provider.name, cap, languages.map(baseLanguage));
    return { provider, skip, cooling };
  });
  const eligible = rows.filter(row => !row.skip);
  const soonest = eligible.length && eligible.every(row => row.cooling)
    ? eligible.reduce((a, b) => a.cooling!.until <= b.cooling!.until ? a : b) : undefined;
  return rows.map(row => ({
    provider: row.provider,
    skip: row.skip || (row.cooling && row !== soonest ? "cooling:" + row.cooling.failure : undefined),
  }));
}

export async function noteFailure(env: object | undefined, name: SpeechProviderName, cap: Capability,
  lang: string, failure: Failure, error: unknown) {
  await recordFailure(env, name, cap, lang, failure, (error as { retryAfterMs?: number } | null)?.retryAfterMs);
}

export function httpStatus(error: unknown) {
  const e = error as { httpStatus?: number; status?: number } | null;
  return e?.httpStatus ?? e?.status;
}
