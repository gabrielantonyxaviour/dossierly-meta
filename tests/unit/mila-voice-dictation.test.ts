import "./assistant-nolive";
import { expect, it, vi } from "vitest";
import { api } from "@/lib/client/api";
import { dictationLang, pcmToWav, wavBase64 } from "@/lib/voice/client/dictation-audio";

it("writes a mono 16 kHz PCM16 WAV with exact LE lengths and frame order", () => {
  const wav = pcmToWav([Uint8Array.of(0x34, 0x12).buffer, Uint8Array.of(0xff, 0x7f).buffer]);
  const bytes = new Uint8Array(wav);
  const v = new DataView(wav);
  expect([0, 8, 12, 36].map(i => String.fromCharCode(...bytes.slice(i, i + 4))))
    .toEqual(["RIFF", "WAVE", "fmt ", "data"]);
  expect([4, 16, 24, 28, 40].map(i => v.getUint32(i, true))).toEqual([40, 16, 16000, 32000, 4]);
  expect([20, 22, 32, 34].map(i => v.getUint16(i, true))).toEqual([1, 1, 2, 16]);
  expect([...bytes.slice(44)]).toEqual([52, 18, 255, 127]);
  expect(atob(wavBase64(wav)).length).toBe(48);
});

it("maps profile languages to ASR's dictation languages", () => {
  expect(["pl", "en-GB", "uk_UA", "HI", "ta-IN", "ru", null].map(dictationLang))
    .toEqual(["pl", "en", "uk", "hi", "ta", "en", "en"]);
});

it("posts just audio and language to ASR", async () => {
  const body = { status: "done", text: "Добрий день", ms: 12, model: "fake" };
  const fetch = vi.fn().mockResolvedValue(Response.json(body));
  vi.stubGlobal("fetch", fetch);
  await api.asrTranscribe("fixture", "uk");
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe("/api/asr");
  expect(JSON.parse(init.body)).toEqual({ audio: "fixture", lang: "uk" });
});
