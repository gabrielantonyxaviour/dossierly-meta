import { logicalVoice } from "./chain";
import { resolveRole, type EnvLike, type RoleConfig } from "../../model/roles";
import { ModelError } from "../../model/types";
import { assertVoiceAllowed, bookReaderAttempt, primeVoiceBudget, readerCost } from "../server/meter";
import { TtsError } from "../server/tts";
import { SpeechPcm } from "./openai-audio";
import { openWorkerSocket, ReaderSocket, type OpenReaderSocket, type WireUsage } from "./reader-socket";
import type { SpeechInput, TtsProvider, TtsSession } from "./types";
import { normaliseSpeech, requiresVerbatim } from "./verbatim";

const INSTRUCTIONS = "Read the user text aloud exactly, word for word, in its own language. "
  + "Never answer, add, omit, translate or comment. Read only the supplied text.";

interface ReaderOptions {
  openSocket?: OpenReaderSocket;
  maxOutputTokens?: number;
  onBeforeAttempt?(): void;
  onAttempt?(attempt: { matched: boolean; firstByteMs: number | null; costUsd: number; usageKnown: boolean }): void;
}

function voiceFor(env: EnvLike, role: SpeechInput["role"]) {
  const vars = env as Record<string, unknown> | undefined;
  if (role === "tester") return "ash";
  const name = vars?.[role === "official" ? "OPENAI_VOICE_OFFICIAL" : "OPENAI_VOICE_AGENT"];
  return typeof name === "string" && name.trim() ? name.trim() : role === "official" ? "cedar" : "marin";
}

function logDrift(input: SpeechInput, actual: number) {
  // eslint-disable-next-line no-console -- Workers observability; never include the line or its transcript.
  console.warn(JSON.stringify({
    at: "tts_drift", lang: /^[a-z]{2,3}$/.test(input.lang) ? input.lang : "und",
    expectedLength: input.text.length, actualLength: actual,
  }));
}

class Reader implements TtsSession {
  private socket?: ReaderSocket;
  private tail = Promise.resolve();
  private controller?: AbortController;
  private closed = false;

  constructor(private env: EnvLike, private cfg: RoleConfig, private options: ReaderOptions) {}

  private async connect(input: SpeechInput, signal: AbortSignal) {
    const voice = logicalVoice(this.env, "openai", input.role, input.lang) ?? voiceFor(this.env, input.role);
    const pcmu = input.format === "ulaw_8000";
    if (this.socket && !this.socket.closed && this.socket.voice === voice && this.socket.pcmu === pcmu) {
      return this.socket;
    }
    this.socket?.close();
    const url = this.cfg.baseUrl + "/v1/realtime?model=" + encodeURIComponent(this.cfg.model);
    const open = this.options.openSocket ?? openWorkerSocket;
    const ws = await open(url, { Upgrade: "websocket", Authorization: `Bearer ${this.cfg.apiKey}` }, signal);
    this.socket = new ReaderSocket(ws, voice, pcmu);
    signal.throwIfAborted();
    this.socket.send({
      type: "session.update", session: {
        type: "realtime", output_modalities: ["audio"], instructions: INSTRUCTIONS,
        audio: { output: { format: pcmu ? { type: "audio/pcmu" } : { type: "audio/pcm", rate: 24000 }, voice } },
      },
    });
    if ((await this.socket.next()).type !== "session.updated") throw new TtsError("Speech setup failed", 502);
    return this.socket;
  }

  async *stream(input: SpeechInput): AsyncGenerator<Uint8Array> {
    if (!this.cfg.apiKey) throw new ModelError("Speech service is not configured", "no_key", 503);
    if (input.format === "mp3") throw new TtsError("Use PCM for this voice", 400);
    const previous = this.tail;
    let unlock!: () => void;
    this.tail = new Promise<void>(resolve => { unlock = resolve; });
    await previous;
    try {
      input.signal?.throwIfAborted();
      if (this.closed) throw new TtsError("Voice session ended", 409);
      let total = 0, tokensIn = 0, tokensOut = 0;
      const tracked: SpeechInput = { ...input, onUsage(cost, tokens) {
        total += cost;
        tokensIn += tokens?.tokensIn ?? 0;
        tokensOut += tokens?.tokensOut ?? 0;
        input.onUsage?.(total, { tokensIn, tokensOut });
      } };
      const hold = requiresVerbatim(input.text, input.lang);
      for (let attempt = 0; attempt < (hold ? 2 : 1); attempt++) {
        if (yield* this.attempt(tracked, hold)) return;
      }
      if (hold) throw new TtsError("The spoken line could not be verified", 502, "tts_drift");
    } finally {
      unlock();
    }
  }

