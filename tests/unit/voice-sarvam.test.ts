import "./assistant-nolive";
import { expect, it, vi } from "vitest";
import { supportsLanguage } from "../../src/lib/voice/providers/langs";
import { sarvamStt, sarvamTts } from "../../src/lib/voice/providers/sarvam";

const env = { SARVAM_API_KEY: "offline-fixture", VOICE_STT_CHAIN: "sarvam", VOICE_TTS_CHAIN: "sarvam" };
it("matches Sarvam speech capabilities including locale subtags and omits unsupported requests", () => {
  expect(supportsLanguage("sarvam", "ta-IN", "tts")).toBe(true);
  expect(supportsLanguage("sarvam", "en-GB", "stt")).toBe(true);
  expect(supportsLanguage("sarvam", "uk", "tts")).toBe(false);
  expect(supportsLanguage("sarvam", "pl", "stt")).toBe(false);
  expect(supportsLanguage("sarvam", "as", "tts")).toBe(false);
  expect(supportsLanguage("sarvam", "as", "stt")).toBe(true);
  expect(supportsLanguage("gemini", "ta", "stt")).toBe(false);
  expect(supportsLanguage("gemini", "ta", "tts")).toBe(true);
  expect(supportsLanguage("gemini", "uk", "stt")).toBe(true);
  expect(supportsLanguage("gemini", "uk", "tts")).toBe(false);
});

it("uploads a clip with a documented model, locale, and JSON vocabulary field", async () => {
  const transcriber = sarvamStt(env, async (url, init) => {
    expect(url).toBe("https://api.sarvam.ai/speech-to-text");
    const form = init?.body as FormData;
    expect([form.get("model"), form.get("language_code"), form.get("keyterms")])
      .toEqual(["saaras:v4", "hi-IN", '["दूतावास"]']);
    return Response.json({ transcript: "स्वागत है", language_code: "hi-IN" });
  });
  const result = await transcriber.transcribe({ bytes: new Uint8Array(64), format: "wav", lang: "hi",
    keyterms: ["दूतावास"] });
  expect(result).toEqual({ text: "स्वागत है", model: "saaras:v4", language: "hi-IN" });
});

it("streams native 8 kHz mulaw and preserves upstream quota statuses", async () => {
  const tts = sarvamTts(env, async (url, init) => {
    expect(url).toBe("https://api.sarvam.ai/text-to-speech/stream");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: "bulbul:v4-flash", language_code: "ta-IN", output_audio_codec: "mulaw", speech_sample_rate: 8000,
    });
    return new Response(Uint8Array.of(23, 24));
  });
  const input = { lang: "ta", role: "agent", text: "வணக்கம்", format: "ulaw_8000" } as const;
  const chunks = [];
  for await (const chunk of tts.stream(input)) chunks.push(...chunk);
  expect(chunks).toEqual([23, 24]);
  const refused = sarvamTts(env, async () => new Response(null, { status: 402 }));
  await expect(refused.stream(input).next()).rejects.toMatchObject({ status: 402, failure: "quota" });
});

it("uses local VAD to open and finalize turns, and delivers interim and final events", async () => {
  const ws = Object.assign(new EventTarget(), { accept() {}, send: vi.fn(), close() {} });
  const h = { onSpeechStart: vi.fn(), onSpeechEnd: vi.fn(), onPartial: vi.fn(), onFinal: vi.fn(),
    onError: vi.fn(), onClose: vi.fn() };
  const client = sarvamStt(env, async url => {
    const params = new URL(url).searchParams;
    expect([params.get("model"), params.get("endpointing"), params.get("language_code")])
      .toEqual(["saaras:v4", "manual", "hi-IN"]);
    return Object.assign(new Response(null), { webSocket: ws });
  }).live({ languageBias: ["hi"], keywords: [] }, h);
  await client.connect();
  const frame = new Int16Array(1600).fill(3000).buffer;
  client.send(frame);
  client.send(frame);
  client.send(new ArrayBuffer(12800));
  const events = ws.send.mock.calls.map(([line]) => JSON.parse(line).event);
  expect(events).toEqual(["speech_start", "audio_input", "audio_input", "audio_input", "speech_end"]);
  for (const event of ["transcript.partial", "transcript.final"]) {
    ws.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ event, text: "स्वागत" }) }));
  }
  expect(h.onPartial).toHaveBeenCalledWith("स्वागत");
  expect(h.onFinal).toHaveBeenCalledWith("स्वागत", "sarvam-1");
  client.close();
});

it("delivers complete PCM16 samples when HTTP splits a sample between chunks", async () => {
  const tts = sarvamTts(env, async () => new Response(new ReadableStream({
    start(stream) {
      for (const part of [[1], [2, 3], [4]]) stream.enqueue(Uint8Array.from(part));
      stream.close();
    },
  })));
  const chunks = [];
  const input = { lang: "hi", role: "agent", text: "स्वागत", format: "pcm_16000" } as const;
  for await (const chunk of tts.stream(input)) {
    chunks.push([...chunk]);
  }
  expect(chunks).toEqual([[1, 2], [3, 4]]);
});

it("reads Tamil and Hindi with native Sarvam personas, never an English one", async () => {
  const { sarvamDefaultVoice } = await import("../../src/lib/voice/providers/sarvam");
  expect(sarvamDefaultVoice("agent", "ta")).toBe("gokul_ta_narration");
  expect(sarvamDefaultVoice("official", "ta-IN")).toBe("gokul_ta_narration");
  expect(sarvamDefaultVoice("agent", "hi")).toBe("ritu_hi_customer");
  expect(sarvamDefaultVoice("agent", "en")).toBe("shubh_enhi_ads");
});
