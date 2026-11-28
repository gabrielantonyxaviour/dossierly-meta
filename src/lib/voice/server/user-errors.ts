/** What a person sees when speech recognition fails; provider details go to the server log only. */
export const ASR_USER_ERROR = "Speech recognition hit a problem. Tap the mic to try again, or type instead.";
export const ASR_RECONNECTING = "Reconnecting speech recognition…";
/** Spoken replies failed (provider refused or errored); the call goes on in text. */
export const TTS_USER_ERROR = "Voice replies are paused right now. Answers keep appearing as text.";
/** A turn failed for a reason that is not one of our own model errors. */
export const TURN_USER_ERROR = "That answer didn't come through. Try again, or type instead.";

/** Our own errors (ModelError, the daily voice cap) carry plain messages; anything else is a provider detail. */
export function userVoiceError(e: unknown, fallback: string, own: (e: unknown) => boolean): string {
  if (own(e) && e instanceof Error) return e.message;
  logAsrFailure(e instanceof Error ? e.message : e);
  return fallback;
}

/** Server-side log line for a provider failure (Workers logs); never sent to the client. */
export function logAsrFailure(detail: unknown): void {
  // eslint-disable-next-line no-console -- Workers observability is the log sink
  console.warn(JSON.stringify({ at: "voice.asr", detail: String(detail).slice(0, 300) }));
}
