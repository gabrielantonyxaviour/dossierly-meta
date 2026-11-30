/** Wrap signed little-endian, mono PCM16 samples in a WAV container. */
export function pcm16Wav(bytes: Uint8Array, rate = 16_000): ArrayBuffer {
  if (bytes.length % 2 !== 0) throw new Error("Incomplete PCM sample");
  const buffer = new ArrayBuffer(44 + bytes.length);
  const output = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const label = (offset: number, text: string) => output.set(new TextEncoder().encode(text), offset);
  label(0, "RIFF");
  view.setUint32(4, 36 + bytes.length, true);
  label(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  label(36, "data");
  view.setUint32(40, bytes.length, true);
  output.set(bytes, 44);
  return buffer;
}
