import { ModelError } from "../../model/types";
import type { EnvLike } from "../../model/roles";
import { logVoiceFailure } from "../server/user-errors";
import { SpeechDetector } from "../server/vad";
import { PcmWindow } from "./pcm-window";
import { attemptLog } from "./attempts";
import { failureOf, terminal } from "./http-failure";
import { httpStatus, noteFailure, plan } from "./selection";
import { chainDeadline, type RunClock } from "./deadline";
import { success } from "./cooldown";
import { baseLanguage } from "./langs";
import { clipCost } from "./prices";
import { settleLiveLeg } from "./live-meter";
import type { AsrHandlers, AsrOptions, LiveAsr, SttProvider } from "./types";

const CONNECT_MS = 8000;
type Candidates = SttProvider[] | (() => Promise<SttProvider[]>);
const unavailable = () => new ModelError("Speech recognition is unavailable", "provider_unavailable", 503);
const socketError = (status = 502) => new ModelError("Speech connection failed", "provider_unavailable", status);

type Attempt = {
  provider: SttProvider;
  live?: LiveAsr;
  connected: boolean;
  failed: boolean;
  transcribed: boolean;
  firstEvent?: number;
  startedAt: number;
  fail(error: unknown): void;
};

export function chainLive(
  env: EnvLike, providers: Candidates, options: AsrOptions, handlers: AsrHandlers, userId?: string,
): LiveAsr {
  return new LiveChain(env, providers, options, handlers, userId);
}

class LiveChain implements LiveAsr {
  private audio = new PcmWindow();
  private vad = new SpeechDetector();
  private active?: Attempt;
  private opening?: Promise<void>;
  private closed = new AbortController();
  private stopped = false;
  private exhausted = false;
  private discardUntilSilence = false;
  private speech: "idle" | "speaking" | "ended" = "idle";

  constructor(
    private env: EnvLike, private providers: Candidates, private options: AsrOptions,
    private handlers: AsrHandlers, private userId?: string,
  ) {}

  get isOpen() {
    return !this.stopped && !!this.active?.connected && !this.active.failed && !!this.active.live?.isOpen;
  }
  get state() { return this.active?.live?.state ?? (this.stopped || this.exhausted ? "closed" : "connecting"); }
  get sentMs() { return this.active?.live?.sentMs ?? 0; }
  get stats() { return this.active?.live?.stats ?? { sent: 0, received: 0, dropped: 0, last: "" }; }

  connect(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (!this.opening) {
      this.opening = new Promise<void>((resolve, reject) => {
        let ready = false;
        void this.supervise(() => { ready = true; resolve(); }).then(() => {
          if (this.stopped) resolve();
        }, error => {
          if (this.stopped) { resolve(); return; }
          this.exhausted = true;
          this.audio.clear();
          if (ready) this.handlers.onError("Speech recognition is unavailable");
          else reject(error instanceof ModelError ? error : unavailable());
        });
      });
    }
    return this.opening;
  }

  private async supervise(ready: () => void): Promise<void> {
    const languages = this.options.languagesRequired ?? this.options.languageBias;
    const lang = baseLanguage(this.options.lang ?? languages[0] ?? "auto");
    let exclude: SttProvider["name"] | undefined;
    for (;;) {
      const log = attemptLog(this.env, "stt_stream", "CALL", lang, this.userId);
      const clock = chainDeadline(this.closed.signal);
      let committed = false;
      try {
        const list = typeof this.providers === "function" ? await clock.race(this.providers()) : this.providers;
        const candidates = list.filter(p => p.name !== exclude);
        const rows = await clock.race(plan(this.env, "stt_stream", candidates, languages));
        let reopen = false;
        let lastError: unknown = unavailable();
        for (const { provider, skip } of rows) {
          if (this.stopped) return;
          clock.signal.throwIfAborted();
          if (skip) {
            await clock.race(log(provider.name, provider.model, { outcome: "skipped", skip_reason: skip }));
            continue;
          }
          const { error, leg } = await this.attempt(provider, ready, clock);
          committed = leg.firstEvent !== undefined;
          const failure = failureOf(error);
          const seconds = (leg.live?.sentMs ?? 0) / 1000;
          const completed = this.stopped && leg.connected;
          await clock.race(log(provider.name, provider.model, {
            outcome: completed ? "ok" : "failed",
            failure_class: completed ? undefined : this.stopped ? "aborted" : failure,
            http_status: httpStatus(error), latency_ms: Date.now() - leg.startedAt, first_byte_ms: leg.firstEvent,
            audio_sec: seconds, est_cost_usd: clipCost(provider.name, seconds, true, this.env),
          }));
          if (this.stopped) return;
          if (terminal(error, failure)) throw error;
          await clock.race(noteFailure(this.env, provider.name, "stt_stream", lang, failure, error));
          if (committed) {
            if (!this.handlers.onStreamError?.(failure)) throw error;
            exclude = provider.name;
            reopen = true;
            break;
          }
          lastError = error;
        }
        if (!reopen) throw Object.assign(lastError instanceof ModelError ? lastError : unavailable(),
          { attempts: log.attempts });
      } catch (error) {
        if (!committed && !this.stopped) {
          logVoiceFailure("stt_stream_start_failed", log.attempts.flatMap(({ provider, failure_class }) =>
            failure_class ? [{ provider, failure_class }] : []));
        }
        throw error;
      } finally {
        clock.close();
      }
    }
  }

