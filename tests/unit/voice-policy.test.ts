import "./assistant-nolive";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { freshLocalEnv } from "@/lib/server/local";
import { ModelError } from "@/lib/model/types";
import { transcribeChain } from "@/lib/voice/providers/clip-chain";
import { coolingFor, hydrate, recordFailure, resetVoiceBreakers } from "@/lib/voice/providers/cooldown";
import { upstreamError, type Failure } from "@/lib/voice/providers/http-failure";
import { skipReason } from "@/lib/voice/providers/selection";
import { getTtsProvider } from "@/lib/voice/providers";
import { collectAudio } from "@/lib/voice/server/tts";
import type { SpeechProviderName, SttProvider } from "@/lib/voice/providers/types";

const out = { model: "fixture", language: "en", text: "Private spoken words" };
const clip = { bytes: new Uint8Array(32_000), format: "wav", lang: "en" } as const;
const recognizer = (name: SpeechProviderName, transcribe: SttProvider["transcribe"]): SttProvider =>
  ({ name, model: name, batchModel: name, configured: true, transcribe, live: vi.fn() });

beforeEach(() => { resetVoiceBreakers(); vi.useFakeTimers(); });
afterEach(() => { resetVoiceBreakers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it.each<[Failure, number, boolean]>([
  ["quota", 3_600_000, true], ["auth", 1_800_000, true], ["rate_limit", 5000, true],
  ["server", 30_000, true], ["network", 30_000, true], ["timeout", 30_000, true],
  ["unsupported", 86_400_000, true], ["empty", 0, true], ["bad_input", 0, false], ["aborted", 0, false],
])("%s applies its fallback and cooldown policy", async (failure, duration, fallback) => {
  const error = Object.assign(new ModelError("Safe failure", "provider_unavailable"), { failure, retryAfterMs: 5000 });
  const backup = vi.fn(async () => out);
  const providers = [recognizer("openai", async () => { throw error; }), recognizer("gemini", backup)];
  const run = () => transcribeChain({}, providers, clip);
  if (fallback) expect((await run()).provider).toBe("gemini");
  else await expect(run()).rejects.toBe(error);
  expect(backup).toHaveBeenCalledTimes(Number(fallback));
  if (["server", "network", "timeout"].includes(failure)) {
    expect(coolingFor("openai", "stt", ["en"])).toBeUndefined();
    await run();
  }
  expect(coolingFor("openai", "tts", ["en"])).toBeUndefined();
  if (failure === "unsupported") expect(coolingFor("openai", "stt", ["pl"])).toBeUndefined();
  if (duration) {
    expect(coolingFor("openai", "stt", ["en"])).toEqual({ failure, until: Date.now() + duration });
    await vi.advanceTimersByTimeAsync(duration);
  }
  expect(coolingFor("openai", "stt", ["en"])).toBeUndefined();
});

it("requires two recent strikes and defaults a plain rate limit to thirty seconds", async () => {
  const strike = () => recordFailure({}, "openai", "tts", "en", "server");
  await strike();
  await vi.advanceTimersByTimeAsync(60_000);
  await strike();
  expect(coolingFor("openai", "tts")).toBeUndefined();
  await recordFailure({}, "gemini", "tts", "en", "rate_limit");
  expect(coolingFor("gemini", "tts")?.until).toBe(Date.now() + 30_000);
});

it.each(["quota", "auth"] as const)("restores %s from KV in a fresh isolate", async failure => {
  const env = freshLocalEnv();
  await recordFailure(env, "openai", "tts_stream", "ta", failure);
  const expected = coolingFor("openai", "tts_stream");
  resetVoiceBreakers();
  await hydrate(env, "openai", "tts_stream");
  expect(coolingFor("openai", "tts_stream")).toEqual(expected);
  expect(coolingFor("openai", "tts")).toBeUndefined();
});

it("probes only the soonest eligible provider when all are cooling and records the skipped provider", async () => {
  const env = freshLocalEnv();
  const first = vi.fn(async () => out);
  const second = vi.fn(async () => out);
  await recordFailure(env, "openai", "stt", "en", "quota");
  await recordFailure(env, "gemini", "stt", "en", "auth");
  const providers = [recognizer("openai", first), recognizer("gemini", second)];
  expect((await transcribeChain(env, providers, clip)).provider).toBe("gemini");
  expect(first).not.toHaveBeenCalled();
  const query = await env.DB.prepare("SELECT voice_attempt FROM runs WHERE voice_attempt IS NOT NULL ORDER BY rowid")
    .all<{ voice_attempt: string }>();
  const rows = query.results.map(row => JSON.parse(row.voice_attempt));
  expect(rows).toMatchObject([
    { provider: "openai", attempt_no: 1, skip_reason: "cooling:quota", outcome: "skipped", est_cost_usd: 0 },
    { provider: "gemini", attempt_no: 2, feature: "DICTATION", capability: "stt", lang: "en", outcome: "ok" },
  ]);
  expect(rows[1].est_cost_usd).toBeGreaterThan(0);
  expect(rows[0].request_id).toEqual(rows[1].request_id);
  expect(JSON.stringify(rows)).not.toMatch(/Private spoken words|transcript|audio_data/);
});

it("retries an empty transcript once on long recordings and accepts silence on short recordings", async () => {
  const empty = async () => ({ ...out, text: "" });
  const backup = vi.fn(async () => out);
  const providers = [recognizer("openai", empty), recognizer("gemini", empty), recognizer("elevenlabs", backup)];
  expect(await transcribeChain({}, providers, clip)).toMatchObject({ provider: "gemini", text: "" });
  expect(backup).not.toHaveBeenCalled();
  expect((await transcribeChain({}, providers, { ...clip, durationSec: 0.5 })).text).toBe("");
});

it.each([
  [429, { error: { code: "insufficient_quota" } }, "quota"],
  [429, { error: { status: "RESOURCE_EXHAUSTED", details: [{ "@type": "google.rpc.QuotaFailure" }] } }, "rate_limit"],
  [429, { error: { code: 429, status: "RESOURCE_EXHAUSTED" } }, "rate_limit"],
  [402, { error: { code: "insufficient_quota_error" } }, "quota"],
  [401, { detail: { status: "quota_exceeded" } }, "quota"],
  [400, { error: { status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } }, "auth"],
  [400, { error: { status: "INVALID_ARGUMENT", message: "API key not valid." } }, "auth"],
  [400, { error: { status: "INVALID_ARGUMENT" } }, "bad_input"],
  [403, {}, "auth"], [529, {}, "server"], [413, {}, "bad_input"],
  [400, { error: { param: "voice" } }, "unsupported"], [400, {}, "bad_input"],
] as const)("classifies HTTP %s with a sanitized result", async (status, body, failure) => {
  const response = Response.json(body, { status, headers: { "retry-after": "5" } });
  expect(await upstreamError(response, new Error("Safe error"))).toMatchObject({ failure, httpStatus: status,
    retryAfterMs: 5000, message: "Safe error" });
});

it("skips unavailable capabilities and surfaces the exact language or missing key", () => {
  const p = { configured: true, name: "openai" as const };
  expect(skipReason("stt", p, ["en"], ["wordTimestamps"])).toBe("no_capability");
  expect(skipReason("stt", { ...p, configured: false }, ["en"])).toBe("no_key");
  expect(skipReason("tts_stream", { ...p, name: "gemini" }, ["uk-UA"])).toBe("no_language:uk");
  expect(skipReason("stt_stream", { ...p, name: "gemini" }, ["ta-IN"])).toBe("no_language:ta");
});

it("classifies a local ElevenLabs character refusal as quota before contacting ElevenLabs", async () => {
  const env = freshLocalEnv({ VOICE_TTS_CHAIN: "elevenlabs,sarvam", ELEVENLABS_API_KEY: "fixture",
    SARVAM_API_KEY: "fixture", ELEVENLABS_DAILY_CHAR_CAP: "0" });
  const http = vi.fn(async () => new Response(Uint8Array.of(5, 0)));
  vi.stubGlobal("fetch", http);
  const audio = getTtsProvider(env).stream({
    lang: "ta", role: "agent", format: "pcm_16000", text: "வணக்கம்",
  });
  expect(await collectAudio(audio)).toEqual(Uint8Array.of(5, 0));
  expect(http).toHaveBeenCalledOnce();
  expect(coolingFor("elevenlabs", "tts")?.failure).toBe("quota");
});

it("propagates a caller abort during a hung adapter and leaves the backup untouched", async () => {
  const controller = new AbortController();
  const backup = vi.fn(async () => out);
  const started = Promise.withResolvers<void>();
  const providers = [recognizer("openai", async () => {
    started.resolve();
    return new Promise<never>(() => {});
  }), recognizer("gemini", backup)];
  const run = transcribeChain({}, providers, { ...clip, signal: controller.signal });
  await started.promise;
  controller.abort();
  await expect(run).rejects.toMatchObject({ name: "AbortError" });
  expect(backup).not.toHaveBeenCalled();
  expect(coolingFor("openai", "stt")).toBeUndefined();
});

it.each([
  ["GenerateRequestsPerMinutePerProjectPerModel", "rate_limit"],
  ["GenerateRequestsPerDayPerProjectPerModel", "quota"],
  ["billing_credits_exhausted", "quota"],
])("classifies Gemini quota violation %s", async (quotaId, failure) => {
  const res = Response.json({ error: { status: "RESOURCE_EXHAUSTED", details: [
    { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId }] },
  ] } }, { status: 429 });
  expect(await upstreamError(res, new Error("Refused"))).toMatchObject({ failure });
});

