import type { EnvLike } from "../../model/roles";
import { assertVoiceAllowed, bookVoiceSpend, primeVoiceBudget } from "../server/meter";
import { TtsError } from "../server/tts";
import { attemptLog } from "./attempts";
import type { Feature } from "./chain";
import { success } from "./cooldown";
import { deadline } from "./deadline";
import { failureOf, terminal, type Failure } from "./http-failure";
import { spokenLanguage } from "./langs";
import { ttsCost } from "./prices";
import { recordServed } from "./routing";
import { httpStatus, noteFailure, plan } from "./selection";
import type { SpeechInput, TtsProvider, TtsSession } from "./types";

export function ttsChainSession(env: EnvLike, candidates: TtsProvider[] | ((lang: string) => TtsProvider[]),
  cap: "tts" | "tts_stream" = "tts_stream", feature: Feature = "CALL"): TtsSession {
  const sessions = new Map<TtsProvider, TtsSession>();
  const closed = new AbortController();
  return {
    close() {
      closed.abort();
      for (const session of sessions.values()) session.close();
    },
    async *stream(input: SpeechInput) {
      const lang = spokenLanguage(input.lang, input.text);
      const providers = typeof candidates === "function" ? candidates(lang) : candidates;
      const log = attemptLog(env, cap, feature, lang, input.userId);
      const signal = input.signal ? AbortSignal.any([closed.signal, input.signal]) : closed.signal;
      await primeVoiceBudget(env);
      assertVoiceAllowed(env);
      let lastError: unknown;
      let empty = false;
      const needs = input.format === "mp3" ? ["mp3" as const] : [];
      for (const { provider: p, skip } of await plan(env, cap, providers, [lang], needs)) {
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
            onUsage(usd) { cost = usd; input.onUsage?.(usd); } });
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
          success(p.name, cap);
          return;
        } catch (error) {
          failure = failureOf(error, signal);
          status = httpStatus(error);
          if (terminal(error, failure)) throw error;
          await noteFailure(env, p.name, cap, lang, failure, error);
          if (first !== undefined || (empty && failure === "empty")) throw error;
          empty ||= failure === "empty";
          lastError = error;
        } finally {
          clock.close();
          void parts?.return(undefined).catch(() => {});
          const usd = cost ?? (bytes ? ttsCost(p.name, input, bytes, env) : 0);
          await log(p.name, p.model, { outcome: complete ? "ok" : "failed",
            failure_class: complete ? undefined : failure ?? "aborted", http_status: status,
            latency_ms: Date.now() - started, first_byte_ms: first, est_cost_usd: usd, chars: input.text.length });
          if (bytes) await Promise.all([
            recordServed(env, "tts", p, input.userId, Date.now() - started, usd, bytes),
            p.name !== "openai" && bookVoiceSpend(env, usd),
          ]);
        }
      }
      if (lastError instanceof Error) throw lastError;
      throw new TtsError("Speech output is unavailable", 503, "tts_unconfigured");
    },
  };
}
