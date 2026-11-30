import "./assistant-nolive";
import { describe, expect, it, vi } from "vitest";
import { geminiTtsPrices } from "@/lib/config";
import { geminiStt, geminiTts } from "@/lib/voice/providers/gemini";
import type { FetchLike } from "@/lib/voice/providers/types";
import { FakeReaderSocket } from "./reader-socket";

const env = { GEMINI_API_KEY: "fixture" };
const line = { text: "Your appointment is confirmed.", lang: "en", role: "agent", format: "pcm_16000" } as const;
const body = (init?: RequestInit) => JSON.parse(String(init?.body));
const handlers = () => ({
  onSpeechStart: vi.fn(), onSpeechEnd: vi.fn(), onPartial: vi.fn(), onFinal: vi.fn(),
  onError: vi.fn(), onClose: vi.fn(),
});

function speech(fetchEvent?: object) {
  const data = Buffer.from(new Int16Array([3000, 0, -3000]).buffer).toString("base64");
  const event = fetchEvent ?? {
    candidates: [{
      content: { parts: [{ inlineData: { data, mimeType: "audio/L16;rate=24000" } }] }, finishReason: "STOP",
    }],
    usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 125 },
  };
  return new Response("data: " + JSON.stringify(event) + "\r\n\r\n");
}

