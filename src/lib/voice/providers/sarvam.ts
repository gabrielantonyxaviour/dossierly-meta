import { upstreamError } from "./http-failure";
import { logicalVoice } from "./chain";
import { z } from "zod";
import { resolveRole, type EnvLike } from "../../model/roles";
import { ModelError } from "../../model/types";
import { assertVoiceAllowed, primeVoiceBudget } from "../server/meter";
import { sarvamLanguage } from "./langs";
import { SarvamLive } from "./sarvam-live";
import type { FetchLike, SttProvider, TtsProvider } from "./types";

const emptyAudio = () => Object.assign(new ModelError("Empty speech response", "invalid_output"), { failure: "empty" });
const response = z.object({ transcript: z.string(), language_code: z.string().nullable() });

export function sarvamStt(env: EnvLike, fetcher: FetchLike = fetch): SttProvider {
  const cfg = resolveRole("asr", env);
  if (cfg.provider !== "sarvam") throw new ModelError("Speech provider mismatch", "provider_blocked", 403);
  return {
    name: "sarvam", configured: !!cfg.apiKey, model: cfg.model, batchModel: cfg.model,
    live: (opts, handlers) => new SarvamLive(env, cfg, opts, handlers, fetcher),
    async transcribe(clip, f = fetcher) {
      if (!cfg.apiKey) throw new ModelError("Speech service is not configured", "no_key", 503);
      await primeVoiceBudget(env);
      assertVoiceAllowed(env);
      const form = new FormData();
      const mime = clip.format === "wav" ? "audio/wav" : "audio/mpeg";
      form.set("file", new Blob([new Uint8Array(clip.bytes).buffer], { type: mime }), "clip." + clip.format);
      form.set("model", cfg.model);
      form.set("mode", "verbatim");
      if (clip.lang) form.set("language_code", sarvamLanguage(clip.lang));
      if (clip.keyterms?.length) form.set("keyterms", JSON.stringify(clip.keyterms.filter(k => k.length <= 64)
        .slice(0, 50)));
      const res = await f(cfg.baseUrl + "/speech-to-text", {
        method: "POST", headers: { "api-subscription-key": cfg.apiKey }, body: form, signal: clip.signal,
      });
      await checkResponse(res);
      const result = response.safeParse(await res.json().catch(() => null));
      if (!result.success) throw new ModelError("Invalid transcription response", "invalid_output", 502);
      return { text: result.data.transcript.trim(), model: cfg.model, language: result.data.language_code };
    },
  };
}

export async function checkResponse(res: Response) {
  if (res.ok) return;
  const error = new ModelError("Speech service rejected the request", "provider_unavailable", res.status);
  throw await upstreamError(res, error);
}

export function sarvamTts(env: EnvLike, fetcher: FetchLike = fetch): TtsProvider {
  const cfg = resolveRole("tts", env);
  if (cfg.provider !== "sarvam") throw new ModelError("Speech provider mismatch", "provider_blocked", 403);
  return {
    name: "sarvam", model: cfg.model, configured: !!cfg.apiKey,
    async *stream(input) {
      if (!cfg.apiKey) throw new ModelError("Speech service is not configured", "no_key", 503);
      await primeVoiceBudget(env);
      assertVoiceAllowed(env);
      const text = z.string().min(1).max(3500).safeParse(input.text);
      if (!text.success) throw new ModelError("Invalid speech text length", "bad_request", 400);
      const codec = { pcm_16000: "linear16", ulaw_8000: "mulaw", mp3: "mp3" }[input.format];
      const res = await fetcher(cfg.baseUrl + "/text-to-speech/stream", {
        method: "POST", headers: { "Content-Type": "application/json", "api-subscription-key": cfg.apiKey },
        signal: input.signal,
        body: JSON.stringify({
          model: cfg.model, text: text.data, language_code: sarvamLanguage(input.lang),
          speaker: logicalVoice(env, "sarvam", input.role, input.lang) ?? sarvamDefaultVoice(input.role, input.lang),
          output_audio_codec: codec, speech_sample_rate: input.format === "ulaw_8000" ? 8000 : 16000,
        }),
      });
      await checkResponse(res);
      if (!res.body) throw emptyAudio();
      const reader = res.body.getReader();
      let first = true;
      let carry: number | undefined;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value.length) continue;
          if (first) input.onFirstAudio?.();
          first = false;
          if (input.format !== "pcm_16000") {
            yield value;
            continue;
          }
          let chunk = value;
          if (carry !== undefined) {
            chunk = new Uint8Array(value.length + 1);
            chunk[0] = carry;
            chunk.set(value, 1);
          }
          const length = chunk.length - chunk.length % 2;
          carry = chunk[length];
          if (length) yield chunk.subarray(0, length);
        }
        if (carry !== undefined) throw new ModelError("Incomplete PCM sample", "invalid_output", 502);
        if (first) throw emptyAudio();
      } finally {
        await reader.cancel().catch(() => undefined);
      }
    },
  };
}

/*
 * Native bulbul:v4 personas per language. An English persona reading Tamil or Hindi sounds badly wrong (HSE's
 * listening test, 30 Nov 2026). Override per language with VOICE_SARVAM_VOICE_DEFAULT_TA / _HI.
 */
const NATIVE_VOICES: Record<string, string> = { ta: "gokul_ta_narration", hi: "ritu_hi_customer" };

export function sarvamDefaultVoice(role: string, lang: string): string {
  const native = NATIVE_VOICES[lang.toLowerCase().split("-")[0]];
  if (native) return native;
  return role === "official" ? "simran_en_customer" : "shubh_enhi_ads";
}
