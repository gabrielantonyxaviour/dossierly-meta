import { upstreamError } from "../providers/http-failure";
/*
 * ElevenLabs Scribe realtime client for the Workers runtime (scribe_v3_live). It runs server-side inside VoiceDO, so
 * the API key travels in a header and never reaches a browser. Audio in: 16-bit LE mono PCM at 16 kHz as base64
 * `input_audio_chunk` JSON messages, paced ~real time by the caller. The server commits on silence
 * (commit_strategy=vad): `partial_transcript` events are captions and the early turn start, `committed_transcript`
 * is the final. Protocol: https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime
 */
import { z } from "zod";
import { ModelError } from "../../model/types";
import { PcmWindow } from "../providers/pcm-window";
import { resolveRole, type EnvLike } from "../../model/roles";
import { assertVoiceAllowed, bookAsrAudio, primeVoiceBudget } from "./meter";
import { SpeechDetector } from "./vad";

import type { AsrHandlers, AsrOptions, LiveAsr } from "../providers/types";
export type { AsrHandlers, AsrOptions } from "../providers/types";

type WS = WebSocket & { accept?: () => void };

/** Silence that makes ElevenLabs commit a transcript. */
export const VAD_SILENCE_SECS = 0.6;

/** The service takes ISO 639-1 codes, which are the app's codes. Unknown codes fall back to auto-detection. */
export function scribeLanguage(bias: string[]): string | null {
  const primary = bias.map(l => l.trim().toLowerCase().split("-")[0]);
  const codes = [...new Set(primary.filter(l => /^[a-z]{2,3}$/.test(l)))];
  return codes.length === 1 ? codes[0] : null;
}

/** Keyterms: at most 50 characters and 5 words, none of < > { } [ ] \ (ElevenLabs rejects them). */
/** Scribe rejects the whole session for terms over 20 characters. Split longer phrases into words. */
export const KEYTERM_MAX = 20;
export function scribeKeyterms(keywords: string[]): string[] {
  const clean = (k: string) => k.trim().replace(/\s+/g, " ");
  const ok = (k: string) => k.length >= 2 && k.length <= KEYTERM_MAX
    && k.split(" ").length <= 5 && !/[<>{}[\]\\]/.test(k);
  const parts = keywords.map(clean).flatMap((k) => (k.length > KEYTERM_MAX ? k.split(" ") : [k]));
  return [...new Set(parts.filter(ok))].slice(0, 40);
}

export function realtimeUrl(base: string, model: string, opts: AsrOptions): string {
  const q = new URLSearchParams({
    model_id: model, audio_format: "pcm_16000", commit_strategy: "vad",
    vad_silence_threshold_secs: String(VAD_SILENCE_SECS),
  });
  const lang = scribeLanguage(opts.languageBias);
  if (lang) q.set("language_code", lang);
  for (const k of scribeKeyterms(opts.keywords)) q.append("keyterms", k);
  return `${base.replace(/^wss:/, "https:")}/v1/speech-to-text/realtime?${q}`;
}