describe("Gemini dedicated speech models", () => {
  it("transcribes inline audio with locale and vocabulary hints", async () => {
    const request = vi.fn<FetchLike>(async () => Response.json({
      candidates: [{ content: { parts: [{ audioTranscription: { text: "Dzień dobry", languageCode: "pl-PL" } }] } }],
      usageMetadata: { promptTokenCount: 250, candidatesTokenCount: 25 },
    }));
    const provider = geminiStt({ ...env, GEMINI_MODEL: "unused", GEMINI_STT_MODEL: "gemini-3.5-transcribe-001" });
    const answer = await provider.transcribe({
      bytes: Uint8Array.of(1), format: "wav", lang: "pl", keyterms: [" MOS ", "MOS"],
    }, request);
    expect(answer).toEqual({
      text: "Dzień dobry", language: "pl-PL", model: "gemini-3.5-transcribe-001", costUsd: 0.0008,
      tokens: { tokensIn: 250, tokensOut: 25 },
    });
    const [url, init] = request.mock.calls[0];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/" +
      "gemini-3.5-transcribe-001:generateContent");
    expect(body(init)).toEqual({
      contents: [{ role: "user", parts: [{ inlineData: { mimeType: "audio/wav", data: "AQ==" } }] }],
      generationConfig: { audioTranscriptionConfig: { mode: "VERBATIM", languageCodes: ["pl-PL"],
        customVocabulary: ["MOS"] } },
    });
  });

  it("keeps text model IDs out of voice requests and propagates HTTP status without provider detail", async () => {
    const provider = geminiStt({ ...env, GEMINI_STT_MODEL: "gemini-3.8-flash" });
    expect(provider.batchModel).toBe("gemini-3.5-transcribe");
    const failure = () => Promise.resolve(new Response("fixture provider detail", { status: 403 }));
    await expect(provider.transcribe({ bytes: Uint8Array.of(1), format: "mp3" }, failure))
      .rejects.toMatchObject({ status: 403, message: "Speech service returned an error" });
  });

  it.each([
    ["agent", "pcm_16000", "Kore", 4], ["official", "ulaw_8000", "Charon", 1],
  ] as const)("streams raw audio for %s and converts each PCM group to the transport format", async (role, format,
    voice, bytes) => {
    const request = vi.fn<FetchLike>(async () => speech());
    const onUsage = vi.fn();
    const provider = geminiTts(env, request);
    const result = await Array.fromAsync(provider.stream({ ...line, role, format, onUsage }));
    expect(result).toHaveLength(1);
    expect(result[0]).toHaveLength(bytes);
    const [url, init] = request.mock.calls[0];
    expect(url).toContain("/gemini-3.8-flash-lite-tts:streamGenerateContent?alt=sse");
    expect(body(init)).toEqual({
      contents: [{ role: "user", parts: [{ text: line.text }] }],
      generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { voice } },
        responseFormat: { audio: { mimeType: "AUDIO_L16", sampleRate: 24000 } } },
    });
    const prices = geminiTtsPrices();
    expect(onUsage).toHaveBeenCalledWith((7 * prices.input + 125 * prices.output) / 1e6,
      { tokensIn: 7, tokensOut: 125 });
  });

  it("reads the configured voice and fails an incomplete stream after the received audio", async () => {
    const request = vi.fn<FetchLike>(async () => speech({ candidates: [{ content: {
      parts: [{ inlineData: { mimeType: "audio/L16", data: "AAAAAAAA" } }],
    } }] }));
    const generator = geminiTts({ ...env, GEMINI_VOICE_AGENT: "Leda" }, request).stream(line);
    expect((await generator.next()).value).toHaveLength(4);
    await expect(generator.next()).rejects.toMatchObject({ status: 502 });
    expect(body(request.mock.calls[0][1]).generationConfig.speechConfig.voiceConfig).toEqual({ voice: "Leda" });
  });

  it("configures manual VAD, sends 100 ms of little-endian PCM per chunk, and distinguishes partials and finals",
    async () => {
      const ws = new FakeReaderSocket();
      const request = vi.fn<FetchLike>(async () =>
        Object.assign(new Response(null), { webSocket: ws }));
      const h = handlers();
      const live = geminiStt(env, request).live({ languageBias: ["uk"], keywords: ["MOS"] }, h);
      const pending = live.connect();
      await vi.waitFor(() => expect(ws.sent).toHaveLength(1));
      expect(request.mock.calls[0][0]).toContain("/ws/google.ai.generativelanguage.v1beta.");
      expect(ws.sent[0]).toEqual({ setup: {
        model: "models/gemini-3.5-transcribe-live", generationConfig: { responseModalities: ["TEXT"] },
        inputAudioTranscription: { mode: "VERBATIM", languageCodes: ["uk-UA"], customVocabulary: ["MOS"] },
        realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
      } });
      ws.emit({ setupComplete: {} });
      await pending;
      const pcm = new Int16Array(3200).fill(1200);
      live.send(pcm.buffer);
      live.send(new ArrayBuffer(12_800));
      expect(ws.sent[1]).toEqual({ realtimeInput: { activityStart: {} } });
      expect(ws.sent[2]).toEqual({ realtimeInput: { audio: {
        mimeType: "audio/pcm;rate=16000", data: Buffer.from(pcm.buffer, 0, 3200).toString("base64"),
      } } });
      expect(ws.sent.at(-1)).toEqual({ realtimeInput: { activityEnd: {} } });
      expect(h.onSpeechEnd).toHaveBeenCalledWith(200);
      ws.emit({ serverContent: { interimInputTranscription: { text: "до" } } });
      ws.emit({ serverContent: { inputTranscription: { text: "добре" } } });
      expect(h.onPartial).toHaveBeenCalledWith("до");
      expect(h.onFinal).toHaveBeenCalledWith("добре", "gemini-1");
      live.close();
      ws.emit({ serverContent: { inputTranscription: { text: "stale" } } });
      expect(h.onFinal).toHaveBeenCalledTimes(1);
    });

  it("closes a late upgrade after detaching during connection", async () => {
    let release!: (response: Response) => void;
    const ws = new FakeReaderSocket();
    const request = vi.fn(() => new Promise<Response>(resolve => { release = resolve; }));
    const live = geminiStt(env, request).live({ languageBias: [], keywords: [] }, handlers());
    const pending = live.connect();
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    live.close();
    release(Object.assign(new Response(), { webSocket: ws }));
    await expect(pending).rejects.toBeDefined();
    expect(ws.close).toHaveBeenCalledOnce();
    expect(ws.sent).toHaveLength(0);
  });
});
