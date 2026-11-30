/*
 * A live VoiceDO session sends speech through the selected adapters and turns through its mode handler.
 * Mode handlers live in ./modes; this file owns the plumbing, turn ordering, barge-in and latency metrics.
 */
import { caseContext } from "../../case/context";
import type { CaseSnapshot } from "../../case/types";
import { parseClientEvent, type ServerEvent, type VoiceTurn } from "../protocol";
import type { Ticket } from "../token";
import { ModelError } from "../../model/types";
import { getSttProvider, getTtsProvider } from "../providers";
import { Microphone } from "./microphone";
import { TurnClock, type Metric } from "./metrics";
import { VoiceCase, type CaseNamespace } from "./case";
import { Speaker } from "./speaker";
import { previewLocation, type Transport } from "./transport";
import { MERGE_MS, caseKeywords, shortId, speechKey } from "./util";
import { modeHandler, type ModeHandler } from "./modes";
import { rememberTurn, side, type Utterance } from "./utterance";
import { ASR_USER_ERROR, TURN_USER_ERROR, userVoiceError } from "./user-errors";

export type VoiceEnv = Record<string, unknown> & {
  CASE_DO?: CaseNamespace; ELEVENLABS_API_KEY?: string; MODEL_API_KEY?: string; ELEVENLABS_DAILY_CHAR_CAP?: string;
};
export type { Utterance, Via } from "./utterance";

export class VoiceSession {
  readonly case: VoiceCase;
  readonly speaker: Speaker;
  readonly lang: string;
  snapshot: CaseSnapshot | null = null;
  caseText = "";
  private mic = new Microphone();
  private handler!: ModeHandler;
  private chain: Promise<void> = Promise.resolve();
  private turnAbort: AbortController | null = null;
  private source: "mic" | "clip" = "mic";
  /** Source when the current speech started: the clip may end before its transcript arrives. */
  private speechSource: "mic" | "clip" = "mic";
  private speechEndAt: number | null = null;
  private metrics = new TurnClock();
  private closed = false;
  private ending?: Promise<void>;
  private ready = false;
  readonly turns: VoiceTurn[] = [];

  constructor(readonly env: VoiceEnv, readonly ticket: Ticket, readonly t: Transport, private onClose: () => void,
    private waitUntil?: (work: Promise<void>) => void) {
    this.lang = ticket.l;
    this.case = new VoiceCase(env.CASE_DO, ticket.u);
    this.speaker = new Speaker(getTtsProvider(env, "CALL", this.lang), t, {
      onFirstAudio: (u) => this.firstAudio(u),
      onError: (m, code) => this.emit({ t: "error", error: m, code: code ?? "tts" }),
    }, ticket.u);
  }
  get mode() { return this.ticket.m; }

  emit(ev: ServerEvent): boolean {
    if (ev.t === "turn") rememberTurn(this.turns, ev.turn);
    return this.t.event(ev) !== false;
  }

