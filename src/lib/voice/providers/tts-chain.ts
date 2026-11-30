import type { EnvLike } from "../../model/roles";
import { assertVoiceAllowed, bookVoiceSpend, primeVoiceBudget } from "../server/meter";
import { TtsError } from "../server/tts";
import { deadline } from "./deadline";
import { ttsCost } from "./prices";
import { markFailure, recordHop, recordServed, skipReason } from "./routing";
import type { SpeechInput, TtsProvider, TtsSession } from "./types";

export function ttsChainSession(env: EnvLike, providers: TtsProvider[]): TtsSession {
  const sessions = new Map<TtsProvider, TtsSession>();
  const closed = new AbortController();
  return {
    close() {
      closed.abort();
      for (const session of sessions.values()) session.close();
    },
    async *stream(input: SpeechInput) {
      const signal = input.signal ? AbortSignal.any([closed.signal, input.signal]) : closed.signal;
      await primeVoiceBudget(env);
      assertVoiceAllowed(env);
      let lastError: unknown;
      for (const [i, p] of providers.entries()) {
        signal.throwIfAborted();
        let reason = skipReason("tts", p, [input.lang]);
        if (!reason) {
          const clock = deadline(4000, signal);
          const started = Date.now();
          let bytes = 0;
          let cost: number | undefined;
          let parts: AsyncGenerator<Uint8Array> | undefined;
          try {
            if (p.openSession && !sessions.has(p)) sessions.set(p, p.openSession());
            parts = (sessions.get(p) ?? p).stream({
              ...input, signal: clock.signal,
              onFirstAudio() { clock.received(); input.onFirstAudio?.(); },
              onUsage(usd) { cost = usd; input.onUsage?.(usd); },
            });
            for (;;) {
              const part = await clock.race(parts.next());
              if (part.done) break;
              if (!part.value.byteLength) continue;
              clock.received();
              if (!bytes) input.onServed?.(p.name, p.model);
              bytes += part.value.byteLength;
              yield part.value;
            }
            if (!bytes) throw new TtsError("Speech output failed", 502);
            return;
          } catch (error) {
            signal.throwIfAborted();
            reason = markFailure("tts", p.name, error);
            if (!reason || bytes) throw error;
            lastError = error;
          } finally {
            clock.close();
            // A timed-out iterator may still be awaiting an upgrade. Its abort signal owns cleanup.
            void parts?.return(undefined).catch(() => {});
            if (bytes) {
              const usd = cost ?? ttsCost(p.name, input, bytes);
              await Promise.all([
                recordServed(env, "tts", p, input.userId, Date.now() - started, usd, bytes),
                p.name !== "openai" && bookVoiceSpend(env, usd),
              ]);
            }
          }
        }
        const next = providers[i + 1];
        if (next) await recordHop(env, "tts", p.name, next.name, reason, input.userId);
      }
      if (lastError instanceof TtsError) throw lastError;
      throw new TtsError("Speech output is unavailable", 503, "tts_unconfigured");
    },
  };
}
