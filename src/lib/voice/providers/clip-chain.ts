import { ModelError } from "../../model/types";
import type { EnvLike } from "../../model/roles";
import { deadline } from "./deadline";
import { attemptLog } from "./attempts";
import { failureOf, terminal } from "./http-failure";
import { success } from "./cooldown";
import { baseLanguage } from "./langs";
import { clipCost } from "./prices";
import { recordServed } from "./routing";
import { httpStatus, noteFailure, plan } from "./selection";
import type { FetchLike, SpeechClip, SttProvider } from "./types";

export async function transcribeChain(env: EnvLike, providers: SttProvider[], clip: SpeechClip, f?: FetchLike) {
  const lang = baseLanguage(clip.lang || "auto");
  const log = attemptLog(env, "stt", "DICTATION", lang, clip.userId);
  const seconds = clip.durationSec ?? clip.bytes.length / 32_000;
  const timeout = Math.min(60_000, Math.ceil(Math.max(seconds, 0.001) * 20_000 / 60));
  let lastError: unknown;
  let empty = false;
  for (const { provider: p, skip } of await plan(env, "stt", providers, [lang], clip.needs)) {
    clip.signal?.throwIfAborted();
    if (skip) {
      await log(p.name, p.batchModel, { outcome: "skipped", skip_reason: skip });
      continue;
    }
    const clock = deadline(timeout, clip.signal);
    const start = Date.now();
    try {
      const out = await clock.race(p.transcribe({ ...clip, lang: lang === "auto" ? undefined : lang,
        signal: clock.signal }, f));
      if (!out.text.trim() && seconds >= 1) {
        throw Object.assign(new ModelError("Empty speech response", "invalid_output"), { failure: "empty" });
      }
      const costUsd = out.costUsd ?? clipCost(p.name, seconds, false, env);
      success(p.name, "stt");
      await log(p.name, out.model, { outcome: "ok", latency_ms: Date.now() - start,
        audio_sec: seconds, est_cost_usd: costUsd });
      await recordServed(env, "stt", { name: p.name, model: out.model }, clip.userId,
        Date.now() - start, costUsd, clip.bytes.length);
      return { ...out, provider: p.name, costUsd };
    } catch (error) {
      const failure = failureOf(error, clip.signal);
      await log(p.name, p.batchModel, { outcome: "failed", failure_class: failure,
        latency_ms: Date.now() - start, http_status: httpStatus(error), audio_sec: seconds });
      if (terminal(error, failure)) throw error;
      await noteFailure(env, p.name, "stt", lang, failure, error);
      if (failure === "empty" && empty) throw error;
      empty ||= failure === "empty";
      lastError = error;
    } finally {
      clock.close();
    }
  }
  if (lastError instanceof ModelError) throw lastError;
  throw new ModelError("Speech recognition is offline right now", "provider_unavailable", 503);
}