  private async attempt(provider: SttProvider, ready: () => void, clock: RunClock) {
    let signalFailure!: (e: unknown) => void;
    const failed = new Promise<unknown>(resolve => { signalFailure = resolve; });
    const leg: Attempt = {
      provider, connected: false, transcribed: false, failed: false, startedAt: Date.now(),
      fail: error => {
        if (leg.failed || this.active !== leg) return;
        leg.failed = true;
        if (leg.firstEvent !== undefined) {
          this.discardUntilSilence = this.vad.active;
          this.audio.clear();
          this.speech = "idle";
          if (!this.stopped) this.handlers.onTurnLost?.();
        }
        signalFailure(error);
      },
    };
    this.active = leg;
    const expired = () => leg.fail(clock.signal.reason);
    clock.signal.addEventListener("abort", expired, { once: true });
    const timeout = setTimeout(() => leg.fail(new DOMException("Speech connection timed out", "TimeoutError")),
      CONNECT_MS);
    try {
      let acknowledged = false;
      const connected = () => {
        if (acknowledged || leg.failed || this.stopped) return;
        acknowledged = true;
        clearTimeout(timeout);
        clock.pause();
        const langs = this.options.languagesRequired ?? this.options.languageBias;
        void success(this.env, provider.name, "stt_stream", [...langs, this.options.lang ?? "auto"].map(baseLanguage));
      };
      leg.live = provider.live(this.options, this.events(leg, connected), this.userId);
      const result = await Promise.race([leg.live.connect().then(() => null), failed]);
      if (leg.live.state === "ready") connected();
      if (leg.failed || this.stopped) return { error: result ?? await failed, leg };
      leg.connected = true;
      for (const frame of this.audio.frames()) {
        if (leg.failed || this.stopped) break;
        leg.live.send(frame);
      }
      if (!leg.failed && !this.stopped) ready();
      return { error: await failed, leg };
    } catch (error) {
      leg.fail(error);
      return { error, leg };
    } finally {
      clearTimeout(timeout);
      clock.signal.removeEventListener("abort", expired);
      clock.resume();
      this.active = undefined;
      leg.live?.close();
      if (leg.live) void settleLiveLeg(this.env, provider, leg.live, leg.startedAt, leg.transcribed, this.userId);
    }
  }

  private events(leg: Attempt, onReady: () => void): AsrHandlers {
    const current = () => this.active === leg && !leg.failed && !this.stopped;
    const event = () => {
      if (leg.firstEvent === undefined) {
        leg.firstEvent = Date.now() - leg.startedAt;
      }
      this.audio.clear();
    };
    const transcript = () => {
      event();
      leg.transcribed = true;
    };
    return {
      onReady,
      onSpeechStart: () => {
        if (!current() || this.speech === "speaking") return;
        event();
        this.speech = "speaking";
        this.handlers.onSpeechStart();
      },
      onSpeechEnd: ms => {
        if (!current() || this.speech === "ended") return;
        event();
        this.speech = "ended";
        this.handlers.onSpeechEnd(ms);
      },
      onPartial: text => {
        if (!current() || !text.trim()) return;
        transcript();
        this.handlers.onPartial(text);
      },
      onFinal: (text, id) => {
        if (!current() || !text.trim()) return;
        transcript();
        this.speech = "idle";
        this.handlers.onFinal(text, id);
      },
      onError: (message, status, failure) => {
        if (failure) { leg.fail(Object.assign(socketError(status), { failure })); return; }
        if (status === 504) leg.fail(new DOMException("Speech connection timed out", "TimeoutError"));
        else if (status === 429 && message === "rate_limit_exceeded") leg.fail({ code: message, status });
        else leg.fail(socketError(status));
      },
      onClose: () => leg.fail(socketError()),
    };
  }

  send(pcm: ArrayBuffer) {
    if (this.stopped || this.exhausted || !pcm.byteLength) return;
    const activity = this.vad.push(pcm);
    if (this.discardUntilSilence) {
      if (activity?.type === "end") this.discardUntilSilence = false;
      return;
    }
    const leg = this.active;
    if (leg?.firstEvent === undefined || leg.failed) {
      // Local VAD confirms an onset after 120 ms. Preserve the word that triggered it and discard earlier turns.
      if (activity?.type === "start") this.audio.trimTo(120 * 32);
      this.audio.push(pcm);
    }
    if (leg?.connected && !leg.failed) {
      try { leg.live?.send(pcm); } catch { leg.fail(socketError()); }
    }
  }

  close(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.closed.abort();
    this.active?.fail(new Error("Closed"));
    this.audio.clear();
    this.handlers.onClose();
  }
}
