import { ModelError } from "../../model/types";
import { TtsCapError } from "../server/tts-budget";
import type { EnvLike } from "../../model/roles";
import { assertVoiceAllowed, bookVoiceSpend, primeVoiceBudget } from "../server/meter";
import { InterruptedSpeech } from "./interrupted";
import { TtsError } from "../server/tts";
import { attemptLog } from "./attempts";
import type { Feature } from "./chain";
import { success } from "./cooldown";
import { chainStream, deadline, type RunClock } from "./deadline";
import { failureOf, terminal, type Failure } from "./http-failure";
import { spokenLanguage } from "./langs";
import { ttsCost } from "./prices";
import { recordServed } from "./routing";
import { httpStatus, noteFailure, plan } from "./selection";
import type { SpeechInput, SpeechTokens, TtsProvider, TtsSession } from "./types";

export function ttsChainSession(env: EnvLike, candidates: TtsProvider[] | ((lang: string) => TtsProvider[]),
  cap: "tts" | "tts_stream" = "tts_stream", feature: Feature = "CALL") {
  const sessions = new Map<TtsProvider, TtsSession>();
  const closed = new AbortController();
  return {
    close() {
      closed.abort();
      for (const session of sessions.values()) session.close();
    },
    stream(input: SpeechInput, run?: RunClock) {
      const parent = input.signal ? AbortSignal.any([closed.signal, input.signal]) : closed.signal;
      return run ? stream(input, AbortSignal.any([run.signal, parent]))
        : chainStream(parent, clock => stream(input, clock.signal));
    },
  };

  async function* stream(input: SpeechInput, signal: AbortSignal) {
    const lang = spokenLanguage(input.lang, input.text);
    const providers = typeof candidates === "function" ? candidates(lang) : candidates;
    const log = attemptLog(env, cap, feature, lang, input.userId);
    await primeVoiceBudget(env);
    assertVoiceAllowed(env);
    let lastError: unknown;
    let empty = false;
    const needs = input.format === "mp3" ? ["mp3" as const] : [];
    const rows = await plan(env, cap, providers.filter(p => p.name !== input.exclude), [lang], needs);
    for (const { provider: p, skip } of rows) {
      signal.throwIfAborted();
      if (skip) {
        await log(p.name, p.model, { outcome: "skipped", skip_reason: skip });
        continue;
      }
      const clock = deadline(cap === "tts" ? 15_000 : 8000, signal);
      const started = Date.now();
      let bytes = 0;
      let first: number | undefined;
      let cost: number | undefined;
      let usage: SpeechTokens | undefined;
      let failure: Failure | undefined;
      let status: number | undefined;
      let complete = false;
      let parts: AsyncGenerator<Uint8Array> | undefined;
      const received = () => {
        if (first !== undefined) return;
        first = Date.now() - started;
        if (cap === "tts_stream") clock.received();
        input.onFirstAudio?.();
      };
      try {
        if (p.openSession && !sessions.has(p)) sessions.set(p, p.openSession());
        parts = (sessions.get(p) ?? p).stream({ ...input, lang, signal: clock.signal, onFirstAudio: received,
          onUsage(usd, tokens) { cost = usd; usage = tokens; input.onUsage?.(usd, tokens); } });
        for (;;) {
          const part = await clock.race(parts.next());
          if (part.done) break;
          if (!part.value.byteLength) continue;
          received();
          if (!bytes) input.onServed?.(p.name, p.model);
          bytes += part.value.byteLength;
          yield part.value;
        }
        if (!bytes) throw Object.assign(new TtsError("Speech output was empty", 502), { failure: "empty" });
        complete = true;
        await success(env, p.name, cap, [lang]);
        return;
      } catch (error) {
        failure = failureOf(error, signal);
        status = httpStatus(error);
        signal.throwIfAborted();
        if (terminal(error, failure)) throw error;
        await noteFailure(env, p.name, cap, lang, failure, error);
        if (first !== undefined) throw new InterruptedSpeech(p.name, failure);
        if (empty) throw error;
        empty ||= failure === "empty";
        lastError = error;
      } finally {
        clock.close();
        void parts?.return(undefined).catch(() => {});
        const usd = cost ?? (bytes ? ttsCost(p.name, input, bytes, env, p.model) : 0);
        await log(p.name, p.model, { outcome: complete ? "ok" : "failed",
          failure_class: complete ? undefined : failure ?? "aborted", http_status: status,
          audio_sec: input.format === "mp3" ? undefined : bytes / (input.format === "ulaw_8000" ? 8000 : 32000),
          tokens_in: usage?.tokensIn, tokens_out: usage?.tokensOut,
          latency_ms: Date.now() - started, first_byte_ms: first, est_cost_usd: usd, chars: input.text.length });
        if (bytes) await Promise.all([
          recordServed(env, "tts", p, input.userId, Date.now() - started, usd, bytes),
          p.name !== "openai" && bookVoiceSpend(env, usd),
        ]);
      }
    }
    const summary = { attempts: log.attempts };
    if (lastError instanceof ModelError || lastError instanceof TtsError || lastError instanceof TtsCapError) {
      throw Object.assign(lastError, summary);
    }
    const code = lastError ? failureOf(lastError) : "tts_unconfigured";
    throw Object.assign(new TtsError("Speech output is unavailable", 503, code), summary);
  }
}
