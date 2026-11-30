import { ModelError } from "../../model/types";
import type { EnvLike } from "../../model/roles";
import { deadline } from "./deadline";
import { clipCost } from "./prices";
import { markFailure, recordHop, recordServed, skipReason } from "./routing";
import type { FetchLike, SpeechClip, SttProvider } from "./types";

export async function transcribeChain(env: EnvLike, providers: SttProvider[], clip: SpeechClip, f?: FetchLike) {
  let lastError: unknown;
  for (const [i, p] of providers.entries()) {
    clip.signal?.throwIfAborted();
    let reason = skipReason("stt", p, clip.lang ? [clip.lang] : []);
    if (!reason) {
      const clock = deadline(15_000, clip.signal);
      const start = Date.now();
      try {
        const out = await clock.race(p.transcribe({ ...clip, signal: clock.signal }, f));
        const costUsd = out.costUsd ?? clipCost(p.name, clip.bytes.length / 32_000);
        await recordServed(env, "stt", { name: p.name, model: out.model }, clip.userId,
          Date.now() - start, costUsd, clip.bytes.length);
        return { ...out, provider: p.name, costUsd };
      } catch (error) {
        clip.signal?.throwIfAborted();
        reason = markFailure("stt", p.name, error);
        if (!reason) throw error;
        lastError = error;
      } finally {
        clock.close();
      }
    }
    const next = providers[i + 1];
    if (next) await recordHop(env, "stt", p.name, next.name, reason, clip.userId);
  }
  if (lastError instanceof ModelError) throw lastError;
  throw new ModelError("Speech recognition is offline right now", "provider_unavailable", 503);
}
