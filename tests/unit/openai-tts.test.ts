import "./assistant-nolive";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openaiTts } from "@/lib/voice/providers/openai-tts";
import { normaliseSpeech, requiresVerbatim } from "@/lib/voice/providers/verbatim";
import { collectAudio } from "@/lib/voice/server/tts";
import { resetTtsBudget, ttsCharsToday } from "@/lib/voice/server/tts-budget";
import { freshLocalEnv } from "@/lib/server/local";
import { listRuns } from "@/lib/server/runs";
import { FakeReaderSocket } from "./reader-socket";

const env = { OPENAI_API_KEY: "offline-fixture", VOICE_TTS_PROVIDER: "openai" };
const line = { text: "Pay 2 zł.", lang: "en", role: "agent", format: "pcm_16000" } as const;
const dummy = (ws: FakeReaderSocket) => ws as unknown as WebSocket;
const audio = Uint8Array.of(1, 0, 2, 0, 3, 0);
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(resetTtsBudget);
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("verbatim voice", () => {
  it("normalises superficial differences and small spoken numbers while preserving amounts, signs and names", () => {
    expect(normaliseSpeech("PAY 2 zł!")).toBe(normaliseSpeech(" Pay two zł. "));
    expect(normaliseSpeech("dwa", "pl")).toBe(normaliseSpeech("2", "pl"));
    for (const [a, b] of [["1.20", "120"], ["-2", "2"], ["10 zł", "10 $"], ["Łukasz", "Lukasz"]]) {
      expect(normaliseSpeech(a)).not.toBe(normaliseSpeech(b));
    }
    expect(normaliseSpeech("− 2 zł")).toBe(normaliseSpeech("-2 zł"));
    expect(normaliseSpeech("- $2")).not.toBe(normaliseSpeech("$2"));
    expect(normaliseSpeech("− PLN 2")).not.toBe(normaliseSpeech("PLN 2"));
    expect(normaliseSpeech("two", "pl")).not.toBe(normaliseSpeech("dwa", "pl"));
    expect(requiresVerbatim("Piątego listopada", "pl")).toBe(true);
    expect(requiresVerbatim("Pięć złotych.", "pl")).toBe(true);
    for (const [lang, text] of [
      ["en", "Pay twenty thousand."], ["pl", "Termin jutro."], ["hi", "कल पचास हजार।"],
      ["uk", "Двадцять тисяч."], ["ta", "நாளை இருபது ஆயிரம்."],
    ]) expect(requiresVerbatim(text, lang)).toBe(true);
    expect(requiresVerbatim("La cita es el lunes.", "es")).toBe(true);
    expect(requiresVerbatim("Piątego listopada.", "auto")).toBe(true);
    expect(requiresVerbatim("Dwieście złotych.", "auto")).toBe(true);
    expect(requiresVerbatim("Your passport, please.")).toBe(false);
  });

  it("holds critical audio until a successful transcript check and closes a one-shot socket", async () => {
    const ws = new FakeReaderSocket();
    const onAttempt = vi.fn();
    const openSocket = vi.fn(async () => dummy(ws));
    const reader = openaiTts(env, { openSocket, onAttempt }).stream(line);
    let released = false;
    const first = reader.next().then(result => { released = true; return result; });
    await vi.waitFor(() => expect(ws.sent.some(e => e.type === "response.create")).toBe(true));
    ws.audio(audio.subarray(0, 1));
    ws.audio(audio.subarray(1));
    await tick();
    expect(released).toBe(false);
    ws.finish("Pay two zł");
    expect((await first).value).toEqual(Uint8Array.of(1, 0, 3, 0));
    expect((await reader.next()).done).toBe(true);
    expect(onAttempt).toHaveBeenCalledWith(expect.objectContaining({ matched: true, usageKnown: true }));
    expect(ws.close).toHaveBeenCalledOnce();
    expect(openSocket.mock.calls[0]).toEqual([
      "https://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini",
      expect.objectContaining({ Upgrade: "websocket" }), expect.anything(),
    ]);
    expect(ws.sent[0]).toMatchObject({ type: "session.update", session: {
      output_modalities: ["audio"], instructions: expect.stringContaining("word for word"),
      audio: { output: { voice: "marin", format: { type: "audio/pcm", rate: 24000 } } },
    } });
  });

  it("retries a critical mismatch once in a fresh response and releases neither reading", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const ws = new FakeReaderSocket();
    ws.onResponse = () => { ws.audio(audio); ws.finish("Pay ten zł"); };
    const onAttempt = vi.fn();
    const reader = openaiTts(env, { openSocket: async () => dummy(ws), onAttempt }).stream(line);
    await expect(reader.next()).rejects.toMatchObject({ code: "tts_drift" });
    expect(ws.sent.filter(e => e.type === "response.create")).toHaveLength(2);
    expect(onAttempt).toHaveBeenCalledTimes(2);
    expect((await ttsCharsToday(env)).used).toBe(2 * line.text.length);
  });

  it("releases the corrected retry and accepts token totals with no breakdown", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const ws = new FakeReaderSocket();
    let attempt = 0;
    ws.onResponse = () => {
      if (++attempt === 1) {
        ws.audio(Uint8Array.of(1, 1));
        ws.finish("Wrong.");
        return;
      }
      ws.audio(Uint8Array.of(2, 2));
      ws.emit({ type: "response.output_audio_transcript.done", transcript: line.text });
      ws.emit({ type: "response.done", response: {
        status: "completed", usage: { input_tokens: 10, output_tokens: 50 },
      } });
    };
    const onAttempt = vi.fn();
    const reader = openaiTts(env, { openSocket: async () => dummy(ws), onAttempt });
    expect(await collectAudio(reader.stream({ ...line, format: "ulaw_8000" }))).toEqual(Uint8Array.of(2, 2));
    expect(onAttempt.mock.calls.map(([result]) => [result.matched, result.usageKnown])).toEqual([
      [false, true], [true, false],
    ]);
  });

  it("streams a digit-free sentence before its transcript and meters drift without logging content", async () => {
    const db = freshLocalEnv(env);
    const ws = new FakeReaderSocket();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    ws.onResponse = () => ws.audio(audio);
    const reader = openaiTts(db, { openSocket: async () => dummy(ws) }).stream({
      ...line, text: "Passport please.", userId: "reader",
    });
    expect((await reader.next()).value).toHaveLength(4);
    ws.finish("Yes.");
    expect((await reader.next()).done).toBe(true);
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.parse(warn.mock.calls[0][0])).toEqual({
      at: "tts_drift", lang: "en", expectedLength: 16, actualLength: 4,
    });
    expect(await listRuns(db, "reader")).toMatchObject([{ feature: "tts_drift", costUsd: 0.001006 }]);
  });

  it("serialises concurrent lines, requests native phone audio, and rotates for a new voice", async () => {
    const sockets: FakeReaderSocket[] = [];
    const reader = openaiTts({ ...env, OPENAI_VOICE_OFFICIAL: "echo" }, { openSocket: async () => {
      const ws = new FakeReaderSocket();
      ws.onResponse = () => { ws.audio(Uint8Array.of(125)); ws.finish("Hello."); };
      sockets.push(ws);
      return dummy(ws);
    } }).openSession!();
    const input = { ...line, text: "Hello.", format: "ulaw_8000" as const };
    const parts = await Promise.all([collectAudio(reader.stream(input)), collectAudio(reader.stream(input))]);
    expect(parts.map(p => [...p])).toEqual([[125], [125]]);
    expect(sockets).toHaveLength(1);
    await collectAudio(reader.stream({ ...input, role: "official" }));
    expect(sockets).toHaveLength(2);
    expect(sockets[0].close).toHaveBeenCalledOnce();
    expect(sockets[1].sent[0]).toMatchObject({ session: {
      audio: { output: { voice: "echo", format: { type: "audio/pcmu" } } },
    } });
    reader.close();
    expect(sockets[1].close).toHaveBeenCalledOnce();
  });

  it("sends response.cancel and closes on abort before a guarded sentence is released", async () => {
    const ws = new FakeReaderSocket();
    const abort = new AbortController();
    const result = openaiTts(env, { openSocket: async () => dummy(ws) }).stream({ ...line, signal: abort.signal });
    const pending = result.next();
    await vi.waitFor(() => expect(ws.sent.some(e => e.type === "response.create")).toBe(true));
    ws.audio(audio);
    abort.abort();
    await expect(pending).rejects.toBeDefined();
    expect(ws.sent.at(-1)).toEqual({ type: "response.cancel" });
    expect(ws.close).toHaveBeenCalledOnce();
  });

  it("applies the kill switch and character cap and refunds a refused handshake", async () => {
    const mock = vi.fn(async () => new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", mock);
    await expect(collectAudio(openaiTts({ ...env, MODELS_DISABLED: "1" }).stream(line)))
      .rejects.toMatchObject({ code: "models_disabled" });
    await expect(collectAudio(openaiTts({ ...env, ELEVENLABS_DAILY_CHAR_CAP: "1" }).stream(line)))
      .rejects.toMatchObject({ code: "tts_cap" });
    expect(mock).not.toHaveBeenCalled();
    await expect(collectAudio(openaiTts(env).stream(line))).rejects.toMatchObject({ code: "provider_unavailable" });
    expect((await ttsCharsToday(env)).used).toBe(0);
  });
});
