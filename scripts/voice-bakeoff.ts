import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { parseChain, type SpeechProviderName } from "../src/lib/voice/providers/chain";
import { supportsLanguage } from "../src/lib/voice/providers/langs";
import { sarvamTtsCost } from "../src/lib/voice/providers/sarvam-cost";
import { clipCost, ttsCost } from "../src/lib/voice/providers/prices";
import { pcm16Wav } from "../src/lib/voice/wav";
import { csvRow, wordErrors } from "./voice-bakeoff/measure";
import { adapters } from "./voice-bakeoff/providers";
import { readReference } from "./voice-bakeoff/reference";
import { liveTranscript, nodeFetch } from "./voice-bakeoff/socket";
import lines from "./voice-bakeoff/lines.json";

const langs = ["en", "pl", "uk", "hi", "ta"] as const;
const corpus = z.record(z.enum(langs), z.array(z.string().min(1).max(200)).length(3)).parse(lines);
const columns = ["provider", "lang", "lane", "model", "audio", "first_audio_ms", "errors", "words",
  "wer", "est_usd", "reserved_usd", "status"];

function failure(error: unknown, code: string) {
  const status = z.object({ status: z.number().int() }).safeParse(error).data?.status;
  const reason = code || (status ? "http_" + status : "");
  if (/^(http_(401|402|403|429)|credit_balance_exhausted|insufficient_quota|invalid_api_key)$/.test(reason)) {
    return "refused_" + reason;
  }
  return reason || (error instanceof DOMException && /Timeout|Abort/.test(error.name) ? "timeout" : "failed");
}

export async function runBakeoff() {
  const out = resolve(homedir(), "Documents/hackathons/dossierly-voice-samples-30nov");
  const csv = resolve(out, "results-chain.csv");
  const stt = parseChain(process.env, "stt").names;
  const tts = parseChain(process.env, "tts").names;
  const references = new Map<string, Buffer>();
  for (const lang of langs) references.set(lang, await readReference(out, lang));
  await mkdir(out, { recursive: true });
  // Exclusive creation prevents a second paid run, including after a crash.
  await writeFile(csv, csvRow(columns), { flag: "wx" });
  const original = globalThis.fetch;
  let code = "";
  const f = nodeFetch(original, value => { code = value; });
  globalThis.fetch = (input, init) => f(String(input), init);

  let reserved = 0;
  const reserve = (usd: number) => {
    if (!Number.isFinite(usd) || usd <= 0 || reserved + usd > 0.5) return false;
    reserved += usd;
    return true;
  };
  const refused = new Map<string, string>();
  try {
    for (const name of new Set([...tts, ...stt])) {
      for (const lang of langs) {
        const text = corpus[lang][0];
        const pcm = references.get(lang)!;
        const seconds = pcm.length / 32000;
        const chars = Array.from(text).length;
        let usage: number | undefined;
        const provider = adapters(name, usd => { usage = usd; }, value => { code = value; });
        for (const lane of ["tts", "clip", "live"] as const) {
          if (!(lane === "tts" ? tts : stt).includes(name)) continue;
          code = "";
          const adapter = lane === "tts" ? provider.tts : provider.stt;
          const cap = lane === "tts" ? "tts" : "stt";
          const model = lane === "clip" ? provider.stt.batchModel : adapter.model;
          const slot = name + "/" + lane;
          const row = [name, lang, lane, model];
          let audio = "";
          let first: number | "" = "";
          let errors: number | "" = "";
          let words: number | "" = "";
          let wer = "";
          let usd: number | undefined;
          let hold = 0;
          let status = "";
          if (!adapter.configured) status = "not_configured";
          else if (!supportsLanguage(name, lang, cap)) status = "unsupported_language";
          else if (refused.has(slot)) status = "skipped_" + refused.get(slot);
          else {
            // Both token-priced readers get at most 512 output tokens per line.
            const cost = lane === "tts" ? ttsReservation(name, chars)
              : clipCost(name, Math.ceil(seconds) + (lane === "live" ? 16 : 1), lane === "live");
            if (!reserve(cost)) status = "budget_cap";
            else {
              hold = cost;
              const start = performance.now();
              try {
                if (lane === "tts") {
                  const chunks: Uint8Array[] = [];
                  const mark = () => { if (first === "") first = Math.round(performance.now() - start); };
                  for await (const chunk of provider.tts.stream({
                    text, lang, role: lang === "pl" ? "official" : "agent", format: "pcm_16000",
                    signal: AbortSignal.timeout(15_000), onFirstAudio: mark, onUsage: value => { usage = value; },
                  })) {
                    if (chunk.length) { mark(); chunks.push(chunk); }
                  }
                  if (!chunks.length) throw new Error("Empty audio");
                  audio = lang + "/" + name + "-chain.wav";
                  await mkdir(resolve(out, lang), { recursive: true });
                  await writeFile(resolve(out, audio), new Uint8Array(pcm16Wav(Buffer.concat(chunks))), { flag: "wx" });
                  usd = usage ?? (name === "elevenlabs" ? cost : ttsCost(name,
                    { text, lang, role: "agent", format: "pcm_16000" }, chunks.reduce((n, c) => n + c.length, 0)));
                } else {
                  audio = lang + "/openai-1.mp3";
                  const result: { text: string; costUsd?: number } = lane === "live"
                    ? { text: await liveTranscript(provider.stt, pcm, lang) }
                    : await provider.stt.transcribe({ bytes: new Uint8Array(pcm16Wav(pcm)), format: "wav",
                      lang, signal: AbortSignal.timeout(15_000) });
                  const heard = result.text;
                  ({ errors, words } = wordErrors(text, heard, lang));
                  wer = (errors / words).toFixed(5);
                  const estimate = clipCost(name, seconds + (lane === "live" ? 1 : 0), lane === "live");
                  usd = result.costUsd ?? estimate;
                }
                status = "ok";
              } catch (e) {
                status = failure(e, code);
                if (status.startsWith("refused_")) refused.set(slot, status);
                if (lane === "tts") usd = usage;
              }
            }
          }
          if (!hold || status.startsWith("refused_")) usd ??= 0;
          await appendFile(csv, csvRow([...row, audio, first, errors, words, wer, usd?.toFixed(7) ?? "",
            hold.toFixed(7), status]));
        }
      }
    }
  } finally { globalThis.fetch = original; }
}

function ttsReservation(name: SpeechProviderName, chars: number) {
  if (name === "sarvam") return sarvamTtsCost(chars);
  // Eleven v4 Turbo PAYG $0.04/1k chars; https://elevenlabs.io/pricing/api (2026-11-30).
  if (name === "elevenlabs") return chars * 0.04 / 1000;
  // Reserve 512 tokens at the highest modality rate and 2k tokens of isolated input.
  return name === "openai" ? (512 * 20 + 2000 * 0.60) / 1e6 : (512 * 12 + 2000) / 1e6;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runBakeoff().catch(() => {
    console.error("Voice comparison stopped. Check the reference audio, output permissions and existing results.");
    process.exitCode = 1;
  });
}
