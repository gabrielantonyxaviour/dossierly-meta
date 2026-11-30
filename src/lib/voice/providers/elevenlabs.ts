import { logicalVoice } from "./chain";
import { describeRole, type EnvLike } from "../../model/roles";
import { scribeBatchModel, transcribeFile } from "../../server/scribe";
import { ElevenAsr } from "../server/asr";
import { speak, ttsSettings } from "../server/tts";
import type { SttProvider, TtsProvider } from "./types";

export function elevenStt(env: EnvLike): SttProvider {
  const cfg = describeRole("asr", env);
  return {
    name: "elevenlabs",
    configured: cfg.provider === "elevenlabs" && cfg.hasKey,
    model: cfg.model,
    batchModel: scribeBatchModel(env),
    transcribe: (clip, f) => transcribeFile(
      { signal: clip.signal, wav: clip.bytes, format: clip.format, lang: clip.lang, keyterms: clip.keyterms },
      { env, fetch: f },
    ),
    live: (options, handlers) => new ElevenAsr(env, options, handlers),
  };
}

export function elevenTts(env: EnvLike): TtsProvider {
  const { apiKey, model, voices, reserve, release } = ttsSettings(env);
  return {
    name: "elevenlabs",
    configured: !!apiKey,
    model,
    stream: ({ text, lang, role, format, signal }) => speak(apiKey, {
      text, lang, voice: role === "agent" ? "dossierly" : role,
      format: format === "mp3" ? "mp3_44100_128" : format,
      signal, model, reserve, release, voices: {
        ...voices, [role === "agent" ? "dossierly" : role]: logicalVoice(env, "elevenlabs", role, lang)
          ?? voices[role === "agent" ? "dossierly" : role],
      },
    }),
  };
}