  async start(): Promise<void> {
    try {
      this.snapshot = await this.case.snapshot();
      this.caseText = caseContext(this.snapshot);
    } catch {
      this.caseText = "CASE: not available right now.";
    }
    if (this.closed || this.ending) return;
    this.handler = modeHandler(this);
    const bilingual = this.mode === "counter" || this.mode === "rehearse";
    const bias = bilingual ? ["pl", this.lang] : [this.lang, "pl"];
    const options = {
      lang: this.lang, languageBias: [...new Set(bias)], keywords: caseKeywords(this.snapshot),
      languagesRequired: bilingual ? bias : [this.lang],
    };
    const asr = getSttProvider(this.env).live(options, {
      onSpeechStart: () => {
        this.speechSource = this.source;
        this.emit({ t: "asr", phase: "start" });
        this.holdForMore();
      },
      onPartial: (text) => this.onPartial(text),
      onSpeechEnd: (audioMs) => {
        // True speech end = now minus the audio we have already streamed past it.
        const lag = audioMs !== null ? Math.max(0, this.mic.sentMs - audioMs) : 0;
        this.speechEndAt = Date.now() - lag;
        this.emit({ t: "asr", phase: "end" });
        this.speculate();
      },
      onFinal: (text) => this.onFinal(text),
      onStreamError: failure => {
        this.emit({ t: "error", error: ASR_USER_ERROR, code: failure });
        return !this.closed;
      },
      onTurnLost: () => {
        this.lastPartial = "";
        this.speechEndAt = null;
        this.spec?.ctl.abort();
        if (this.spec) this.speaker.cut();
        this.spec = null;
      },
      onError: () => this.emit({ t: "error", error: ASR_USER_ERROR, code: "asr" }),
      onClose: () => {},
    }, this.ticket.u);
    let asrOk = true;
    try {
      await this.mic.connect(asr);
    } catch (e) {
      asrOk = false;
      this.emit({
        t: "error", error: userVoiceError(e, ASR_USER_ERROR, (x) => x instanceof ModelError),
        code: e instanceof ModelError ? e.code : "asr_unavailable",
      });
    }
    if (this.closed || this.ending) return;
    const name = this.snapshot?.profile.fullName ?? null;
    const delivered = this.emit({
      t: "ready", sessionId: this.ticket.s, mode: this.mode === "phone" ? "agent" : this.mode,
      userName: name, lang: this.lang, asr: asrOk,
    });
    if (!delivered) return this.close("socket_closed");
    this.ready = true;
    this.chain = Promise.resolve(this.handler.ready?.()).catch(() => {
      this.emit({ t: "error", code: "chat_unavailable", error: "Could not open this chat.", fatal: true });
      this.close("chat_unavailable");
    });
    this.enqueue(signal => this.handler.open(signal));
    if (this.env.APP_ENV !== "production") void previewLocation(this.t);
  }
  /** Partial transcript: captions, and barge-in for conversational modes. */
  private onPartial(text: string): void {
    this.lastPartial = text;
    this.emit({ t: "asr", phase: "partial", text });
    this.handler.partial?.(text);
    if (this.handler.bargeIn && this.speaker.speaking && text.split(/\s+/).length >= 2) this.interrupt();
  }

  private lastPartial = "";
  /** Counter: the last turn, so a speaker who pauses mid-sentence is translated as one turn. */
  private last: { u: Utterance; ctl: AbortController; at: number } | null = null;
  private carry: Utterance | null = null;

  /** More speech within MERGE_MS of the last turn, before its audio started: hold that turn to merge or resend it. */
  private holdForMore(): void {
    const l = this.last;
    if (!this.handler?.merge || !l || l.ctl.signal.aborted || Date.now() - l.at > MERGE_MS) return;
    if (this.metrics.get(l.u.id)?.totalMs !== undefined) return;
    this.last = null;
    l.ctl.abort();
    this.speaker.cut();
    this.carry = l.u;
  }
  private spec: { u: Utterance; key: string; ctl: AbortController } | null = null;

  /** Start on the last partial. A corrected final cancels and replaces this speculative turn. */
  private speculate(): void {
    const text = this.lastPartial.trim();
    this.lastPartial = "";
    if (!this.ready || this.ending || !this.handler?.speculate || !text || this.spec) return;
    const id = shortId();
    const metric = { turnId: id, t0: this.speechEndAt ?? Date.now(), asrMs: 0 };
    this.metrics.set(id, metric);
    const u = this.spokenUtterance(id, text, metric);
    const ctl = this.submit(u);
    this.spec = { u: this.last?.u ?? u, key: speechKey(text), ctl };
  }

  private onFinal(text: string): void {
    if (!this.ready || this.ending || this.closed) return;
    const now = Date.now();
    const spec = this.spec;
    this.spec = null;
    this.lastPartial = "";
    if (spec) {
      this.speechEndAt = null;
      if (speechKey(text) === spec.key) return;
      spec.ctl.abort();
      this.speaker.cut();
      this.submit({ ...spec.u, text: `${spec.u.prefix ?? ""}${text}`,
        metric: { ...spec.u.metric, asrMs: now - spec.u.metric.t0 } });
      return;
    }
    const id = shortId();
    const metric = { turnId: id, t0: this.speechEndAt ?? now,
      asrMs: this.speechEndAt ? now - this.speechEndAt : undefined };
    this.speechEndAt = null;
    this.metrics.set(id, metric);
    const u = this.spokenUtterance(id, text, metric);
    this.submit(u);
  }

