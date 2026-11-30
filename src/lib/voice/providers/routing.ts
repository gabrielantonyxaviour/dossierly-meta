import type { Env } from "../../server/env";
import { recordLedger } from "../../server/ledger";
import { recordRun } from "../../server/runs";
import type { Capability, SpeechProviderName } from "./chain";
import { supportsLanguage } from "./langs";

type Provider = { name: SpeechProviderName; model: string };
type Available = Pick<Provider, "name"> & { configured: boolean };
export type VoiceReason = "not_configured" | "unsupported_language" | "circuit_open" | "auth" | "quota"
  | "rate_limit" | "upstream" | "timeout" | "network";

const until = new Map<SpeechProviderName, number>();
export function providerStatus(p: Available) {
  const skippedUntil = until.get(p.name);
  if (skippedUntil && skippedUntil > Date.now()) return { name: p.name, ok: false, skippedUntil };
  return { name: p.name, ok: p.configured };
}

export function skipReason(cap: Capability, p: Available, languages: string[]): VoiceReason | undefined {
  if (!p.configured) return "not_configured";
  if (languages.some(lang => !supportsLanguage(p.name, lang, cap))) return "unsupported_language";
  if (!providerStatus(p).ok) return "circuit_open";
}

function reasonOf(err: unknown): VoiceReason | undefined {
  const e = err as { status?: number; temporaryRateLimit?: boolean; code?: string; name?: string } | null;
  if (!e || ["over_budget", "tts_cap", "models_disabled", "provider_blocked", "tts_drift"].includes(e.code ?? "")) {
    return;
  }
  if (e.name === "TimeoutError") return "timeout";
  if (e.status === 401 || e.status === 403 || e.code === "no_key") return "auth";
  if (e.status === 402 || e.code === "insufficient_quota") return "quota";
  if (e.status === 429) return e.temporaryRateLimit || e.code === "rate_limit_exceeded" ? "rate_limit" : "quota";
  if (e.status && e.status >= 500 && e.status < 600) return "upstream";
  if (e.name === "TypeError" || e.name === "NetworkError") return "network";
}

// Credentials and quota are shared by both capabilities within this isolate.
export function markFailure(_cap: Capability, name: SpeechProviderName, error: unknown) {
  const reason = reasonOf(error);
  if (reason) {
    const ms = reason === "auth" || reason === "quota" ? 600_000 : 60_000;
    until.set(name, Math.max(until.get(name) ?? 0, Date.now() + ms));
  }
  return reason;
}

export function resetVoiceBreakers() { until.clear(); }

type EnvLike = object | undefined;
function hasDb(env: EnvLike): env is Env { return !!(env as Partial<Env> | undefined)?.DB; }

export async function recordHop(
  env: EnvLike, cap: Capability, from: SpeechProviderName, to: SpeechProviderName,
  reason: VoiceReason, userId?: string,
) {
  if (!hasDb(env)) return;
  await Promise.all([
    recordLedger(env, {
      userId: userId ?? null, kind: "model", what: "voice_fallback", detail: { capability: cap, from, to, reason },
    }),
    recordRun(env, userId ?? null, {
      provider: to, model: `${from}->${to}:${reason}`, ms: 0, tokensIn: 0, tokensOut: 0,
      cachedTokens: 0, costUsd: 0, ranOn: "cloud",
    }, "voice_fallback"),
  ]).catch(() => undefined);
}

export async function recordServed(
  env: EnvLike, kind: "live_stt" | "stt" | "tts", p: Provider, userId?: string, ms = 0, costUsd = 0, bytes?: number,
) {
  if (!hasDb(env)) return;
  await Promise.all([
    recordLedger(env, {
      userId: userId ?? null, kind: "model", what: p.model, action: "allowed", bytes,
      detail: { task: kind, provider: p.name },
    }),
    // OpenAI's reader and live socket record billed usage (including partial or discarded responses) themselves.
    (p.name !== "openai" || kind === "stt") && recordRun(env, userId ?? null, {
      provider: p.name, model: p.model, ms, tokensIn: 0, tokensOut: 0, cachedTokens: 0, costUsd, ranOn: "cloud",
    }, kind),
  ]).catch(() => undefined);
}
