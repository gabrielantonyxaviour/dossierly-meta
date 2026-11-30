import type { SpeechProviderName } from "../providers/chain";
import type { Failure } from "../providers/http-failure";

/** What a person sees when speech recognition fails. */
export const ASR_USER_ERROR = "Speech recognition hit a problem. Tap the mic to try again, or type instead.";
/** Spoken replies failed (provider refused or errored); the call goes on in text. */
export const TTS_USER_ERROR = "Voice replies are paused right now. Answers keep appearing as text.";
/** A turn failed for a reason that is not one of our own model errors. */
export const TURN_USER_ERROR = "That answer didn't come through. Try again, or type instead.";

type StartFailure = { provider: SpeechProviderName; failure_class: Failure };
export function logVoiceFailure(code: "provider_failure" | "stt_stream_start_failed", failures?: StartFailure[]) {
  // eslint-disable-next-line no-console -- Workers observability. Log only provider names and failure classes.
  console.warn(JSON.stringify({ at: "voice", code, failures }));
}

/** Our own errors (ModelError, the daily voice cap) carry plain messages; anything else is a provider detail. */
export function userVoiceError(e: unknown, fallback: string, own: (e: unknown) => boolean): string {
  if (own(e) && e instanceof Error) return e.message;
  logVoiceFailure("provider_failure");
  return fallback;
}
