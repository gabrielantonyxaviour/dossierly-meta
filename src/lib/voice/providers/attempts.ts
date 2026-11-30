import type { Env } from "../../server/env";
import { splitCaseKey } from "../../people/identity";
import { randomId } from "../../server/util";
import type { Capability, Feature, SpeechProviderName } from "./chain";
import { coolingFor, recordFailure } from "./cooldown";
import type { Failure } from "./http-failure";

type Result = {
  outcome: "ok" | "failed" | "skipped"; failure_class?: Failure; skip_reason?: string;
  http_status?: number; latency_ms?: number; first_byte_ms?: number; audio_sec?: number; chars?: number;
  est_cost_usd?: number; tokens_in?: number; tokens_out?: number;
};

export function attemptLog(env: object | undefined, capability: Capability, feature: Feature,
  lang: string, userId?: string) {
  const request_id = crypto.randomUUID();
  const attempts: Array<{ provider: SpeechProviderName } & Result> = [];
  let previous: SpeechProviderName | undefined;
  const write = async (provider: SpeechProviderName, model: string, result: Result) => {
    if (result.skip_reason?.startsWith("no_language:")) {
      const missing = result.skip_reason.slice("no_language:".length);
      if (!coolingFor(provider, capability, [missing])) {
        await recordFailure(env, provider, capability, missing, "unsupported");
      }
    }
    attempts.push({ provider, ...result });
    const detail = {
      ts: Date.now(), product: "dossierly", feature, capability, lang, provider, model,
      attempt_no: attempts.length, fell_back_from: previous, latency_ms: 0, est_cost_usd: 0, ...result, request_id,
    };
    if (result.outcome === "failed") previous = provider;
    const db = (env as Partial<Env> | undefined)?.DB;
    if (!db) return;
    const owner = userId ? splitCaseKey(userId) : null;
    try {
      // Billed runs already settle costs. The estimate lives in the attempt record to avoid double counting.
      await db.prepare(`INSERT INTO runs (id,user_id,person_id,ts,feature,model,ms,tokens_in,tokens_out,
        cached_tokens,cost_micro,ran_on,provider,voice_attempt) VALUES (?,?,?,?,?,?,?,0,0,0,0,'cloud',?,?)`)
        .bind(randomId("r"), owner?.accountId ?? null, owner?.personId ?? null, detail.ts, "voice_attempt",
          model, detail.latency_ms, provider, JSON.stringify(detail)).run();
    } catch {
      // eslint-disable-next-line no-console -- Keep sanitized telemetry if D1 is temporarily unavailable.
      console.warn("voice_attempt", detail);
    }
  };
  return Object.assign(write, { attempts });
}
