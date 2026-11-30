import { vi } from "vitest";

export class FakeReaderSocket extends EventTarget {
  sent: Array<Record<string, unknown>> = [];
  close = vi.fn(() => this.dispatchEvent(new Event("close")));
  accept = vi.fn();
  onResponse?: () => void;

  send(data: string) {
    const event = JSON.parse(data);
    this.sent.push(event);
    if (event.type === "session.update") this.emit({ type: "session.updated" });
    if (event.type === "response.create") this.onResponse?.();
  }

  emit(event: object) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(event) }));
  }

  audio(bytes = new Uint8Array(48_000)) {
    this.emit({ type: "response.output_audio.delta", delta: Buffer.from(bytes).toString("base64") });
  }

  finish(transcript: string) {
    this.emit({ type: "response.output_audio_transcript.done", transcript });
    this.emit({ type: "response.done", response: {
      status: "completed", usage: {
        input_tokens: 10, output_tokens: 50, output_token_details: { audio_tokens: 50, text_tokens: 0 },
      },
    } });
  }
}

export function scriptedFetch(transcripts: string[]) {
  return vi.fn(async () => {
    const ws = new FakeReaderSocket();
    ws.onResponse = () => { ws.audio(); ws.finish(transcripts.shift() ?? ""); };
    return { webSocket: ws } as unknown as Response;
  });
}
