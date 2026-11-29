import type { EnvLike, RoleConfig } from "../../model/roles";
import { ModelError } from "../../model/types";
import { scribeLanguage } from "../server/asr";
import { assertVoiceAllowed, bookOpenAiSpeech, primeVoiceBudget } from "../server/meter";
import { RealtimePcm } from "./openai-audio";
import type { AsrHandlers, AsrOptions, LiveAsr } from "./types";

type Socket = WebSocket & { accept(): void };
type Turn = { id: string; events: Array<() => void>; done: boolean };
const TRANSCRIPT = "conversation.item.input_audio_transcription.";
const MAX_BUFFER = 32_000 * 3; // three seconds of mic input during the handshake

/** https://developers.openai.com/api/docs/guides/realtime-transcription */
export class OpenAiRealtime implements LiveAsr {
  private ws: Socket | null = null;
  private generation = 0;
  private ready = false;
  private stopped = false;
  private pcm = new RealtimePcm();
  private queue: ArrayBuffer[] = [];
  private queuedBytes = 0;
  private turns: Turn[] = [];
  private partials = new Map<string, string>();
  private started = 0;
  sentMs = 0;
  readonly stats = { sent: 0, received: 0, dropped: 0, last: "" };

  constructor(
    private cfg: RoleConfig, private env: EnvLike, private opts: AsrOptions,
    private h: AsrHandlers, private userId?: string,
  ) {}

  get isOpen() { return !!this.ws; }
  get state() { return this.ready ? "ready" : this.stopped ? "closed" : "handshaking"; }

  async connect() {
    if (this.stopped) return;
    if (!this.cfg.apiKey) throw new ModelError("Speech recognition is not configured", "no_key", 503);
    const generation = ++this.generation;
    await primeVoiceBudget(this.env);
    assertVoiceAllowed(this.env);
    const res = await fetch(`${this.cfg.baseUrl}/v1/realtime?intent=transcription`, {
      headers: { Upgrade: "websocket", Authorization: `Bearer ${this.cfg.apiKey}` },
    });
    const ws = (res as Response & { webSocket?: Socket }).webSocket;
    if (!ws) {
      await res.body?.cancel().catch(() => undefined);
      throw new ModelError("Speech service refused the connection", "provider_unavailable", 502);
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
    const language = scribeLanguage(this.opts.languageBias);
    const prompt = this.opts.keywords.join(", ");
    const handshakeTimeout = setTimeout(() => {
      if (!this.ready && this.ws === ws) this.disconnect();
    }, 10_000);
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
        transcription: { model: this.cfg.model, ...(language && { language }), ...(prompt && { prompt }) },
        turn_detection: { type: "server_vad", silence_duration_ms: 500 },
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
    } catch {
      this.disconnect();
    }
  }

  private message(data: unknown) {
    if (typeof data !== "string") return;
    let e: Record<string, unknown>;
    try { e = JSON.parse(data); } catch { return; }
    if (!e || typeof e.type !== "string") return;
    this.stats.last = e.type.slice(0, 100);
    this.stats.received++;
    if (e.type === "session.updated") {
      this.ready = true;
      const pending = this.queue.splice(0);
      this.queuedBytes = 0;
      for (const pcm of pending) this.send(pcm);
      return;
    }
    if (e.type === "error") {
      this.h.onError("Speech recognition failed");
      this.disconnect();
      return;
    }
    const id = e.item_id;
    if (typeof id !== "string") return;
    if (e.type === "input_audio_buffer.speech_started") {
      this.turns.push({ id, events: [() => this.h.onSpeechStart()], done: false });
      if (this.turns.length > 32) { this.disconnect(); return; }
    } else {
      const turn = this.turns.find(t => t.id === id);
      if (!turn) return;
      if (e.type === "input_audio_buffer.speech_stopped") {
        const end = typeof e.audio_end_ms === "number" ? e.audio_end_ms : null;
        turn.events.push(() => this.h.onSpeechEnd(end));
      } else if (e.type === TRANSCRIPT + "delta" && typeof e.delta === "string") {
        const text = (this.partials.get(id) ?? "") + e.delta;
        this.partials.set(id, text);
        turn.events.push(() => this.h.onPartial(text));
      } else if (e.type === TRANSCRIPT + "completed" || e.type === TRANSCRIPT + "failed") {
        const text = typeof e.transcript === "string" ? e.transcript.trim() : "";
        if (text) turn.events.push(() => this.h.onFinal(text, id));
        if (e.type.endsWith(".failed")) turn.events.push(() => this.h.onError("Speech recognition failed"));
        this.partials.delete(id);
        turn.done = true;
      }
    }
    // Completed transcriptions from the service can arrive out of order. VoiceSession handles one turn at a time.
    while (this.turns.length) {
      const first = this.turns[0];
      for (const emit of first.events.splice(0)) emit();
      if (!first.done) break;
      this.turns.shift();
    }
  }

  private disconnect() {
    const ws = this.ws;
    this.ws = null;
    this.ready = false;
    this.queue.length = this.queuedBytes = 0;
    this.turns.length = 0;
    this.partials.clear();
    if (!ws) return;
    try { ws.close(); } catch { /* already closed */ }
    void bookOpenAiSpeech(this.env, "stt", this.sentMs / 1000, this.userId, Date.now() - this.started);
    this.h.onClose();
  }

  close() {
    this.generation++;
    this.stopped = true;
    this.disconnect();
  }
}
