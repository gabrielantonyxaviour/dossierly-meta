import { PcmWindow } from "../providers/pcm-window";
import type { LiveAsr } from "../providers/types";

/** Preserve early phone/mic frames while the session loads the case. Keep the recognizer alive across input stalls. */
export class Microphone {
  private early = new PcmWindow();
  private live?: LiveAsr;
  private closed = false;
  private lastInput = 0;
  private keepalive?: ReturnType<typeof setInterval>;
  private frames = 0;

  get sentMs() { return this.live?.sentMs ?? 0; }
  get stats() { return { asr: this.live?.state, ...this.live?.stats, audioIn: this.frames }; }

  connect(live: LiveAsr) {
    this.live = live;
    for (const frame of this.early.frames()) live.send(frame);
    this.early.clear();
    this.lastInput = Date.now();
    this.keepalive = setInterval(() => {
      if (live.isOpen && Date.now() - this.lastInput > 400) live.send(new ArrayBuffer(400 * 32));
    }, 400);
    return live.connect();
  }

  send(pcm: ArrayBuffer) {
    if (this.closed) return;
    this.frames++;
    this.lastInput = Date.now();
    if (this.live) this.live.send(pcm);
    else this.early.push(pcm);
  }

  close() {
    this.closed = true;
    clearInterval(this.keepalive);
    this.early.clear();
    this.live?.close();
  }
}
