import { ModelError } from "../../model/types";
import type { EnvLike } from "../../model/roles";
import { chainRun, deadline, type RunClock } from "./deadline";
import { attemptLog } from "./attempts";
import { failureOf, terminal } from "./http-failure";
import { success } from "./cooldown";
import { baseLanguage } from "./langs";
import { clipCost } from "./prices";
import { recordServed } from "./routing";
import { httpStatus, noteFailure, plan } from "./selection";
import type { FetchLike, SpeechClip, SttProvider } from "./types";

export function transcribeChain(env: EnvLike, providers: SttProvider[], clip: SpeechClip, f?: FetchLike,
  run?: RunClock) {
  const work = (clock: RunClock) => transcribe(env, providers, { ...clip, signal: clock.signal }, f);
  return run ? work(run) : chainRun(clip.signal, work);
}

async function transcribe(env: EnvLike, providers: SttProvider[], clip: SpeechClip, f?: FetchLike) {
  const lang = baseLanguage(clip.lang || "auto");
  const log = attemptLog(env, "stt", "DICTATION", lang, clip.userId);
  const seconds = clip.durationSec ?? clip.bytes.length / 32_000;
  const timeout = Math.min(60_000, Math.ceil(Math.max(seconds, 0.001) * 20_000 / 60));
  let lastError: unknown;
  let empty = false;
  const rows = await plan(env, "stt", providers, [lang], clip.needs);
  let remaining = rows.filter(row => !row.skip).length;
  for (const { provider: p, skip } of rows) {
    clip.signal?.throwIfAborted();
    if (skip) {
      await log(p.name, p.batchModel, { outcome: "skipped", skip_reason: skip });
      continue;
    }
    remaining--;
    const clock = deadline(timeout, clip.signal);
    const start = Date.now();
    let estimate = 0;
    try {
      const out = await clock.race(p.transcribe({ ...clip, lang: lang === "auto" ? undefined : lang,
        signal: clock.signal }, f));
      estimate = out.costUsd ?? clipCost(p.name, seconds, false, env);
      const silent = !out.text.trim();
      if (silent && seconds >= 1 && !empty && remaining > 0) {
        throw Object.assign(new ModelError("Empty speech response", "invalid_output"), { failure: "empty" });
      }
      const costUsd = estimate;
      await success(env, p.name, "stt", [lang]);
      await log(p.name, out.model, { outcome: "ok", latency_ms: Date.now() - start,
        tokens_in: out.tokens?.tokensIn, tokens_out: out.tokens?.tokensOut,
        audio_sec: seconds, est_cost_usd: costUsd });
      await recordServed(env, "stt", { name: p.name, model: out.model }, clip.userId,
        Date.now() - start, costUsd, clip.bytes.length);
      return { ...out, text: silent ? "" : out.text, provider: p.name, costUsd };
    } catch (error) {
      const failure = failureOf(error, clip.signal);
      await log(p.name, p.batchModel, { outcome: "failed", failure_class: failure,
        latency_ms: Date.now() - start, http_status: httpStatus(error), audio_sec: seconds, est_cost_usd: estimate });
      clip.signal?.throwIfAborted();
      if (terminal(error, failure)) throw error;
      await noteFailure(env, p.name, "stt", lang, failure, error);
      if (empty) throw error;
      empty ||= failure === "empty";
      lastError = error;
    } finally {
      clock.close();
    }
  }
  const error = lastError instanceof ModelError ? lastError
    : new ModelError("Speech recognition is offline right now", "provider_unavailable", 503);
  throw Object.assign(error, { attempts: log.attempts });
}
