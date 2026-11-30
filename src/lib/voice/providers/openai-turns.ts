import type { AsrHandlers } from "./types";

type Turn = {
  id?: string;
  started: boolean;
  ended: boolean;
  endMs?: number;
  lastPartial: string;
};
type Result = { partial: string; final?: string; failed?: boolean };

/** Acknowledgments identify committed buffers in send order. Transcripts for those IDs can arrive in any order. */
export class TranscriptionTurns {
  private turns: Turn[] = [];
  private results = new Map<string, Result>();

  constructor(private h: AsrHandlers) {}

  start() {
    this.turns.push({ started: false, ended: false, lastPartial: "" });
    this.drain();
  }

  end(endMs: number) {
    const turn = this.turns.at(-1);
    if (turn) turn.endMs = endMs;
    this.drain();
  }

  acknowledge(id: string) {
    const turn = this.turns.find(t => !t.id && t.endMs !== undefined);
    if (turn) turn.id = id;
    this.drain();
  }

  update(id: string, kind: "delta" | "completed" | "failed", text: string) {
    const result = this.results.get(id) ?? { partial: "" };
    if (kind === "delta") result.partial += text;
    else if (kind === "completed") result.final = text.trim();
    else result.failed = true;
    this.results.set(id, result);
    this.drain();
  }

  get overloaded() { return this.turns.length > 32 || this.results.size > 32; }

  private drain() {
    while (this.turns.length) {
      const turn = this.turns[0];
      if (!turn.started) {
        turn.started = true;
        this.h.onSpeechStart();
      }
      // While exactly one utterance is in flight, its provisional caption can be shown during speech.
      // Only a commit acknowledgement authorizes a final.
      const single = this.turns.length === 1 && this.results.size === 1;
      const result = turn.id ? this.results.get(turn.id) : single ? this.results.values().next().value : undefined;
      if (result?.partial && result.partial !== turn.lastPartial) {
        turn.lastPartial = result.partial;
        this.h.onPartial(result.partial);
      }
      if (!turn.ended && turn.endMs !== undefined) {
        turn.ended = true;
        this.h.onSpeechEnd(turn.endMs);
      }
      if (!turn.id || !result || (result.final === undefined && !result.failed)) break;
      this.turns.shift();
      this.results.delete(turn.id);
      if (result.failed) this.h.onError("Speech recognition failed");
      else if (result.final) this.h.onFinal(result.final, turn.id);
    }
  }
}
