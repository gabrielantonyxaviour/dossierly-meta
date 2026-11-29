/** OpenAI raw PCM is signed little-endian mono at 24 kHz. Carry partial sample groups between network chunks. */
export class SpeechPcm {
  private carry = new Uint8Array(0);

  constructor(private format: "pcm_16000" | "ulaw_8000") {}

  push(chunk: Uint8Array): Uint8Array {
    const bytes = new Uint8Array(this.carry.length + chunk.length);
    bytes.set(this.carry);
    bytes.set(chunk, this.carry.length);
    const groups = Math.floor(bytes.length / 6);
    const input = new DataView(bytes.buffer);
    const pcm = this.format === "pcm_16000";
    const out = new Uint8Array(groups * (pcm ? 4 : 1));
    const view = new DataView(out.buffer);
    for (let i = 0; i < groups; i++) {
      const a = input.getInt16(i * 6, true);
      const b = input.getInt16(i * 6 + 2, true);
      const c = input.getInt16(i * 6 + 4, true);
      if (pcm) {
        // Integrate each 1.5-sample window, preserving its average amplitude.
        view.setInt16(i * 4, Math.round((2 * a + b) / 3), true);
        view.setInt16(i * 4 + 2, Math.round((b + 2 * c) / 3), true);
      } else {
        out[i] = mulaw(Math.round((a + b + c) / 3));
      }
    }
    this.carry = bytes.slice(groups * 6);
    return out;
  }
}

function mulaw(sample: number): number {
  const biased = Math.min(32635, Math.abs(sample)) + 132;
  const exponent = Math.floor(Math.log2(biased)) - 7;
  const mantissa = (biased >> (exponent + 3)) & 15;
  return ~(sample < 0 ? 128 | exponent << 4 | mantissa : exponent << 4 | mantissa) & 255;
}

/** Upsample each pair of microphone samples to three for the transcription socket. */
export class RealtimePcm {
  private last: number | undefined;

  encode(pcm: ArrayBuffer): string {
    const view = new DataView(pcm);
    let encoded = "";
    const le = (n: number) => String.fromCharCode(n & 255, (n >> 8) & 255);
    for (let i = 0; i + 1 < view.byteLength; i += 2) {
      const b = view.getInt16(i, true);
      if (this.last === undefined) this.last = b;
      else {
        const a = this.last;
        encoded += le(a) + le(Math.round((a + b) / 2)) + le(b);
        this.last = undefined;
      }
    }
    return btoa(encoded);
  }
}
