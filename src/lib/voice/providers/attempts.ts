import type { Env } from "../../server/env";
import { splitCaseKey } from "../../people/identity";
import { randomId } from "../../server/util";
import type { Capability, Feature, SpeechProviderName } from "./chain";
import type { Failure } from "./http-failure";

type Result = {
  outcome: "ok" | "failed" | "skipped"; failure_class?: Failure; skip_reason?: string;
  http_status?: number; latency_ms?: number; first_byte_ms?: number; audio_sec?: number; chars?: number;
  est_cost_usd?: number; tokens_in?: number; tokens_out?: number;
};

export function attemptLog(env: object | undefined, capability: Capability, feature: Feature,
  lang: string, userId?: string) {
  const request_id = crypto.randomUUID();
  let attempt_no = 0;
  let previous: SpeechProviderName | undefined;
  return async (provider: SpeechProviderName, model: string, result: Result) => {
    const detail = {
      ts: Date.now(), product: "dossierly", feature, capability, lang, provider, model,
      attempt_no: ++attempt_no, fell_back_from: previous, latency_ms: 0, est_cost_usd: 0, ...result, request_id,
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
}
