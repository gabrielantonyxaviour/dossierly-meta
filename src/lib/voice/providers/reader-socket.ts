import { z } from "zod";
import { TtsError } from "../server/tts";

export type OpenReaderSocket = (
  url: string, headers: Record<string, string>, signal: AbortSignal,
) => Promise<WebSocket>;

export const openWorkerSocket: OpenReaderSocket = async (url, headers, signal) => {
  const res = await fetch(url, { headers, signal });
  const ws = (res as Response & { webSocket?: WebSocket & { accept(): void } }).webSocket;
  if (!ws) {
    await res.body?.cancel().catch(() => undefined);
    throw new TtsError("Speech service refused the connection", 502, "provider_unavailable");
  }
  ws.accept();
  return ws;
};

const count = z.number().int().nonnegative();
export const UsageSchema = z.object({
  input_tokens: count.optional(),
  output_tokens: count.optional(),
  input_token_details: z.object({ cached_tokens: count.optional() }).optional(),
  output_token_details: z.object({ audio_tokens: count.optional(), text_tokens: count.optional() }).optional(),
});
export type WireUsage = z.infer<typeof UsageSchema>;
export type ReaderUsage = Required<Pick<WireUsage, "input_tokens" | "output_tokens">> & {
  input_token_details?: WireUsage["input_token_details"];
  output_token_details: { audio_tokens: number };
};

const EventSchema = z.object({
  type: z.string(), delta: z.string().optional(), transcript: z.string().optional(),
  response: z.object({ id: z.string().optional(), status: z.string(), usage: UsageSchema.nullish() }).optional(),
});
type ReaderEvent = z.infer<typeof EventSchema>;

/** Only one response may use this mailbox at a time. Close wakes a pending reader immediately. */
export class ReaderSocket {
  private events: ReaderEvent[] = [];
  private wake?: () => void;
  closed = false;
  active = false;
  private responseId?: string;
  private onMessage = (event: MessageEvent) => {
    try {
      const message = EventSchema.parse(JSON.parse(String(event.data)));
      if (message.type === "response.created") this.responseId = message.response?.id;
      if (message.type === "response.done") this.responseId = undefined;
      // Text transcript deltas and redundant events need no queue space.
      if (["session.updated", "error", "response.output_audio.delta",
        "response.output_audio_transcript.done", "response.done"].includes(message.type)) {
        this.events.push(message);
        this.wake?.();
      }
    } catch {
      this.close();
    }
  };
  private onClose = () => this.close();

  constructor(private ws: WebSocket, readonly voice: string, readonly pcmu: boolean) {
    ws.addEventListener("message", this.onMessage);
    ws.addEventListener("close", this.onClose);
    ws.addEventListener("error", this.onClose);
  }

  send(event: object) {
    this.ws.send(JSON.stringify(event));
  }

  async next(): Promise<ReaderEvent> {
    while (!this.events.length && !this.closed) {
      await new Promise<void>(resolve => {
        const timer = setTimeout(() => this.close(), 25_000);
        this.wake = () => { clearTimeout(timer); resolve(); };
      });
      this.wake = undefined;
    }
    const event = this.events.shift();
    if (!event || event.type === "error") throw new TtsError("Speech output was interrupted", 502);
    return event;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.active) {
      try {
        this.send({ type: "response.cancel", ...(this.responseId && { response_id: this.responseId }) });
      } catch { /* peer closed */ }
    }
    this.active = false;
    this.ws.removeEventListener("message", this.onMessage);
    this.ws.removeEventListener("close", this.onClose);
    this.ws.removeEventListener("error", this.onClose);
    try { this.ws.close(); } catch { /* peer closed */ }
    this.wake?.();
  }
}
