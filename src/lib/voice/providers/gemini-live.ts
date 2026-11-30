import { rejectionFields, responseFailure, upstreamError, type Failure } from "./http-failure";
import { z } from "zod";
import type { EnvLike } from "../../model/roles";
import { assertVoiceAllowed, primeVoiceBudget } from "../server/meter";
import { SpeechDetector } from "../server/vad";
import { encodeGeminiAudio, GEMINI_HOST, geminiFailure, geminiHints, geminiSetting } from "./gemini-config";
import type { AsrHandlers, AsrOptions, FetchLike, LiveAsr } from "./types";

type Socket = WebSocket & { accept(): void };
const endpoint = GEMINI_HOST + "/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
const text = z.object({ text: z.string().optional() });
const event = z.object({
  setupComplete: z.object({}).optional(),
  error: rejectionFields.extend({ code: z.number() }).optional(),
  serverContent: z.object({
    interimInputTranscription: text.optional(), inputTranscription: text.optional(),
  }).optional(),
});
const CHUNK = 3200; // 100 ms of 16 kHz PCM16

export class GeminiLive implements LiveAsr {
  private ws?: Socket;
  private controller = new AbortController();
  private ready = false;
  private vad = new SpeechDetector();
  private pending = new Uint8Array(CHUNK);
  private filled = 0;
  private preRoll: Uint8Array[] = [];
  private active = false;
  private turn = 0;
  sentMs = 0;
  readonly stats = { sent: 0, dropped: 0, received: 0, last: "" };

  constructor(
    private env: EnvLike, private model: string, private options: AsrOptions,
    private h: AsrHandlers, private request: FetchLike,
  ) {}

  get isOpen() { return this.ready; }
  get state() { return this.ready ? "ready" : this.controller.signal.aborted ? "closed" : "handshaking"; }

  async connect() {
    this.controller.signal.throwIfAborted();
    await primeVoiceBudget(this.env);
    assertVoiceAllowed(this.env);
    const key = geminiSetting(this.env, "GEMINI_API_KEY");
    if (!key) throw geminiFailure(401);
    const timer = setTimeout(() => this.controller.abort(new DOMException("Speech setup timed out", "TimeoutError")),
      8000);
    try {
      await this.setup(key, this.controller.signal);
    } finally {
      clearTimeout(timer);
    }
  }

  private async setup(key: string, signal: AbortSignal) {
    const request = this.request; // unbound: Workers' fetch throws when called as a method
    const res = await request(endpoint, { signal, headers: { Upgrade: "websocket", "x-goog-api-key": key } });
    const ws = (res as Response & { webSocket?: Socket }).webSocket;
    if (!ws) {
      throw await upstreamError(res, geminiFailure(res.status));
    }
    ws.accept();
    if (signal.aborted) {
      ws.close();
      signal.throwIfAborted();
    }
    this.ws = ws;
    ws.binaryType = "arraybuffer";
    await new Promise<void>((resolve, reject) => {
      const fail = (status = 502, failure?: Failure) => {
        if (this.ws !== ws) return;
        if (this.ready) this.h.onError("Speech recognition failed", status, failure);
        else reject(Object.assign(geminiFailure(status), { failure }));
        this.close();
      };
      const abort = () => {
        reject(signal.reason);
        this.close();
      };
      signal.addEventListener("abort", abort, { once: true });
      ws.addEventListener("error", () => fail());
      ws.addEventListener("close", e => fail(e.code === 1008 ? 403 : 502));
      ws.addEventListener("message", e => {
        if (this.ws !== ws) return;
        try {
          const data = typeof e.data === "string" ? e.data : new TextDecoder().decode(e.data);
          const parsed = event.safeParse(JSON.parse(data));
          if (!parsed.success) return fail();
          if (parsed.data.error) {
            return fail(parsed.data.error.code, responseFailure(parsed.data.error.code, parsed.data));
          }
          this.stats.received++;
          if (parsed.data.setupComplete) {
            signal.removeEventListener("abort", abort);
            this.ready = true;
            this.stats.last = "ready";
            resolve();
          }
          const content = parsed.data.serverContent;
          const partial = content?.interimInputTranscription?.text;
          const final = content?.inputTranscription?.text?.trim();
          if (partial) {
            this.stats.last = "partial";
            this.h.onPartial(partial);
          }
          if (final) {
            this.stats.last = "final";
            this.h.onFinal(final, "gemini-" + ++this.turn);
          }
        } catch {
          fail();
        }
      });
      ws.send(JSON.stringify({ setup: {
        model: "models/" + this.model, generationConfig: { responseModalities: ["TEXT"] },
        realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
        inputAudioTranscription: geminiHints(this.options.languageBias, this.options.keywords),
      } }));
    });
  }

  send(pcm: ArrayBuffer) {
    if (!this.ready || !this.ws || !pcm.byteLength) return;
    const incoming = new Uint8Array(pcm);
    try {
      for (let offset = 0; offset < incoming.length;) {
        const n = Math.min(CHUNK - this.filled, incoming.length - offset);
        this.pending.set(incoming.subarray(offset, offset + n), this.filled);
        this.filled += n;
        offset += n;
        if (this.filled === CHUNK) {
          this.handleChunk(this.pending);
          this.pending = new Uint8Array(CHUNK);
          this.filled = 0;
        }
      }
    } catch {
      this.h.onError("Speech recognition failed", 502);
      this.close();
    }
  }

  private input(realtimeInput: object) { this.ws?.send(JSON.stringify({ realtimeInput })); }

  private audio(bytes: Uint8Array) {
    this.input({ audio: { data: encodeGeminiAudio(bytes), mimeType: "audio/pcm;rate=16000" } });
    this.stats.sent++;
    this.sentMs += bytes.length / 32;
  }

  private handleChunk(bytes: Uint8Array<ArrayBuffer>) {
    const activity = this.vad.push(bytes.buffer);
    if (!this.active) {
      // Retain the start of a word while the local VAD confirms sustained speech.
      this.preRoll.push(bytes);
      if (this.preRoll.length > 3) this.preRoll.shift();
      if (activity?.type !== "start") return;
      this.active = true;
      this.h.onSpeechStart();
      this.input({ activityStart: {} });
      for (const frame of this.preRoll) this.audio(frame);
      this.preRoll = [];
    } else {
      this.audio(bytes);
      if (activity?.type === "end") {
        this.active = false;
        this.h.onSpeechEnd(this.sentMs - activity.silenceMs);
        this.input({ activityEnd: {} });
      }
    }
  }

  close() {
    const ws = this.ws;
    this.ws = undefined;
    this.ready = false;
    this.controller.abort();
    this.preRoll = [];
    try { ws?.close(); } catch { /* The peer already closed. */ }
  }
}
