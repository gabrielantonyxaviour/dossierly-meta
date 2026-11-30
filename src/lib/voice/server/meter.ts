/*
 * Spend control for live voice. Voice lanes stream outside runModel, so they are metered here without adding latency
 * to a turn: the gate before a call is synchronous (the MODELS_DISABLED kill switch plus a cached "cap reached today"
 * flag), and each call's cost is booked against the same daily model cap after it ends, never awaited by the turn.
 */
import {
  OPENAI_STT_MODEL, OPENAI_STT_USD_PER_MINUTE, OPENAI_STT_LIVE_USD_PER_MINUTE,
  OPENAI_TTS_TEXT_IN_USD_PER_M, OPENAI_TTS_AUDIO_OUT_USD_PER_M,
  OPENAI_TTS_CACHED_TEXT_IN_USD_PER_M, OPENAI_TTS_TEXT_OUT_USD_PER_M,
} from "../../config";
import type { ReaderUsage } from "../providers/reader-socket";
import { recordRun } from "../../server/runs";
import { asrCostUsd, costUsd, makeRun } from "../../model/cost";
import { MODELS_OFF_MESSAGE, OVER_BUDGET_MESSAGE, modelsDisabled } from "../../model/meter";
import { ModelError, type Usage } from "../../model/types";
import { checkAndSpend, getBudgets, settleSpend } from "../../server/budget";
import type { Env } from "../../server/env";
import { dayKey } from "../../server/util";

/** The budget day on which this isolate saw the global model cap reached; the cap is global, so is the flag. */
let overCapDay: string | null = null;

type AnyEnv = object | undefined;
const asEnv = (env: AnyEnv) => env as Env;
const hasDb = (env: AnyEnv): boolean => {
  const db = (env as { DB?: unknown } | undefined)?.DB;
  return typeof db === "object" && db !== null;
};

/** Throws before a voice model call when calls are switched off or today's cap is already spent. Synchronous. */
export function assertVoiceAllowed(env: AnyEnv): void {
  if (modelsDisabled(asEnv(env ?? {}))) throw new ModelError(MODELS_OFF_MESSAGE, "models_disabled", 503);
  if (overCapDay === dayKey()) throw new ModelError(OVER_BUDGET_MESSAGE, "over_budget", 429);
}

/**
 * Books `usd` already spent against today's cap. A call that passes the cap is still recorded, and it closes the
 * gate for the following calls. Never throws: bookkeeping must not fail a turn.
 */
export async function bookVoiceSpend(env: AnyEnv, usd: number): Promise<void> {
  if (!(usd > 0) || !hasDb(env)) return;
  try {
    if (await checkAndSpend(asEnv(env), "model_usd", usd)) return;
    overCapDay = dayKey();
    // An oversized first call can exceed the cap before a budget row exists for the day.
    await checkAndSpend(asEnv(env), "model_usd", 0);
    await settleSpend(asEnv(env), "model_usd", 0, usd);
  } catch {
    /* the turn already happened; a failed write only under-counts this one call */
  }
}

export async function bookVoiceUsage(env: AnyEnv, model: string, usage: Usage, userId?: string, ms = 0) {
  await Promise.all([
    bookVoiceSpend(env, costUsd(model, usage)),
    userId && hasDb(env)
      ? recordRun(asEnv(env), userId, makeRun(model, ms, usage, "cloud"), "voice").catch(() => undefined)
      : undefined,
  ]);
}
export const bookAsrAudio = (env: AnyEnv, audioMs: number): Promise<void> => bookVoiceSpend(env, asrCostUsd(audioMs / 1000));

type InputLane = "stt" | "live_stt";

export function openAiSpeechCost(kind: InputLane, seconds: number): number {
  const rate = kind === "live_stt" ? OPENAI_STT_LIVE_USD_PER_MINUTE : OPENAI_STT_USD_PER_MINUTE;
  return Math.max(0, seconds) * rate / 60;
}

/** Batch STT already reserves and settles dollars through meterFixed, so it only needs the attributed run. */
export async function recordOpenAiSpeech(
  env: AnyEnv, kind: InputLane, seconds: number, userId?: string, elapsedMs = 0, model = OPENAI_STT_MODEL,
): Promise<void> {
  if (!hasDb(env) || seconds <= 0) return;
  await recordRun(asEnv(env), userId ?? null, {
    provider: "openai", model,
    ms: Math.round(elapsedMs), costUsd: openAiSpeechCost(kind, seconds),
    tokensIn: 0, tokensOut: 0, cachedTokens: 0, ranOn: "cloud",
  }, "stt").catch(() => undefined);
}

export async function bookOpenAiSpeech(
  env: AnyEnv, kind: InputLane, seconds: number, userId?: string, elapsedMs = 0, model = OPENAI_STT_MODEL,
): Promise<void> {
  await Promise.all([
    bookVoiceSpend(env, openAiSpeechCost(kind, seconds)),
    recordOpenAiSpeech(env, kind, seconds, userId, elapsedMs, model),
  ]);
}

export function readerCost(usage: ReaderUsage): number {
  const cached = Math.min(usage.input_tokens, usage.input_token_details?.cached_tokens ?? 0);
  const audio = usage.output_token_details.audio_tokens;
  return ((usage.input_tokens - cached) * OPENAI_TTS_TEXT_IN_USD_PER_M + cached * OPENAI_TTS_CACHED_TEXT_IN_USD_PER_M
    + audio * OPENAI_TTS_AUDIO_OUT_USD_PER_M + (usage.output_tokens - audio) * OPENAI_TTS_TEXT_OUT_USD_PER_M) / 1e6;
}

/** Every billed attempt gets one run, including rejected readings. Drift is counted without storing either text. */
export async function bookReaderAttempt(
  env: AnyEnv, model: string, usage: ReaderUsage, userId: string | undefined, elapsedMs: number, drift: boolean,
): Promise<void> {
  const costUsd = readerCost(usage);
  await Promise.all([
    bookVoiceSpend(env, costUsd),
    hasDb(env) && recordRun(asEnv(env), userId ?? null, {
      provider: "openai", model, ms: elapsedMs, costUsd, tokensIn: usage.input_tokens,
      tokensOut: usage.output_tokens, cachedTokens: usage.input_token_details?.cached_tokens ?? 0, ranOn: "cloud",
    }, drift ? "tts_drift" : "tts").catch(() => undefined),
  ]);
}

/** Reads today's spend once (at session start, in the background) so a spent cap closes the gate early. */
export async function primeVoiceBudget(env: AnyEnv): Promise<void> {
  if (!hasDb(env)) return;
  try {
    const { model_usd } = await getBudgets(asEnv(env));
    if (model_usd.spent >= model_usd.cap) overCapDay = dayKey();
  } catch {
    /* unknown: leave the gate as it is */
  }
}

/** Tests only. */
export function resetVoiceMeter(): void {
  overCapDay = null;
}
