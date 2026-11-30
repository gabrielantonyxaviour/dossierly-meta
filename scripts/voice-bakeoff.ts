import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import {
  ASR_USD_PER_HOUR, OPENAI_STT_USD_PER_MINUTE, OPENAI_TTS_USD_PER_MINUTE,
} from "../src/lib/config";
import { getSttProvider, getTtsProvider } from "../src/lib/voice/providers";
import { csvRow, mp3Seconds, wordErrorRate } from "./voice-bakeoff/measure";
import lines from "./voice-bakeoff/lines.json";

const languages = ["en", "hi", "uk", "ta", "pl"] as const;
const providers = ["elevenlabs", "openai"] as const;
type Provider = typeof providers[number];
const lineList = z.array(z.string().trim().min(1).max(200)).length(3);
const samples = z.record(z.enum(languages), lineList).parse(lines);
const out = resolve("scripts/voice-bakeoff/out");
const csv = resolve(out, "results.csv");
const capUsd = 3;

// UNVERIFIED list price for Turbo, https://elevenlabs.io/pricing/api . Individual plans can vary.
const elevenTtsPerThousandChars = 0.04;
const ttsCost = (p: Provider, text: string, seconds: number) => p === "elevenlabs"
  ? text.length / 1000 * elevenTtsPerThousandChars
  : seconds / 60 * OPENAI_TTS_USD_PER_MINUTE;
const sttCost = (p: Provider, seconds: number) => p === "elevenlabs"
  ? seconds / 3600 * ASR_USD_PER_HOUR
  : seconds / 60 * OPENAI_STT_USD_PER_MINUTE;

// At the minimum legal layer III bitrate (8 kbit/s), one kilobyte is at most one second.
// Reserve the full 6 minutes for each OpenAI synthesis, even if the finished clip is much shorter.
const maxSeconds = 360;
const maxBytes = maxSeconds * 1000;
const ttsReservation = (p: Provider, text: string) => p === "elevenlabs"
  ? ttsCost(p, text, 0) * 5
  : ttsCost(p, text, maxSeconds) + 0.002; // also covers 2000 input tokens
const sttReservation = (p: Provider, seconds: number) =>
  sttCost(p, Math.ceil(seconds / 60) * 60) + (p === "openai" ? 0.02 : 0);

let reserved = 0;
function reserve(usd: number) {
  if (!Number.isFinite(usd) || usd < 0 || reserved + usd > capUsd) {
    throw new Error("The next request would exceed the US$3 run budget.");
  }
  reserved += usd; // Never refund a reservation or retry a paid request.
}

function providerEnv(p: Provider) {
  return {
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY,
    VOICE_STT_PROVIDER: p,
    VOICE_TTS_PROVIDER: p,
  };
}

async function synthesise(text: string, lang: string, p: Provider) {
  const tts = getTtsProvider(providerEnv(p));
  const controller = new AbortController();
  const role = lang === "pl" ? "official" : "agent";
  const chunks: Uint8Array[] = [];
  let size = 0;
  let firstByte: number | undefined;
  reserve(ttsReservation(p, text));
  const start = performance.now();
  try {
    for await (const chunk of tts.stream({ text, lang, role, format: "mp3", signal: controller.signal })) {
      if (!chunk.length) continue;
      firstByte ??= performance.now() - start;
      size += chunk.length;
      if (size > maxBytes) throw new Error("Generated audio exceeded the reserved clip size.");
      chunks.push(chunk);
    }
  } finally {
    controller.abort();
  }
  const bytes = Buffer.concat(chunks, size);
  const seconds = mp3Seconds(bytes);
  if (seconds > maxSeconds || firstByte === undefined) throw new Error("Unexpected generated clip length.");
  return { bytes, seconds, ttfbMs: Math.round(firstByte), model: tts.model, usd: ttsCost(p, text, seconds) };
}

