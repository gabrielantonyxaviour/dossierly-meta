import { pcm16Wav } from "../wav";

const languages = ["en", "pl", "uk", "hi", "ta"] as const;
export type DictationLang = typeof languages[number];

export function dictationLang(language?: string | null): DictationLang {
  const base = language?.trim().toLowerCase().split(/[-_]/)[0];
  return languages.find(code => code === base) ?? "en";
}

export function pcmToWav(frames: readonly ArrayBuffer[]) {
  const pcm = new Uint8Array(frames.reduce((total, frame) => total + frame.byteLength, 0));
  let offset = 0;
  for (const frame of frames) {
    pcm.set(new Uint8Array(frame), offset);
    offset += frame.byteLength;
  }
  return pcm16Wav(pcm);
}

export function wavBase64(wav: ArrayBuffer) {
  const bytes = new Uint8Array(wav);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
