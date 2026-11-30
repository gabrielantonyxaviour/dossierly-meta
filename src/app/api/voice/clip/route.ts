import { voiceConfig } from "@/lib/voice/providers/override";
import { z } from "zod";
import { TEST_LINES } from "@/lib/voice/clips";
import { logicalVoice, type SpeechProviderName } from "@/lib/voice/providers/chain";
import { getTtsProvider } from "@/lib/voice/providers";
import { collectAudio, TtsError } from "@/lib/voice/server/tts";
import { pcm16Wav } from "@/lib/voice/wav";
import { getEnv } from "@/lib/server/env";
import { ApiError, errorResponse } from "@/lib/server/http";
import { TTS_CAP_MESSAGE, TtsCapError } from "@/lib/voice/server/tts-budget";
import { requireUser } from "@/lib/server/session";
import { sha256Hex } from "@/lib/server/util";

export const dynamic = "force-dynamic";

const Query = z.object({ i: z.coerce.number().int().min(0).max(TEST_LINES.length - 1) });

/** Cache PCM16 in R2; send the player a self-describing WAV. */
export async function GET(req: Request): Promise<Response> {
  try {
    const { userId } = await requireUser(req);
    const { i } = Query.parse(Object.fromEntries(new URL(req.url).searchParams));
    const env = getEnv();
    const { who, text } = TEST_LINES[i];
    const lang = who === "official" ? "pl" : "en";
    const config = (await voiceConfig(env)).env;
    const tts = getTtsProvider(config, "READ", lang);
    const voices = {
      openai: who === "official" ? env.OPENAI_VOICE_OFFICIAL || "cedar" : "ash",
      gemini: who === "official" ? env.GEMINI_VOICE_OFFICIAL || "Charon" : env.GEMINI_VOICE_AGENT || "Kore",
      elevenlabs: who === "official" ? env.ELEVENLABS_OFFICIAL_VOICE_ID ?? "official" : "tester",
      sarvam: who,
    };
    const cacheKey = async (name: SpeechProviderName, model: string) => {
      const hash = await sha256Hex(JSON.stringify([name, model,
        logicalVoice(config, name, who === "official" ? who : "tester", lang) ?? voices[name], who, lang, text]));
      return `voice/clips/${hash.slice(0, 24)}.pcm`;
    };
    let served = tts.preferred(lang);
    const key = await cacheKey(served.name, served.model);
    let bytes: Uint8Array | null = null;
    const hit = await env.BLOBS.get(key).catch(() => null);
    if (hit) bytes = new Uint8Array(await hit.arrayBuffer());
    if (!bytes) {
      if (!tts.configured) throw new ApiError(503, "Speech output is not configured", "tts_unconfigured");
      try {
        const parts = tts.stream({
          text, userId, signal: req.signal, lang, onServed(name, model) { served = { name, model }; },
          role: who === "official" ? "official" : "tester", format: "pcm_16000",
        });
        bytes = await collectAudio(parts);
      } catch (e) {
        if (e instanceof TtsCapError) throw new ApiError(429, TTS_CAP_MESSAGE, "tts_cap");
        if (e instanceof TtsError) throw new ApiError(e.status, e.message, e.code);
        throw e;
      }
      await env.BLOBS.put(await cacheKey(served.name, served.model), bytes).catch(() => undefined);
    }
    return new Response(pcm16Wav(bytes), {
      headers: {
        "content-type": "audio/wav",
        "cache-control": "private, no-cache",
        "x-clip-count": String(TEST_LINES.length),
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}

export { POST, PUT, PATCH, DELETE } from "@/lib/server/get-only";
