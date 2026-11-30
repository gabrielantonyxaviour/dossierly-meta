import { z } from "zod";
import { voiceKv } from "./override";
import type { Capability, SpeechProviderName } from "./chain";
import type { Failure } from "./http-failure";

type Cooldown = { until: number; failure: Failure };
const remote = z.object({ until: z.number().finite(), failure: z.enum(["quota", "auth"]) });
const delays: Partial<Record<Failure, number>> = {
  quota: 3_600_000, auth: 1_800_000, rate_limit: 30_000, server: 30_000,
  timeout: 30_000, network: 30_000, unsupported: 86_400_000,
};
const cooling = new Map<string, Cooldown>();
const strikes = new Map<string, number>();
const history = new Map<string, { lastSuccess?: number; lastFailure?: Failure }>();
const id = (p: SpeechProviderName, cap: Capability) => p + ":" + cap;

function install(key: string, next: Cooldown) {
  if ((cooling.get(key)?.until ?? 0) <= next.until) cooling.set(key, next);
}

export async function hydrate(env: object | undefined, p: SpeechProviderName, cap: Capability) {
  const kv = voiceKv(env);
  if (!kv) return;
  const key = id(p, cap);
  try {
    const raw = await kv.get("voice:cool:" + key);
    if (!raw) return;
    const parsed = remote.safeParse(JSON.parse(raw));
    if (parsed.success && parsed.data.until > Date.now()) {
      install(key, parsed.data);
      if (!history.has(key)) history.set(key, { lastFailure: parsed.data.failure });
    }
  } catch { /* Isolate-local state remains available during a KV outage. */ }
}

export function coolingFor(p: SpeechProviderName, cap: Capability, languages: string[] = []) {
  const key = id(p, cap);
  return [key, ...languages.map(lang => key + ":" + lang)].map(k => cooling.get(k))
    .filter((c): c is Cooldown => !!c && c.until > Date.now()).sort((a, b) => b.until - a.until)[0];
}

export async function recordFailure(
  env: object | undefined, p: SpeechProviderName, cap: Capability, lang: string, failure: Failure, retryMs?: number,
) {
  const key = id(p, cap);
  history.set(key, { ...history.get(key), lastFailure: failure });
  const ms = failure === "rate_limit" ? Math.min(retryMs ?? 30_000, 300_000) : delays[failure];
  if (!ms) return;
  if (["server", "timeout", "network"].includes(failure)) {
    const previous = strikes.get(key);
    strikes.set(key, Date.now());
    if (previous === undefined || Date.now() - previous >= 60_000) return;
  }
  const state = { until: Date.now() + ms, failure };
  install(failure === "unsupported" ? key + ":" + lang : key, state);
  if (failure === "quota" || failure === "auth") {
    await voiceKv(env)?.put("voice:cool:" + key, JSON.stringify(state), { expirationTtl: ms / 1000 })
      .catch(() => undefined);
  }
}

export function success(p: SpeechProviderName, cap: Capability) {
  const key = id(p, cap);
  history.set(key, { ...history.get(key), lastSuccess: Date.now() });
}

export function providerHistory(p: SpeechProviderName, cap: Capability) {
  return history.get(id(p, cap)) ?? {};
}

export function languageCooldowns(p: SpeechProviderName, cap: Capability) {
  const prefix = id(p, cap) + ":";
  return Object.fromEntries([...cooling].filter(([k, v]) => k.startsWith(prefix) && v.until > Date.now())
    .map(([k, v]) => [k.slice(prefix.length), { state: "cooling:" + v.failure, until: v.until }]));
}

export function resetVoiceBreakers() { cooling.clear(); strikes.clear(); history.clear(); }
