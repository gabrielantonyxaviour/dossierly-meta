import { upstreamError } from "./http-failure";
import { z } from "zod";
import type { EnvLike, RoleConfig } from "../../model/roles";
import { ModelError } from "../../model/types";
import { assertVoiceAllowed, primeVoiceBudget } from "../server/meter";
import { SpeechDetector } from "../server/vad";
import { sarvamLanguage } from "./langs";
import type { AsrHandlers, AsrOptions, FetchLike, LiveAsr } from "./types";

type Socket = WebSocket & { accept(): void };
const event = z.object({
  event: z.string(), text: z.string().optional(), is_fatal: z.boolean().optional(),
  status_code: z.number().int().optional(),
});

// The first 120 ms of a word arrive before our VAD declares speech. Replay that prefix after speech_start.
export class SarvamLive implements LiveAsr {
  private ws?: Socket;
  private stopped = false;
  private abort = new AbortController();
  private vad = new SpeechDetector();
  private prefix: ArrayBuffer[] = [];
  private prefixBytes = 0;
  private id = 0;
  readonly stats = { sent: 0, dropped: 0, received: 0, last: "" };
  sentMs = 0;

  constructor(
    private env: EnvLike, private cfg: RoleConfig, private opts: AsrOptions,
    private h: AsrHandlers, private f: FetchLike,
  ) {}
  get isOpen() { return !!this.ws; }
  get state() { return this.isOpen ? "ready" : this.stopped ? "closed" : "handshaking"; }

  async connect() {
    if (this.stopped) return;
    if (!this.cfg.apiKey) throw new ModelError("Speech service is not configured", "no_key", 503);
    await primeVoiceBudget(this.env);
    assertVoiceAllowed(this.env);
    if (this.stopped) return;
    const langs = this.opts.languageBias;
    const params = new URLSearchParams({
      model: this.cfg.model, language_code: langs.length === 1 ? sarvamLanguage(langs[0], true) : "auto",
      encoding: "linear16", sample_rate: "16000", mode: "verbatim", endpointing: "manual", stream_type: "fast",
    });
    // Send vocabulary in-band so case terms do not appear in URLs.
    const f = this.f; // unbound: Workers' fetch throws when called as a method
    const res = await f(this.cfg.baseUrl + "/speech-to-text-realtime/ws?" + params, {
      headers: { Upgrade: "websocket", "api-subscription-key": this.cfg.apiKey }, signal: this.abort.signal,
    });
    const ws = (res as Response & { webSocket?: Socket }).webSocket;
    if (!ws) {
      throw await upstreamError(res, new ModelError("Speech connection refused", "provider_unavailable", res.status));
    }
    ws.accept();
    if (this.stopped) { ws.close(); return; }
    this.ws = ws;
    ws.addEventListener("message", e => {
      if (this.stopped || typeof e.data !== "string") return;
      try {
        const result = event.safeParse(JSON.parse(e.data));
        if (!result.success) return;
        const packet = result.data;
        this.stats.received++;
        if (packet.event === "transcript.partial" && packet.text) this.h.onPartial(packet.text);
        if (packet.event === "transcript.final" && packet.text) this.h.onFinal(packet.text, "sarvam-" + ++this.id);
        if (packet.event === "session.begin") {
          const keyterms = this.opts.keywords.filter(k => k.length <= 64).slice(0, 50);
          if (keyterms.length) ws.send(JSON.stringify({ event: "config.update", keyterms }));
        }
        if (packet.event === "error" && packet.is_fatal !== false) this.fail(packet.status_code);
      } catch { this.fail(); }
    });
    ws.addEventListener("close", e => this.fail(e.code === 1003 ? 403 : 502));
    ws.addEventListener("error", () => this.fail());
  }

  send(pcm: ArrayBuffer) {
    if (!this.ws || this.stopped) return;
    const transition = this.vad.push(pcm);
    try {
      if (transition?.type === "start") {
        this.ws.send(JSON.stringify({ event: "speech_start" }));
        this.h.onSpeechStart();
        for (const frame of this.prefix) this.audio(frame);
        this.prefix = [];
        this.prefixBytes = 0;
      }
      if (this.vad.active || transition?.type === "end") this.audio(pcm);
      else {
        this.prefix.push(pcm);
        this.prefixBytes += pcm.byteLength;
        while (this.prefixBytes > 9600 && this.prefix.length > 1) this.prefixBytes -= this.prefix.shift()!.byteLength;
      }
      if (transition?.type === "end") {
        this.ws.send(JSON.stringify({ event: "speech_end" }));
        this.h.onSpeechEnd(null);
      }
    } catch { this.fail(); }
  }

  private audio(frame: ArrayBuffer) {
    const bytes = new Uint8Array(frame);
    let binary = "";
    for (let at = 0; at < bytes.length; at += 8192) {
      binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
    }
    this.ws?.send(JSON.stringify({ event: "audio_input", audio: btoa(binary) }));
    this.sentMs += bytes.length / 32;
    this.stats.sent++;
  }

  private fail(status = 502) {
    if (this.stopped) return;
    this.h.onError("Speech recognition failed", status);
    this.close();
  }

  close() {
    if (this.stopped) return;
    this.stopped = true;
    this.abort.abort();
    try { this.ws?.close(); } finally { this.ws = undefined; this.h.onClose(); }
  }
}