it.each(["900", "http-date"])("caps a %s Retry-After at five minutes", async header => {
  const retry = header === "http-date" ? new Date(Date.now() + 900_000).toUTCString() : header;
  const http = async () => new Response(null, { status: 429, headers: { "Retry-After": retry } });
  const provider = getTtsProvider({ VOICE_TTS_CHAIN: "sarvam", SARVAM_API_KEY: "fixture" });
  vi.stubGlobal("fetch", http);
  const stream = provider.stream({ lang: "en", role: "agent", format: "pcm_16000", text: "Hello" });
  await expect(collectAudio(stream)).rejects.toThrow();
  expect(coolingFor("sarvam", "tts")?.until).toBe(Date.now() + 300_000);
});

it("clears a successful probe in memory and KV while preserving unrelated cooldowns", async () => {
  const env = freshLocalEnv();
  await recordFailure(env, "openai", "stt", "pl", "unsupported");
  await recordFailure(env, "openai", "stt", "en", "unsupported");
  await recordFailure(env, "openai", "stt", "en", "auth");
  await recordFailure(env, "openai", "tts", "en", "quota");
  await transcribeChain(env, [recognizer("openai", async () => out)], clip);
  expect(coolingFor("openai", "stt", ["en"])).toBeUndefined();
  expect(coolingFor("openai", "stt", ["pl"])?.failure).toBe("unsupported");
  resetVoiceBreakers();
  await hydrate(env, "openai", "stt");
  await hydrate(env, "openai", "tts");
  expect(coolingFor("openai", "stt")).toBeUndefined();
  expect(coolingFor("openai", "tts")?.failure).toBe("quota");
});