  private spokenUtterance(id: string, text: string, metric: Metric): Utterance {
    return { id, text, metric, via: this.t.kind === "twilio" ? "phone" : this.speechSource,
      as: this.speechSource === "clip" ? "official" : undefined };
  }

  submit(input: Utterance): AbortController {
    let u = input;
    const c = this.carry;
    this.carry = null;
    if (c && c.id !== u.id) {
      // Same speaker carried on: one turn, one translation. Otherwise the held turn goes first, on its own.
      if (side(c) === side(u)) u = { ...u, id: c.id, text: `${c.text} ${u.text}`,
        prefix: `${c.text} `, metric: { ...u.metric, turnId: c.id } };
      else this.submit(c);
    }
    if (this.handler.bargeIn) {
      this.turnAbort?.abort();
      if (this.speaker.busy || this.speaker.speaking) this.speaker.cut();
    }
    this.metrics.set(u.id, u.metric);
    this.handler.received?.(u);
    const ctl = this.enqueue((signal) => this.handler.utterance(u, signal));
    this.last = { u, ctl, at: Date.now() };
    return ctl;
  }

  private enqueue(fn: (signal: AbortSignal) => Promise<void>): AbortController {
    const ctl = new AbortController();
    this.chain = this.chain.then(async () => {
      if (this.closed || this.ending || ctl.signal.aborted) return;
      this.turnAbort = ctl;
      try {
        await fn(ctl.signal);
      } catch (e) {
        if (!ctl.signal.aborted) this.emit({ t: "error", code: "turn_failed",
          error: userVoiceError(e, TURN_USER_ERROR, (x) => x instanceof ModelError) });
      }
    });
    if (this.handler?.bargeIn) this.turnAbort = ctl;
    return ctl;
  }

  interrupt(): void {
    this.turnAbort?.abort();
    this.speaker.cut();
  }

  sentenceReady(turnId: string, model?: string) { this.metrics.sentenceReady(turnId, model); }

  private firstAudio(utterance: string): void {
    const metric = this.metrics.firstAudio(utterance);
    if (metric) this.emit({ t: "metric", metric });
  }

  newMetric(id: string): Metric { return this.metrics.start(id); }

  onClientText(raw: string): void {
    const ev = parseClientEvent(raw);
    if (!ev || this.closed || this.ending) return;
    if (ev.t === "page") this.handler?.onPage?.(ev.context);
    else if (ev.t === "source") this.source = ev.source;
    else if (ev.t === "interrupt") this.interrupt();
    else if (ev.t === "played") this.speaker.played();
    else if (ev.t === "finish") void this.finish("user_ended");
    else if (ev.t === "debug" && this.env.APP_ENV !== "production") {
      this.emit({ t: "debug", info: { ...this.mic.stats, source: this.source } });
    }
    else if (ev.t === "text" && this.ready) {
      const id = shortId();
      this.submit({ id, text: ev.text, via: "text", as: ev.as, metric: this.newMetric(id) });
    }
  }

  onAudio(pcm: ArrayBuffer): void { this.mic.send(pcm); }

  finish(reason: string): Promise<void> {
    if (this.ending) return this.ending;
    const endedAt = Date.now();
    this.ending = Promise.resolve().then(() => this.end(reason, endedAt));
    this.waitUntil?.(this.ending);
    return this.ending;
  }

  private async end(reason: string, endedAt: number): Promise<void> {
    if (this.closed) return;
    if (this.mode === "agent") this.interrupt();
    this.mic.close();
    await this.chain.catch(() => undefined);
    try {
      await this.handler?.finish(endedAt);
    } catch {
      this.emit({ t: "error", code: "call_save", error: "Could not save the call summary." });
    }
    this.close(reason);
  }

  close(reason = "closed"): void {
    if (this.closed) return;
    this.closed = true;
    this.turnAbort?.abort();
    this.mic.close();
    this.speaker.close();
    this.emit({ t: "ended", reason });
    this.t.close(1000, reason);
    this.onClose();
  }
}
