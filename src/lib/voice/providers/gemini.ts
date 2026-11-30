import { rejectionFields, responseFailure, upstreamError } from "./http-failure";
import { logicalVoice } from "./chain";
import { z } from "zod";
import { GEMINI_STT_USD_PER_M, geminiTtsPrices } from "../../config";
import { ModelError } from "../../model/types";
import type { EnvLike } from "../../model/roles";
import { sseData } from "../../model/net";
import { assertVoiceAllowed, primeVoiceBudget } from "../server/meter";
import { SpeechPcm } from "./openai-audio";
import {
  encodeGeminiAudio, GEMINI_HOST, geminiFailure, geminiHints, geminiModel, geminiSetting,
} from "./gemini-config";
import { GeminiLive } from "./gemini-live";
import type { FetchLike, SttProvider, TtsProvider } from "./types";

const usageMetadata = z.object({
  promptTokenCount: z.number().int().nonnegative(), candidatesTokenCount: z.number().int().nonnegative().optional(),
});
const transcript = z.object({
  usageMetadata: usageMetadata.optional(),
  candidates: z.array(z.object({ content: z.object({ parts: z.array(z.object({
    audioTranscription: z.object({ text: z.string(), languageCode: z.string().optional() }).optional(),
  })) }) })).min(1),
});

const speechEvent = z.object({
  usageMetadata: usageMetadata.optional(),
  error: rejectionFields.extend({ code: z.number() }).optional(),
  candidates: z.array(z.object({
    finishReason: z.string().optional(),
    content: z.object({ parts: z.array(z.object({
      inlineData: z.object({ data: z.string(), mimeType: z.string() }).optional(),
    })) }).optional(),
  })).optional(),
});

function tokenCost(usage: z.infer<typeof usageMetadata> | undefined, price: { input: number; output: number }) {
  if (!usage || usage.candidatesTokenCount === undefined) return undefined;
  return (usage.promptTokenCount * price.input + usage.candidatesTokenCount * price.output) / 1e6;
}

function readSpeechEvent(message: string) {
  try {
    return speechEvent.parse(JSON.parse(message));
  } catch {
    throw geminiFailure(502);
  }
}

async function generate(
  env: EnvLike, f: FetchLike, model: string, stream: boolean, part: object, generationConfig: object,
  signal?: AbortSignal,
) {
  const key = geminiSetting(env, "GEMINI_API_KEY");
  if (!key) throw new ModelError("Speech service is not configured", "no_key", 503);
  await primeVoiceBudget(env);
  assertVoiceAllowed(env);
  const method = stream ? "streamGenerateContent?alt=sse" : "generateContent";
  const res = await f(`${GEMINI_HOST}/v1beta/models/${model}:${method}`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, signal,
    body: JSON.stringify({ contents: [{ role: "user", parts: [part] }], generationConfig }),
  });
  if (!res.ok) {
    throw await upstreamError(res, geminiFailure(res.status));
  }
  return res;
}

export function geminiStt(env: EnvLike, f: FetchLike = fetch): SttProvider {
  const model = geminiModel(env, "GEMINI_STT_LIVE_MODEL");
  const batchModel = geminiModel(env, "GEMINI_STT_MODEL");
  return {
    name: "gemini", configured: !!geminiSetting(env, "GEMINI_API_KEY"), model, batchModel,
    async transcribe(clip, request = f) {
      if (!clip.bytes.length || clip.bytes.length > 15_000_000) {
        throw new ModelError("Invalid audio file size", "bad_request", 400);
      }
      const response = await generate(env, request, batchModel, false, {
        inlineData: {
          mimeType: clip.format === "wav" ? "audio/wav" : "audio/mp3", data: encodeGeminiAudio(clip.bytes),
        },
      }, { audioTranscriptionConfig: geminiHints(clip.lang ? [clip.lang] : [], clip.keyterms ?? []) }, clip.signal);
      const result = transcript.safeParse(await response.json().catch(() => null));
      const parts = result.data?.candidates[0].content.parts.flatMap(part => part.audioTranscription ?? []);
      if (!parts?.length) throw new ModelError("Invalid speech service response", "invalid_output", 502);
      const costUsd = tokenCost(result.data?.usageMetadata, GEMINI_STT_USD_PER_M);
      return {
        ...(costUsd !== undefined && { costUsd, tokens: { tokensIn: result.data?.usageMetadata?.promptTokenCount,
          tokensOut: result.data?.usageMetadata?.candidatesTokenCount } }),
        text: parts.map(p => p.text).join(" ").trim(), language: parts[0].languageCode ?? null, model: batchModel,
      };
    },
    live: (options, handlers) => new GeminiLive(env, model, options, handlers, f),
  };
}

export function geminiTts(env: EnvLike, f: FetchLike = fetch, maxOutputTokens?: number): TtsProvider {
  const model = geminiModel(env, "GEMINI_TTS_MODEL");
  return {
    name: "gemini", model, configured: !!geminiSetting(env, "GEMINI_API_KEY"),
    async *stream(input) {
      if (input.format === "mp3") throw new ModelError("Use PCM for this voice", "bad_request", 400);
      const official = input.role === "official";
      const voice = logicalVoice(env, "gemini", input.role, input.lang)
        || geminiSetting(env, official ? "GEMINI_VOICE_OFFICIAL" : "GEMINI_VOICE_AGENT")
        || (official ? "Charon" : "Kore");
      const controller = new AbortController();
      const signal = input.signal ? AbortSignal.any([controller.signal, input.signal]) : controller.signal;
      try {
        const response = await generate(env, f, model, true, { text: input.text }, {
          ...(maxOutputTokens && { maxOutputTokens }),
          responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { voice } },
          responseFormat: { audio: { mimeType: "AUDIO_L16", sampleRate: 24000 } },
        }, signal);
        const pcm = new SpeechPcm(input.format);
        let emitted = false;
        let completed = false;
        for await (const message of sseData(response)) {
          const event = readSpeechEvent(message);
          if (event.error) {
            throw Object.assign(geminiFailure(event.error.code), { failure: responseFailure(event.error.code, event) });
          }
          const costUsd = tokenCost(event.usageMetadata, geminiTtsPrices());
          if (costUsd !== undefined) input.onUsage?.(costUsd, {
            tokensIn: event.usageMetadata?.promptTokenCount, tokensOut: event.usageMetadata?.candidatesTokenCount,
          });
          const candidate = event.candidates?.[0];
          if (candidate?.finishReason && candidate.finishReason !== "STOP") throw geminiFailure(502);
          completed ||= candidate?.finishReason === "STOP";
          for (const { inlineData } of candidate?.content?.parts ?? []) {
            if (!inlineData?.data) continue;
            if (!/^audio\/(?:l16|pcm)(?:;|$)/i.test(inlineData.mimeType)) throw geminiFailure(502);
            const bytes = Uint8Array.from(atob(inlineData.data), char => char.charCodeAt(0));
            if (!emitted && bytes.length) input.onFirstAudio?.();
            const chunk = pcm.push(bytes);
            if (chunk.length) {
              emitted = true;
              yield chunk;
            }
          }
        }
        if (!completed) throw geminiFailure(502);
        if (!emitted) throw Object.assign(geminiFailure(502), { failure: "empty" });
      } finally {
        controller.abort();
      }
    },
  };
}
