import { ModelError } from "../../model/types";
import type { EnvLike } from "../../model/roles";
import { SpeechDetector } from "../server/vad";
import { PcmWindow } from "./pcm-window";
import { markFailure, recordHop, skipReason, type VoiceReason } from "./routing";
import { settleLiveLeg } from "./live-meter";
import type { AsrHandlers, AsrOptions, LiveAsr, SttProvider } from "./types";

const CONNECT_MS = 10_000;
const unavailable = () => new ModelError("Speech recognition is unavailable", "provider_unavailable", 503);
const socketError = (status = 502) => new ModelError("Speech connection failed", "provider_unavailable", status);

type Attempt = {
  provider: SttProvider;
  live?: LiveAsr;
  connected: boolean;
  failed: boolean;
  transcribed: boolean;
  startedAt: number;
  fail(error: unknown): void;
};

export function chainLive(
  env: EnvLike, providers: SttProvider[], options: AsrOptions, handlers: AsrHandlers, userId?: string,
): LiveAsr {
  return new LiveChain(env, providers, options, handlers, userId);
}

class LiveChain implements LiveAsr {
  private audio = new PcmWindow();
  private vad = new SpeechDetector();
  private active?: Attempt;
  private opening?: Promise<void>;
  private stopped = false;
  private exhausted = false;
  private discardUntilSilence = false;
  private speech: "idle" | "speaking" | "ended" = "idle";

  constructor(
    private env: EnvLike, private providers: SttProvider[], private options: AsrOptions,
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
    let previous: { provider: SttProvider; reason: VoiceReason } | undefined;
    let lastError: unknown = unavailable();
    for (const provider of this.providers) {
      if (this.stopped) return;
      if (previous) {
        void recordHop(this.env, "stt", previous.provider.name, provider.name, previous.reason, this.userId);
      }
      const languages = this.options.languagesRequired ?? this.options.languageBias;
      const skipped = skipReason("stt", provider, languages);
      if (skipped) {
        previous = { provider, reason: skipped };
        continue;
      }

      const error = await this.attempt(provider, ready);
      if (this.stopped) return;
      if (error instanceof ModelError &&
          ["models_disabled", "over_budget", "provider_blocked"].includes(error.code)) throw error;
      const reason = markFailure("stt", provider.name, error) ?? "upstream";
      previous = { provider, reason };
      lastError = error;
    }
    throw lastError;
  }

  private async attempt(provider: SttProvider, ready: () => void): Promise<unknown> {
    let signalFailure!: (e: unknown) => void;
    const failed = new Promise<unknown>(resolve => { signalFailure = resolve; });
    const leg: Attempt = {
      provider, connected: false, transcribed: false, failed: false, startedAt: Date.now(),
      fail: error => {
        if (leg.failed || this.active !== leg) return;
        leg.failed = true;
        if (leg.transcribed) {
          this.discardUntilSilence = this.vad.active;
          this.audio.clear();
          this.speech = "idle";
          if (!this.stopped) this.handlers.onTurnLost?.();
        }
        signalFailure(error);
      },
    };
    this.active = leg;
    const timeout = setTimeout(() => leg.fail(new DOMException("Speech connection timed out", "TimeoutError")),
      CONNECT_MS);
    try {
      leg.live = provider.live(this.options, this.events(leg), this.userId);
      const result = await Promise.race([leg.live.connect().then(() => null), failed]);
      clearTimeout(timeout);
      if (leg.failed || this.stopped) return result ?? await failed;
      leg.connected = true;
      for (const frame of this.audio.frames()) {
        if (leg.failed || this.stopped) break;
        leg.live.send(frame);
      }
      if (!leg.failed && !this.stopped) ready();
      return await failed;
    } catch (error) {
      leg.fail(error);
      return error;
    } finally {
      clearTimeout(timeout);
      this.active = undefined;
      leg.live?.close();
      if (leg.live) void settleLiveLeg(this.env, provider, leg.live, leg.startedAt, leg.transcribed, this.userId);
    }
  }

  private events(leg: Attempt): AsrHandlers {
    const current = () => this.active === leg && !leg.failed && !this.stopped;
    const transcript = () => {
      leg.transcribed = true;
      this.audio.clear();
    };
    return {
      onSpeechStart: () => {
        if (!current() || this.speech === "speaking") return;
        this.speech = "speaking";
        this.handlers.onSpeechStart();
      },
      onSpeechEnd: ms => {
        if (!current() || this.speech === "ended") return;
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
      onError: (message, status) => {
        if (status === 504) leg.fail(new DOMException("Speech connection timed out", "TimeoutError"));
        else if (status === 429 && message === "rate_limit_exceeded") leg.fail({ code: message, status });
        else leg.fail(socketError(status));
      },
      onClose: () => leg.fail(new TypeError("Speech connection closed")),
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
    if (!leg?.transcribed || leg.failed) {
      // Local VAD confirms an onset after 120 ms. Preserve the word that triggered it and discard earlier turns.
      if (activity?.type === "start") this.audio.trimTo(120 * 32);
      this.audio.push(pcm);
    }
    if (leg?.connected && !leg.failed) {
      try { leg.live?.send(pcm); } catch { leg.fail(new TypeError("Speech connection closed")); }
    }
  }

  close(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.active?.fail(new Error("Closed"));
    this.audio.clear();
    this.handlers.onClose();
  }
}
