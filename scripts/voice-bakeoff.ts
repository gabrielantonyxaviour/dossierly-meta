import { appendFile, mkdir, readFile, rename, rmdir, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { z } from "zod";
import {
  OPENAI_STT_LIVE_USD_PER_MINUTE, OPENAI_STT_USD_PER_MINUTE,
  OPENAI_TTS_AUDIO_OUT_USD_PER_M, OPENAI_TTS_TEXT_IN_USD_PER_M,
} from "../src/lib/config";
import { openaiStt } from "../src/lib/voice/providers/openai-stt";
import { openaiTts } from "../src/lib/voice/providers/openai-tts";
import { collectAudio } from "../src/lib/voice/server/tts";
import { pcm16Wav } from "../src/lib/voice/wav";
import { csvRow, wordErrors } from "./voice-bakeoff/measure";
import { liveTranscript, openSocket } from "./voice-bakeoff/socket";
import lines from "./voice-bakeoff/lines.json";

const langs = ["en", "pl", "uk", "hi", "ta"] as const;
const corpus = z.record(z.enum(langs), z.array(z.string().min(1).max(200)).length(3)).parse(lines);
const out = resolve(homedir(), "Documents/hackathons/dossierly-voice-samples-30nov");
const csv = resolve(out, "results-new.csv");
const env = {
  OPENAI_API_KEY: process.env.OPENAI_API_KEY, VOICE_STT_PROVIDER: "openai", VOICE_TTS_PROVIDER: "openai",
};
const maxOutputTokens = 512;
let reserved = 0;
let estimatedUsd = 0;

function reserve(usd: number) {
  if (!Number.isFinite(usd) || usd <= 0 || reserved + usd > 1) throw new Error("US$1 run cap reached");
  reserved += usd; // Keep even failed requests charged at their upper bound for the lifetime of the run.
}

const columns = ["lang", "line", "reference", "clip", "tts_model", "tts_first_byte_ms", "attempts",
  "guard_passes", "final_guard_pass", "tts_usd", "seconds", "stt_model", "transcript", "errors", "words",
  "wer", "stt_usd", "status", "guard_pass_rate"];
type Summary = {
  latency: number[]; attempts: number; passes: number; ttsUsd: number;
  scores: Map<string, { errors: number; words: number; usd: number }>;
};
const summaries = new Map<string, Summary>();
function totals(lang: string) {
  const summary: Summary = summaries.get(lang) ?? { latency: [], attempts: 0, passes: 0, ttsUsd: 0, scores: new Map() };
  summaries.set(lang, summary);
  return summary;
}

async function writeSummaries() {
  const stt = openaiStt(env);
  const tts = openaiTts(env);
  for (const lang of langs) {
    const s = totals(lang);
    const mean = s.latency.length ? Math.round(s.latency.reduce((a, b) => a + b, 0) / s.latency.length) : "";
    for (const model of [stt.batchModel, stt.model]) {
      const score = s.scores.get(model);
      await appendFile(csv, csvRow([lang, "summary", "", "", tts.model, mean, s.attempts, s.passes, "",
        s.ttsUsd.toFixed(7), "", model, "", score?.errors ?? "", score?.words ?? "",
        score ? (score.errors / score.words).toFixed(6) : "", score?.usd.toFixed(7) ?? "",
        score ? "measured" : "unmeasured", s.attempts ? s.passes / s.attempts : ""]));
    }
  }
}

async function sample(lang: string, index: number, text: string) {
  const summary = totals(lang);
  let serviceCode = "";
  let attempts = 0;
  let passes = 0;
  let matched = false;
  let ttfb: number | null = null;
  let ttsUsd = 0;
  const tts = openaiTts(env, {
    maxOutputTokens,
    openSocket: (url, headers, signal) => openSocket(url, headers, signal, code => { serviceCode = code; }),
    // 512 output tokens at the highest modality price plus 2000 text tokens (one isolated reader line).
    onBeforeAttempt() {
      reserve((maxOutputTokens * OPENAI_TTS_AUDIO_OUT_USD_PER_M + 2000 * OPENAI_TTS_TEXT_IN_USD_PER_M) / 1e6);
    },
    onAttempt(result) {
      if (ttfb === null && result.firstByteMs !== null) summary.latency.push(result.firstByteMs);
      summary.attempts++;
      summary.passes += Number(result.matched);
      summary.ttsUsd += result.costUsd;
      attempts++;
      if (result.matched) passes++;
      matched = result.matched;
      ttfb ??= result.firstByteMs;
      ttsUsd += result.costUsd;
      estimatedUsd += result.costUsd;
    },
  });
  const guardRate = () => attempts ? passes / attempts : "";
  const base = () => [lang, index, text, filename, tts.model, ttfb ?? "", attempts, passes,
    attempts ? Number(matched) : "", ttsUsd.toFixed(7)];
  let filename = "";
  let pcm: Buffer;
  try {
    pcm = Buffer.from(await collectAudio(tts.stream({
      text, lang, role: lang === "pl" ? "official" : "agent", format: "pcm_16000", signal: AbortSignal.timeout(90_000),
    })));
  } catch (error) {
    const failure = [...base(), "", "", "", "", "", "", "", serviceCode || "tts_failed", guardRate()];
    await appendFile(csv, csvRow(failure));
    // Stop on a transport/configuration failure. Only content-specific refusals can improve on the next line.
    if (!(error instanceof Error && "code" in error && error.code === "tts_drift")) throw error;
    return;
  }
  const seconds = pcm.length / 32_000;
  const bytes = new Uint8Array(pcm16Wav(pcm));
  filename = lang + "/openai-new-" + index + ".wav";
  await writeFile(resolve(out, filename), bytes, { flag: "wx" });
  const stt = openaiStt(env);
  for (const live of [false, true]) {
    const model = live ? stt.model : stt.batchModel;
    const billedSeconds = seconds + (live ? 0.5 : 0);
    const rate = live ? OPENAI_STT_LIVE_USD_PER_MINUTE : OPENAI_STT_USD_PER_MINUTE;
    reserve(Math.ceil(billedSeconds / 60) * rate);
    let transcript: string;
    try {
      transcript = live ? await liveTranscript(env, pcm, lang)
        : (await stt.transcribe({ bytes, format: "wav", lang }, (url, init) =>
          fetch(url, { ...init, signal: AbortSignal.timeout(45_000) }))).text;
    } catch {
      await appendFile(csv, csvRow([...base(), seconds, model, "", "", "", "", "", "stt_failed", guardRate()]));
      continue;
    }
    const { errors, words } = wordErrors(text, transcript, lang);
    const cost = billedSeconds * rate / 60;
    estimatedUsd += cost;
    const score = summary.scores.get(model) ?? { errors: 0, words: 0, usd: 0 };
    score.errors += errors;
    score.words += words;
    score.usd += cost;
    summary.scores.set(model, score);
    await appendFile(csv, csvRow([...base(), seconds, model, transcript, errors, words,
      (errors / words).toFixed(6), cost.toFixed(7), "ok", passes / attempts]));
  }
  console.info(lang, index, "measured");
}

async function startCsv() {
  try {
    await writeFile(csv, csvRow(columns), { flag: "wx" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    // A refused handshake has no generated clips or usage. Preserve its evidence before retrying.
    const rows = (await readFile(csv, "utf8")).trimEnd().split("\n").slice(1);
    const refused = rows.filter(row => !/^"[a-z]+","summary",/.test(row));
    if (refused.length !== 1 || !refused[0].endsWith(',"credit_balance_exhausted",""')) {
      throw new Error("The samples directory already contains a run with results");
    }
    await rename(csv, resolve(out, "results-new-unfunded-" + Date.now() + ".csv"));
    await writeFile(csv, csvRow(columns), { flag: "wx" });
  }
}

export async function runBakeoff() {
  if (!env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is missing");
  await mkdir(out, { recursive: true });
  const lock = resolve(out, ".new-voice-run");
  await mkdir(lock);
  try {
    await startCsv();
    summaries.clear();
    reserved = estimatedUsd = 0;
    await measureCorpus();
  } finally {
    await rmdir(lock);
  }
}

async function measureCorpus() {
  try {
    for (const lang of langs) {
      await mkdir(resolve(out, lang), { recursive: true });
      for (const [i, text] of corpus[lang].entries()) await sample(lang, i + 1, text);
    }
  } finally {
    await writeSummaries();
    console.info("List-price estimate US$" + estimatedUsd.toFixed(6) + ", reserved ceiling US$" + reserved.toFixed(6));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runBakeoff().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Voice comparison failed");
    process.exitCode = 1;
  });
}