  private async *attempt(input: SpeechInput, hold: boolean): AsyncGenerator<Uint8Array, boolean> {
    await primeVoiceBudget(this.env);
    assertVoiceAllowed(this.env);
    const controller = new AbortController();
    this.controller = controller;
    const cancel = () => { controller.abort(); this.socket?.close(); };
    input.signal?.addEventListener("abort", cancel, { once: true });
    const timeout = setTimeout(cancel, 60_000);
    const started = Date.now();
    let firstByteMs: number | null = null;
    let received = 0;
    let usage: WireUsage | null = null;
    let transcript: string | undefined;
    let completed = false;
    let matched = false;
    let requested = false;
    const chunks: Uint8Array[] = [];
    try {
      input.signal?.throwIfAborted();
      if (this.closed) throw new TtsError("Voice session ended", 409);
      this.options.onBeforeAttempt?.();
      const ws = await this.connect(input, controller.signal);
      controller.signal.throwIfAborted();
      const id = "item_" + crypto.randomUUID().replaceAll("-", "").slice(0, 24);
      ws.send({ type: "conversation.item.create", item: {
        id, type: "message", role: "user", content: [{ type: "input_text", text: input.text }],
      } });
      // Keep successive reads independent and bill only the current line.
      ws.send({ type: "response.create", response: {
        conversation: "none", input: [{ type: "item_reference", id }],
        ...(this.options.maxOutputTokens && { max_output_tokens: this.options.maxOutputTokens }),
      } });
      ws.active = requested = true;
      const converter = ws.pcmu ? null : new SpeechPcm("pcm_16000");
      for (;;) {
        const event = await ws.next();
        controller.signal.throwIfAborted();
        if (event.type === "response.output_audio.delta" && event.delta) {
          const bytes = Uint8Array.from(atob(event.delta), c => c.charCodeAt(0));
          if (!received && bytes.byteLength) input.onFirstAudio?.();
          received += bytes.byteLength;
          firstByteMs ??= Date.now() - started;
          const chunk = converter ? converter.push(bytes) : bytes;
          if (chunk.length && hold) chunks.push(chunk);
          else if (chunk.length) yield chunk;
        } else if (event.type === "response.output_audio_transcript.done") {
          transcript = event.transcript;
        } else if (event.type === "response.done") {
          ws.active = false;
          usage = event.response?.usage ?? null;
          if (event.response?.status !== "completed") throw new TtsError("Speech output failed", 502);
          if (!received) throw Object.assign(new TtsError("Empty speech response", 502), { failure: "empty" });
          ws.send({ type: "conversation.item.delete", item_id: id });
          completed = true;
          matched = !!transcript?.trim()
            && normaliseSpeech(input.text, input.lang) === normaliseSpeech(transcript, input.lang);
          if (!matched) logDrift(input, transcript?.length ?? 0);
          if (matched) for (const chunk of chunks) {
            controller.signal.throwIfAborted();
            yield chunk;
          }
          return matched;
        }
      }
    } finally {
      if (!completed) this.socket?.close();
      clearTimeout(timeout);
      input.signal?.removeEventListener("abort", cancel);
      this.controller = undefined;
      if (usage || requested) {
        // A transport abort can precede response.done. Estimate that partial response from bytes actually received.
        const measuredAudio = Math.ceil(received / (input.format === "ulaw_8000" ? 8000 : 48000) * 20);
        const detail = usage?.output_token_details;
        const total = usage?.output_tokens ?? (detail?.audio_tokens ?? measuredAudio) + (detail?.text_tokens ?? 0);
        const audio = detail?.audio_tokens ?? (detail?.text_tokens === undefined ? total : total - detail.text_tokens);
        const billed = {
          input_tokens: usage?.input_tokens ?? Math.ceil((INSTRUCTIONS.length + input.text.length) / 3),
          input_token_details: usage?.input_token_details, output_tokens: total,
          output_token_details: { audio_tokens: Math.max(0, Math.min(total, audio)) },
        };
        const usageKnown = usage?.input_tokens !== undefined && usage.output_tokens !== undefined
          && (detail?.audio_tokens !== undefined || detail?.text_tokens !== undefined);
        await bookReaderAttempt(this.env, this.cfg.model, billed, input.userId, Date.now() - started,
          completed && !matched);
        input.onUsage?.(readerCost(billed), { tokensIn: billed.input_tokens, tokensOut: billed.output_tokens });
        this.options.onAttempt?.({ matched, firstByteMs, costUsd: readerCost(billed), usageKnown });
      }
    }
  }

  close() {
    this.closed = true;
    this.controller?.abort();
    this.socket?.close();
  }
}

export function openaiTts(env: EnvLike, options: ReaderOptions = {}): TtsProvider {
  const cfg = resolveRole("tts", env);
  if (cfg.provider !== "openai") throw new ModelError("Speech provider mismatch", "provider_blocked", 403);
  const openSession = () => new Reader(env, cfg, options);
  return {
    name: "openai", model: cfg.model, configured: !!cfg.apiKey, openSession,
    async *stream(input) {
      const reader = openSession();
      try { yield* reader.stream(input); } finally { reader.close(); }
    },
  };
}