async function transcribe(bytes: Buffer, seconds: number, lang: string, p: Provider) {
  const stt = getSttProvider(providerEnv(p));
  let firstByte: number | undefined;
  reserve(sttReservation(p, seconds));
  const start = performance.now();
  const result = await stt.transcribe({ bytes, lang, format: "mp3" }, async (url, init) => {
    const response = await fetch(url, init);
    if (!response.body) return response;
    const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        if (chunk.length) firstByte ??= performance.now() - start;
        controller.enqueue(chunk);
      },
    }));
    return new Response(body, { status: response.status, headers: response.headers });
  });
  if (firstByte === undefined) throw new Error("The transcription service returned an empty response.");
  return { ...result, ttfbMs: Math.round(firstByte), usd: sttCost(p, seconds) };
}

async function main() {
  let estimate = 0;
  for (const texts of Object.values(samples)) {
    for (const text of texts) {
      const seconds = Math.max(2, text.trim().split(/\s+/u).length / 2);
      const stt = providers.reduce((sum, p) => sum + sttCost(p, seconds), 0);
      for (const p of providers) estimate += ttsCost(p, text, seconds) + stt;
    }
  }
  console.info(`Estimated US$${estimate.toFixed(2)} for 30 syntheses and 60 transcriptions. Run cap US$3.`);
  if (!process.argv.slice(2).includes("--yes-spend")) throw new Error("Pass --yes-spend to make paid requests.");
  if (estimate > capUsd) throw new Error("Projected cost exceeds US$3.");
  for (const p of providers) {
    const env = providerEnv(p);
    if (!getSttProvider(env).configured || !getTtsProvider(env).configured) throw new Error(`Missing key for ${p}.`);
  }
  // Keep previous and partial runs intact, and exclude concurrent runs writing to the same CSV.
  try {
    await mkdir(out);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error(`Move the previous run aside: ${out}`);
    throw error;
  }
  await writeFile(csv, csvRow([
    "lang", "line", "reference", "clip", "tts_provider", "tts_model", "tts_ttfb_ms", "tts_est_usd_per_clip",
    "seconds", "stt_provider", "stt_model", "stt_ttfb_ms", "stt_est_usd_per_request", "transcript", "wer",
  ]));
  let estimatedSpent = 0;
  for (const lang of languages) {
    await mkdir(resolve(out, lang));
    for (const [i, text] of samples[lang].entries()) {
      for (const p of providers) {
        // A provider that refuses (an unpaid account, a missing voice) is recorded and skipped; the other still runs.
        let clip: Awaited<ReturnType<typeof synthesise>>;
        try { clip = await synthesise(text, lang, p); } catch (e) {
          await appendFile(csv, csvRow([lang, i + 1, text, "", p, "", "", "", "", "", "", "", "",
            `TTS FAILED: ${e instanceof Error ? e.message : "error"}`, ""]));
          continue;
        }
        const filename = `${lang}/${p}-${i + 1}.mp3`;
        await writeFile(resolve(out, filename), clip.bytes);
        estimatedSpent += clip.usd;
        for (const recognizer of providers) {
          let stt: Awaited<ReturnType<typeof transcribe>>;
          try { stt = await transcribe(clip.bytes, clip.seconds, lang, recognizer); } catch (e) {
            await appendFile(csv, csvRow([lang, i + 1, text, filename, p, clip.model, clip.ttfbMs, "", "", recognizer, "",
              "", "", `STT FAILED: ${e instanceof Error ? e.message : "error"}`, ""]));
            continue;
          }
          estimatedSpent += stt.usd;
          await appendFile(csv, csvRow([
            lang, i + 1, text, filename, p, clip.model, clip.ttfbMs, clip.usd.toFixed(6), clip.seconds.toFixed(3),
            recognizer, stt.model, stt.ttfbMs, stt.usd.toFixed(6), stt.text, wordErrorRate(text, stt.text, lang),
          ]));
        }
      }
    }
  }
  console.info(`Wrote ${csv}. Estimated US$${estimatedSpent.toFixed(4)} across all requests.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Voice comparison failed.");
  process.exitCode = 1;
});