function toBase64(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Server messages that end the stream (the service closes it) versus warnings that leave it running. */
const FATAL = new Set([
  "auth_error", "quota_exceeded", "unaccepted_terms", "session_time_limit_exceeded", "resource_exhausted",
  "queue_overflow", "transcriber_error",
]);
const SOFT = new Set(["commit_throttled", "insufficient_audio_activity", "warning", "chunk_size_exceeded"]);

const message = z.object({
  message_type: z.string().optional(), type: z.string().optional(), text: z.string().optional(),
});
export class ElevenAsr implements LiveAsr {
  private ws: WS | null = null;
  private closed = false;
  private controller = new AbortController();
  private ready = false;
  private queue = new PcmWindow();
  private handshake?: ReturnType<typeof setTimeout>;
  private vad = new SpeechDetector();
  private started = false;
  private ended = false;
  /** Diagnostics for preview debugging (never includes audio or keys). */
  readonly stats = { sent: 0, dropped: 0, received: 0, last: "" };
  /** Milliseconds of audio handed to the service so far (16 kHz mono 16-bit = 32 bytes per ms). */
  sentMs = 0;

  constructor(private env: EnvLike, private opts: AsrOptions, private h: AsrHandlers) {}

  get state(): string {
    return this.closed ? "closed" : this.ready ? "ready" : this.ws ? "handshaking" : "none";
  }

  get isOpen(): boolean {
    return !!this.ws && !this.closed;
  }

  async connect(): Promise<void> {
    const cfg = resolveRole("asr", this.env);
    if (cfg.provider !== "elevenlabs" || !cfg.apiKey) throw new Error("Speech recognition is not configured");
    await primeVoiceBudget(this.env);
    assertVoiceAllowed(this.env);
    if (this.closed) return;
    this.ready = false;
    this.queue.clear();
    this.sentMs = 0;
    this.vad.reset();
    this.started = this.ended = false;
    const res = await fetch(realtimeUrl(cfg.baseUrl, cfg.model, this.opts), {
      headers: { Upgrade: "websocket", "xi-api-key": cfg.apiKey }, signal: this.controller.signal,
    });
    const ws = (res as Response & { webSocket?: WS | null }).webSocket;
    if (!ws) {
      throw await upstreamError(res, new ModelError("Speech connection refused", "provider_unavailable",
        res.ok ? 502 : res.status));
    }
    ws.accept?.();
    if (this.closed) {
      ws.close();
      return;
    }
    this.ws = ws;
    this.handshake = setTimeout(() => {
      if (this.ready || this.closed) return;
      this.h.onError("Speech connection timed out", 504);
      this.close();
    }, 8000);
    ws.addEventListener("message", (ev: MessageEvent) => { if (!this.closed) this.onMessage(ev.data); });
    ws.addEventListener("close", () => { this.stats.last = "close"; this.finish(); });
    ws.addEventListener("error", () => { this.stats.last = "error"; this.close(); });
  }

  private flush(): void {
    clearTimeout(this.handshake);
    this.ready = true;
    this.h.onReady?.();
    for (const frame of this.queue.frames()) this.send(frame);
    this.queue.clear();
  }

  private onMessage(data: unknown): void {
    this.stats.received++;
    if (typeof data !== "string") return;
    let parsed;
    try { parsed = message.safeParse(JSON.parse(data)); } catch { return; }
    if (!parsed.success) return;
    const type = parsed.data.message_type ?? parsed.data.type ?? "";
    const text = parsed.data.text?.trim() ?? "";
    this.stats.last = type.slice(0, 80);
    if (type === "session_started") return this.flush();
    if (!this.ready && (type === "partial_transcript" || type === "committed_transcript")) this.flush();
    if (type === "partial_transcript") {
      if (!text) return;
      this.startSpeech();
      this.h.onPartial(text);
    } else if (type === "committed_transcript") {
      if (text) {
        this.startSpeech();
        this.endSpeech(null);
        this.h.onFinal(text, crypto.randomUUID());
      }
      this.started = this.ended = false;
    } else if (FATAL.has(type)) {
      const status = type === "auth_error" ? 401 : type === "quota_exceeded" ? 402
        : type === "unaccepted_terms" ? 403 : 502;
      this.h.onError("Speech recognition failed", status);
    } else if (type && !SOFT.has(type) && /error|invalid|limit|rate_limited/.test(type)) {
      if (type === "rate_limited") this.h.onError("rate_limit_exceeded", 429);
      else this.h.onError("Speech recognition failed", 502);
    }
  }

  private startSpeech(): void {
    if (this.started) return;
    this.started = true;
    this.ended = false;
    this.h.onSpeechStart();
  }

  private endSpeech(audioMs: number | null): void {
    if (this.ended || !this.started) return;
    this.ended = true;
    this.h.onSpeechEnd(audioMs);
  }

  send(pcm: ArrayBuffer): void {
    if (!this.ws || this.closed) return;
    if (!this.ready) {
      this.queue.push(pcm);
      return;
    }
    if (!this.sendChunk(pcm)) return;
    this.sentMs += pcm.byteLength / 32;
    const ev = this.vad.push(pcm);
    if (ev?.type === "start") {
      if (this.ended) this.started = false; // a new burst before the previous commit arrived
      this.startSpeech();
    }
    else if (ev?.type === "end") this.endSpeech(this.sentMs - ev.silenceMs);
  }

  private sendChunk(pcm: ArrayBuffer): boolean {
    try {
      this.ws?.send(JSON.stringify({
        message_type: "input_audio_chunk", audio_base_64: toBase64(pcm), commit: false, sample_rate: 16000,
      }));
      this.stats.sent++;
      return true;
    } catch {
      this.close();
      return false;
    }
  }

  close(): void {
    if (this.closed) return;
    try {
      this.ws?.close(1000, "done");
    } catch {
      /* already gone */
    }
    this.finish();
  }

  private finish(): void {
    if (this.closed) return;
    this.closed = true;
    this.controller.abort();
    clearTimeout(this.handshake);
    this.queue.clear();
    void bookAsrAudio(this.env, this.sentMs);
    this.h.onClose();
  }
}
