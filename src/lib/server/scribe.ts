// ElevenLabs Scribe for recorded audio clips.
import { z } from "zod";
import { voiceIdentifier } from "../voice/providers/chain";
import { upstreamError } from "../voice/providers/http-failure";
import { scribeKeyterms } from "../voice/server/asr";
import { MODEL_ASR_BATCH } from "../config";
import { resolveRole, type EnvLike } from "../model/roles";
import { ModelError } from "../model/types";
import type { FetchLike } from "../model/net";
export type { FetchLike };

const transcript = z.object({ text: z.string(), language_code: z.string().nullable().catch(null).optional() });

const read = (env: EnvLike, k: string): string => {
  const v = (env as Record<string, unknown> | undefined)?.[k];
  return typeof v === "string" ? v.trim() : "";
};

export const scribeBatchModel = (env: EnvLike): string =>
  voiceIdentifier(env, "VOICE_ELEVENLABS_STT_MODEL") || read(env, "MODEL_ASR_BATCH_MODEL") || MODEL_ASR_BATCH;

function scribeSettings(env: EnvLike) {
  const cfg = resolveRole("asr", env);
  if (cfg.provider !== "elevenlabs") {
    throw new ModelError("Direct Scribe access is disabled for this configuration", "model_unavailable", 503);
  }
  if (!cfg.apiKey) throw new ModelError("Speech recognition is not configured", "no_key", 503);
  return cfg;
}

/** Maps an ElevenLabs error status to a ModelError with a user-safe message (the provider body is never passed on). */
function fail(status: number): ModelError {
  if (status === 401 || status === 403) return new ModelError("Speech recognition is offline right now", "no_key", 503);
  if (status === 413) return new ModelError("That recording is too large", "bad_request", 413);
  if (status === 429) return new ModelError("Speech recognition is busy. Try again shortly.", "rate_limited", 429);
  if (status === 402) return new ModelError("Speech recognition is out of quota right now", "rate_limited", 429);
  return new ModelError("The speech service returned an error",
    status >= 500 ? "provider_unavailable" : "bad_request", status >= 500 ? 502 : 400);
}

/** Recorded clips default to 16 kHz WAV. The bake-off supplies MP3. */
export async function transcribeFile(
  args: { wav: Uint8Array; signal?: AbortSignal; format?: "wav" | "mp3"; lang?: string; keyterms?: string[] },
  o: { env?: EnvLike; fetch?: FetchLike } = {},
): Promise<{ text: string; model: string; language: string | null }> {
  const cfg = scribeSettings(o.env);
  const model = scribeBatchModel(o.env);
  const form = new FormData();
  form.append("model_id", model);
  const format = args.format ?? "wav";
  const file = new Blob([args.wav as unknown as ArrayBuffer], { type: format === "mp3" ? "audio/mpeg" : "audio/wav" });
  form.append("file", file, `audio.${format}`);
  if (args.lang) form.append("language_code", args.lang);
  form.append("tag_audio_events", "false");
  for (const k of scribeKeyterms(args.keyterms ?? [])) form.append("keyterms", k);
  const request = o.fetch ?? fetch;
  const res = await request(`${cfg.baseUrl}/v1/speech-to-text`, {
    method: "POST", headers: { "xi-api-key": cfg.apiKey }, body: form, signal: args.signal,
  });
  if (!res.ok) {
    throw await upstreamError(res, fail(res.status));
  }
  const result = transcript.safeParse(await res.json().catch(() => null));
  if (!result.success) throw new ModelError("The speech service returned an error", "model_error", 502);
  return { text: result.data.text.trim(), model, language: result.data.language_code ?? null };
}
