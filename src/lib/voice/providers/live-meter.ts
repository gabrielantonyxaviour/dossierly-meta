import type { EnvLike } from "../../model/roles";
import { bookVoiceSpend } from "../server/meter";
import { clipCost } from "./prices";
import { recordServed } from "./routing";
import type { LiveAsr, SttProvider } from "./types";

/** Adapters may bill audio sent before the first transcript, including audio replayed on a later leg. */
export async function settleLiveLeg(
  env: EnvLike, provider: SttProvider, live: LiveAsr, startedAt: number, transcribed: boolean, userId?: string,
): Promise<void> {
  const seconds = live.sentMs / 1000;
  const cost = clipCost(provider.name, seconds, true, env);
  if (provider.name === "gemini" || provider.name === "sarvam") await bookVoiceSpend(env, cost);
  // A provider served the session if it supplied a transcript. Failed upgrades and unconfigured skips did not.
  if (transcribed) await recordServed(env, "live_stt", provider, userId, Date.now() - startedAt, cost);
}
