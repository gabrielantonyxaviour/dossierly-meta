import { resolveRole, type EnvLike } from "../../model/roles";
import { ModelError } from "../../model/types";
import { assertVoiceAllowed, bookOpenAiSpeech, primeVoiceBudget } from "../server/meter";
import { releaseTtsChars, reserveTtsChars } from "../server/tts-budget";
import { SpeechPcm } from "./openai-audio";
import { OpenAiRealtime } from "./openai-live";
import type { SpeechInput, SttProvider, TtsProvider } from "./types";

const VOICES = { agent: "marin", official: "cedar", tester: "ash" } as const;

function settings(role: "asr" | "tts", env: EnvLike) {
  const cfg = resolveRole(role, env);
  if (cfg.provider !== "openai") throw new ModelError("Speech provider mismatch", "provider_blocked", 403);
  return cfg;
}

function requireKey(key: string) {
  if (!key) throw new ModelError("Speech service is not configured", "no_key", 503);
}

function responseError(status: number) {
  if (status === 429) return new ModelError("Speech service is busy. Try again shortly.", "rate_limited", 429);
  if (status === 401 || status === 403) return new ModelError("Speech service is offline right now", "no_key", 503);
  return new ModelError("The speech service returned an error", "provider_unavailable", 502);
}

export function openaiStt(env: EnvLike): SttProvider {
  const cfg = settings("asr", env);
  return {
    name: "openai", model: cfg.model, batchModel: cfg.model, configured: !!cfg.apiKey,
    async transcribe(clip, f = fetch) {
      requireKey(cfg.apiKey);
      const form = new FormData();
      form.set("model", cfg.model);
      form.set("response_format", "json");
      if (clip.lang) form.set("language", clip.lang);
      if (clip.keyterms?.length) form.set("prompt", clip.keyterms.join(", "));
      const type = clip.format === "wav" ? "audio/wav" : "audio/mpeg";
      form.set("file", new Blob([new Uint8Array(clip.bytes).buffer], { type }), `audio.${clip.format}`);
      const res = await f(`${cfg.baseUrl}/v1/audio/transcriptions`, {
        method: "POST", headers: { Authorization: `Bearer ${cfg.apiKey}` }, body: form,
      });
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        throw responseError(res.status);
      }
      const result = await res.json().catch(() => null) as { text?: unknown } | null;
      if (typeof result?.text !== "string") {
        throw new ModelError("Invalid speech service response", "model_error", 502);
      }
      return { text: result.text.trim(), model: cfg.model, language: clip.lang ?? null };
    },
    live: (options, handlers, userId) => new OpenAiRealtime(cfg, env, options, handlers, userId),
  };
}

function instructions({ lang, role }: SpeechInput) {
  const tone = role === "official"
    ? "Use a measured, formal voice, like a Polish public official helping someone at a counter."
    : "Use a warm, clear conversational voice. Read dates and deadlines carefully.";
  return `Read the supplied text verbatim in its language (language code: ${lang}). ${tone}`;
}

export function openaiTts(env: EnvLike): TtsProvider {
  const cfg = settings("tts", env);
  return {
    name: "openai", model: cfg.model, configured: !!cfg.apiKey,
    async *stream(input) {
      requireKey(cfg.apiKey);
      await primeVoiceBudget(env);
      assertVoiceAllowed(env);
      await reserveTtsChars(env, input.text.length);
      const started = Date.now();
      const mp3 = input.format === "mp3";
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      let received = 0;
      try {
        const res = await fetch(`${cfg.baseUrl}/v1/audio/speech`, {
          method: "POST",
          headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
          signal: input.signal,
          body: JSON.stringify({
            model: cfg.model, voice: VOICES[input.role], input: input.text, instructions: instructions(input),
            response_format: mp3 ? "mp3" : "pcm", stream_format: "audio",
          }),
        });
        if (!res.ok || !res.body) {
          await res.body?.cancel().catch(() => undefined);
          throw responseError(res.status);
        }
        reader = res.body.getReader();
        const converter = input.format === "mp3" ? null : new SpeechPcm(input.format);
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          received += value.byteLength;
          const chunk = converter ? converter.push(value) : value;
          if (chunk.length) yield chunk;
        }
      } finally {
        if (reader) {
          await reader.cancel().catch(() => undefined);
          reader.releaseLock();
          // MP3 is used only for samples. With no sample count, estimate its duration from the input.
          const seconds = mp3 ? input.text.length / 12 : received / 48000;
          await bookOpenAiSpeech(env, "tts", seconds, input.userId, Date.now() - started);
        } else {
          await releaseTtsChars(env, input.text.length);
        }
      }
    },
  };
}
