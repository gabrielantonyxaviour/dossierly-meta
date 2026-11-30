import { upstreamError } from "./http-failure";
import type { EnvLike, RoleConfig } from "../../model/roles";
import { ModelError } from "../../model/types";
import { z } from "zod";
import { SpeechDetector } from "../server/vad";
import { transcriptionHints } from "./transcription-hints";
import { TranscriptionTurns } from "./openai-turns";
import { assertVoiceAllowed, bookOpenAiSpeech, primeVoiceBudget } from "../server/meter";
import { RealtimePcm } from "./openai-audio";
import type { AsrHandlers, AsrOptions, FetchLike, LiveAsr } from "./types";

type Socket = WebSocket & { accept(): void };
const TRANSCRIPT = "conversation.item.input_audio_transcription.";
const event = z.object({
  type: z.string(),
  item_id: z.string().optional(),
  error: z.object({ code: z.string().optional(), type: z.string().optional() }).optional(),
  content_index: z.number().optional(),
  delta: z.string().optional(),
  transcript: z.string().optional(),
});
const MAX_BUFFER = 320_000; // includes replay during a fallback handshake

/** https://developers.openai.com/api/docs/guides/realtime-transcription */
export class OpenAiRealtime implements LiveAsr {
  private ws: Socket | null = null;
  private generation = 0;
  private ready = false;
  private stopped = false;
  private controller = new AbortController();
  private pcm = new RealtimePcm();
  private queue: ArrayBuffer[] = [];
  private queuedBytes = 0;
  private turns: TranscriptionTurns;
  private vad = new SpeechDetector();
  private started = 0;
  sentMs = 0;
  readonly stats = { sent: 0, received: 0, dropped: 0, last: "" };

  constructor(
    private cfg: RoleConfig, private env: EnvLike, private opts: AsrOptions,
    private h: AsrHandlers, private userId?: string,
    private upgradeFetch: FetchLike = fetch,
  ) {
    this.turns = new TranscriptionTurns(h);
  }

  get isOpen() { return !!this.ws; }
  get state() { return this.ready ? "ready" : this.stopped ? "closed" : "handshaking"; }

  async connect() {
    if (this.stopped) return;
    if (!this.cfg.apiKey) throw new ModelError("Speech recognition is not configured", "no_key", 503);
    const generation = ++this.generation;
    await primeVoiceBudget(this.env);
    assertVoiceAllowed(this.env);
    const upgrade = this.upgradeFetch; // unbound: Workers' fetch throws when called as a method
    const res = await upgrade(`${this.cfg.baseUrl}/v1/realtime?intent=transcription`, {
      headers: { Upgrade: "websocket", Authorization: `Bearer ${this.cfg.apiKey}` }, signal: this.controller.signal,
    });
    const ws = (res as Response & { webSocket?: Socket }).webSocket;
    if (!ws) {
      throw await upstreamError(res, new ModelError("Speech connection refused", "provider_unavailable",
        res.ok ? 502 : res.status));
    }
    ws.accept();
    if (generation !== this.generation) {
      ws.close();
      return;
    }
    this.ws = ws;
    this.started = Date.now();
    this.sentMs = 0;
    this.pcm = new RealtimePcm();
    this.vad.reset();
    const hints = transcriptionHints(this.opts.languageBias, this.opts.keywords);
    const handshakeTimeout = setTimeout(() => {
      if (!this.ready && this.ws === ws) {
        this.h.onError("Speech connection timed out", 504);
        this.disconnect();
      }
    }, 8000);
    ws.addEventListener("message", (ev: MessageEvent) => {
      if (this.ws !== ws) return;
      this.message(ev.data);
      if (this.ready) clearTimeout(handshakeTimeout);
    });
    const closed = () => {
      clearTimeout(handshakeTimeout);
      if (this.ws === ws) this.disconnect();
    };
    ws.addEventListener("close", closed);
    ws.addEventListener("error", closed);
    ws.send(JSON.stringify({
      type: "session.update", session: { type: "transcription", audio: { input: {
        format: { type: "audio/pcm", rate: 24000 },
        transcription: { model: this.cfg.model, ...hints, delay: "low" },
        turn_detection: null,
      } } },
    }));
  }

  send(pcm: ArrayBuffer) {
    if (this.stopped || !pcm.byteLength) return;
    if (!this.ready || !this.ws) {
      if (this.queuedBytes + pcm.byteLength > MAX_BUFFER) {
        this.stats.dropped++;
        return;
      }
      this.queue.push(pcm);
      this.queuedBytes += pcm.byteLength;
      return;
    }
    try {
      const audio = this.pcm.encode(pcm);
      if (audio) this.ws.send(JSON.stringify({ type: "input_audio_buffer.append", audio }));
      this.stats.sent++;
      this.sentMs += pcm.byteLength / 32;
      const activity = this.vad.push(pcm);
      if (activity?.type === "start") this.turns.start();
      if (activity?.type === "end") {
        this.turns.end(this.sentMs - activity.silenceMs);
        this.ws.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
      }
      if (this.turns.overloaded) this.disconnect();
    } catch {
      this.disconnect();
    }
  }

  private message(data: unknown) {
    if (typeof data !== "string") return;
    let raw: unknown;
    try { raw = JSON.parse(data); } catch { return; }
    const parsed = event.safeParse(raw);
    if (!parsed.success) return;
    const e = parsed.data;
    this.stats.last = e.type.slice(0, 100);
    this.stats.received++;
    if (e.type === "session.updated") {
      this.ready = true;
      this.h.onReady?.();
      const pending = this.queue.splice(0);
      this.queuedBytes = 0;
      for (const pcm of pending) this.send(pcm);
      return;
    }
    if (e.type === "error") {
      const code = e.error?.code ?? e.error?.type;
      const status = code === "invalid_api_key" ? 401 : code === "permission_denied" ? 403
        : ["insufficient_quota", "credit_balance_exhausted"].includes(code ?? "") ? 402
        : code === "rate_limit_exceeded" ? 429 : 502;
      this.h.onError(code === "rate_limit_exceeded" ? code : "Speech recognition failed", status);
      this.disconnect();
      return;
    }
    const id = e.item_id;
    if (typeof id !== "string") return;
    if (e.content_index !== undefined && e.content_index !== 0) return;
    if (e.type === "input_audio_buffer.committed") this.turns.acknowledge(id);
    if (e.type === TRANSCRIPT + "delta" && e.delta) this.turns.update(id, "delta", e.delta);
    if (e.type === TRANSCRIPT + "completed" && typeof e.transcript === "string") {
      this.turns.update(id, "completed", e.transcript);
    }
    if (e.type === TRANSCRIPT + "failed") this.turns.update(id, "failed", "");
    if (this.turns.overloaded) this.disconnect();
  }

  private disconnect() {
    const ws = this.ws;
    this.ws = null;
    this.ready = false;
    this.queue.length = this.queuedBytes = 0;
    this.turns = new TranscriptionTurns(this.h);
    if (!ws) return;
    try { ws.close(); } catch { /* already closed */ }
    void bookOpenAiSpeech(this.env, "live_stt", this.sentMs / 1000, this.userId, Date.now() - this.started,
      this.cfg.model);
    this.h.onClose();
  }

  close() {
    this.generation++;
    this.stopped = true;
    this.controller.abort();
    this.disconnect();
  }
}
