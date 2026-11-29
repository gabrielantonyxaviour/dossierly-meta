import { z } from "zod";
import { TEST_LINES } from "@/lib/voice/clips";
import { getTtsProvider } from "@/lib/voice/providers";
import { collectAudio } from "@/lib/voice/server/tts";
import { getEnv } from "@/lib/server/env";
import { ApiError, errorResponse } from "@/lib/server/http";
import { TTS_CAP_MESSAGE, TtsCapError } from "@/lib/voice/server/tts-budget";
import { requireUser } from "@/lib/server/session";
import { sha256Hex } from "@/lib/server/util";

export const dynamic = "force-dynamic";

const Query = z.object({ i: z.coerce.number().int().min(0).max(TEST_LINES.length - 1) });

/** One test-kit line as raw PCM16 16 kHz mono (synthetic voice, cached in R2). */
export async function GET(req: Request): Promise<Response> {
  try {
    const { userId } = await requireUser(req);
    const { i } = Query.parse(Object.fromEntries(new URL(req.url).searchParams));
    const env = getEnv();
    const { who, text } = TEST_LINES[i];
    const tts = getTtsProvider(env);
    const version = tts.name === "elevenlabs" ? "v2" : `${tts.name}:${tts.model}:v1`;
    const key = `voice/clips/${(await sha256Hex(`${who}:${version}:${text}`)).slice(0, 24)}.pcm`;
    let bytes: Uint8Array | null = null;
    const hit = await env.BLOBS.get(key).catch(() => null);
    if (hit) bytes = new Uint8Array(await hit.arrayBuffer());
    if (!bytes) {
      if (!tts.configured) throw new ApiError(503, "Speech output is not configured", "tts_unconfigured");
      try {
        const parts = tts.stream({
          text, userId, lang: who === "official" ? "pl" : "en",
          role: who === "official" ? "official" : "tester", format: "pcm_16000",
        });
        bytes = await collectAudio(parts);
      } catch (e) {
        if (e instanceof TtsCapError) throw new ApiError(429, TTS_CAP_MESSAGE, "tts_cap");
        throw e;
      }
      await env.BLOBS.put(key, bytes).catch(() => undefined);
    }
    return new Response(bytes as unknown as BodyInit, {
      headers: {
        "content-type": "audio/L16;rate=16000;channels=1",
        "cache-control": "private, no-cache",
        "x-clip-count": String(TEST_LINES.length),
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}

export { POST, PUT, PATCH, DELETE } from "@/lib/server/get-only";
