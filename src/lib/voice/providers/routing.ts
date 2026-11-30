import type { Env } from "../../server/env";
import { recordLedger } from "../../server/ledger";
import { recordRun } from "../../server/runs";
import type { SpeechProviderName } from "./chain";
export { providerStatus, skipReason } from "./selection";
export { resetVoiceBreakers } from "./cooldown";

type Provider = { name: SpeechProviderName; model: string };
type EnvLike = object | undefined;
function hasDb(env: EnvLike): env is Env { return !!(env as Partial<Env> | undefined)?.DB; }

export async function recordServed(
  env: EnvLike, kind: "live_stt" | "stt" | "tts", p: Provider, userId?: string, ms = 0, costUsd = 0, bytes?: number,
) {
  if (!hasDb(env)) return;
  await Promise.all([
    recordLedger(env, {
      userId: userId ?? null, kind: "model", what: p.model, action: "allowed", bytes,
      detail: { task: kind, provider: p.name },
    }),
    // OpenAI's reader and live socket record billed usage (including partial or discarded responses) themselves.
    (p.name !== "openai" || kind === "stt") && recordRun(env, userId ?? null, {
      provider: p.name, model: p.model, ms, tokensIn: 0, tokensOut: 0, cachedTokens: 0, costUsd, ranOn: "cloud",
    }, kind),
  ]).catch(() => undefined);
}
