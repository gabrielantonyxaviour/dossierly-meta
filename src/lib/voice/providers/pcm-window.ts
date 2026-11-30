/** The latest ten seconds of mono PCM16 at 16 kHz. Frames retain their original order and boundaries. */
export class PcmWindow {
  private chunks: ArrayBuffer[] = [];
  private bytes = 0;
  static readonly maxBytes = 320_000;

  push(frame: ArrayBuffer): void {
    if (!frame.byteLength) return;
    if (frame.byteLength >= PcmWindow.maxBytes) {
      this.clear();
      frame = frame.slice(-PcmWindow.maxBytes);
    }
    this.chunks.push(frame);
    this.bytes += frame.byteLength;
    this.trimTo(PcmWindow.maxBytes);
  }

  trimTo(limit: number): void {
    while (this.bytes > limit) {
      const head = this.chunks[0];
      const remove = Math.min(this.bytes - limit, head.byteLength);
      if (remove === head.byteLength) this.chunks.shift();
      else this.chunks[0] = head.slice(remove);
      this.bytes -= remove;
    }
  }

  frames(): readonly ArrayBuffer[] { return this.chunks.slice(); }

  clear(): void {
    this.chunks = [];
    this.bytes = 0;
  }
}
