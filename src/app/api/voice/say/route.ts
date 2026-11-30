import { z } from "zod";
import { ModelError } from "@/lib/model/types";
import { AsrStartSchema } from "@/lib/server/asr";
import { getEnv } from "@/lib/server/env";
import { ApiError, errorResponse, jsonError } from "@/lib/server/http";
import { recordLedger } from "@/lib/server/ledger";
import { rateLimit } from "@/lib/server/ratelimit";
import { boundedJson, sameOrigin } from "@/lib/server/request";
import { requireUser } from "@/lib/server/session";
import { getTtsProvider } from "@/lib/voice/providers";
import { collectAudio, TtsError } from "@/lib/voice/server/tts";
import { TtsCapError } from "@/lib/voice/server/tts-budget";
import { pcm16Wav } from "@/lib/voice/wav";

export const dynamic = "force-dynamic";

const Body = z.object({
  text: z.string().min(1).max(200).refine((s) => s.trim().length > 0),
  lang: AsrStartSchema.shape.lang,
}).strict();

export async function POST(req: Request): Promise<Response> {
  try {
    const { accountId } = await requireUser(req);
    const env = getEnv();
    sameOrigin(req, env);
    const { text, lang } = await boundedJson(req, Body);
    const limit = await rateLimit(env, accountId, "voice-say", 20, 60);
    if (!limit.ok) {
      return jsonError(429, "Too many requests. Try again shortly.", "rate_limited", {
        "retry-after": String(limit.retryAfterSec),
      });
    }
    const tts = getTtsProvider(env);
    if (!tts.configured) throw new ApiError(503, "Speech output is not configured", "tts_unconfigured");
    // Each provider reserves the characters before making a synthesis request.
    const audio = await collectAudio(tts.stream({
      text, lang, role: "agent", format: "pcm_16000", userId: accountId, signal: req.signal,
    }));
    if (!audio.length || audio.length % 2) throw new ApiError(502, "Speech output failed", "tts");
    await recordLedger(env, {
      userId: accountId, kind: "model", what: tts.model, action: "allowed", bytes: audio.length,
      detail: { task: "voice-say", provider: tts.name, lang, characters: text.length },
    });
    return new Response(pcm16Wav(audio), {
      headers: { "content-type": "audio/wav", "cache-control": "private, no-store" },
    });
  } catch (e) {
    if (e instanceof TtsCapError || e instanceof ModelError || e instanceof TtsError) {
      return jsonError(e.status, e.message, e.code);
    }
    return errorResponse(e);
  }
}
