import "./assistant-nolive";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openaiStt } from "@/lib/voice/providers/openai-stt";
import type { AsrHandlers } from "@/lib/voice/providers/types";

class MockSocket extends EventTarget {
  sent: string[] = [];
  accept() {}
  close() {}
  send(msg: string) { this.sent.push(msg); }
  emit(type: string, payload: object = {}) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ type, ...payload }) }));
  }
}

const prefix = "conversation.item.input_audio_transcription.";
const env = { VOICE_STT_PROVIDER: "openai", OPENAI_API_KEY: "offline-fixture" };

async function start(languages: string[], overrides = {}) {
  const ws = new MockSocket();
  const response = Object.assign(new Response(null), { webSocket: ws });
  const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetcher);
  const events: string[] = [];
  const handlers: AsrHandlers = {
    onSpeechStart() { events.push("start"); },
    onSpeechEnd(ms) { events.push("end " + ms); },
    onPartial(text) { events.push("partial " + text); },
    onFinal(text, id) { events.push(id + " " + text); },
    onError() { events.push("error"); },
    onClose() { events.push("close"); },
  };
  const live = openaiStt({ ...env, ...overrides }).live({ languageBias: languages, keywords: ["Mazowsze"] }, handlers);
  await live.connect();
  return { ws, live, fetcher, events };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("OpenAI realtime transcription", () => {
  it("opens a transcription-only socket and waits for configuration before streaming at 24 kHz", async () => {
    const { ws, live, fetcher } = await start(["pl", "en", "zz", "pl"]);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/realtime?intent=transcription");
    expect(new Headers(init.headers).get("Upgrade")).toBe("websocket");
    expect(new Headers(init.headers).has("Authorization")).toBe(true);
    expect(JSON.parse(ws.sent[0])).toEqual({
      type: "session.update", session: { type: "transcription", audio: { input: {
        format: { type: "audio/pcm", rate: 24000 }, turn_detection: null,
        transcription: {
          model: "gpt-live-transcribe", languages: ["pl", "en"], keywords: ["Mazowsze"], delay: "low",
          prompt: "A conversation about Polish public offices, appointments and residence documents.",
        },
      } } },
    });
    live.send(new ArrayBuffer(3200));
    expect(ws.sent).toHaveLength(1);
    ws.emit("session.updated");
    const appended = JSON.parse(ws.sent[1]);
    expect(appended.type).toBe("input_audio_buffer.append");
    expect(atob(appended.audio)).toHaveLength(4800);
    expect(live.sentMs).toBe(100);
    live.close();
    expect(live.isOpen).toBe(false);
  });

  it("commits each local speech end and releases finals by acknowledged item ID, including early finals", async () => {
    const { ws, live, events } = await start(["pl", "uk"], { OPENAI_STT_LIVE_MODEL: "live-snapshot" });
    expect(JSON.parse(ws.sent[0]).session.audio.input.transcription.model).toBe("live-snapshot");
    const speech = new Int16Array(16 * 160).fill(1600).buffer;
    const silence = new Int16Array(16 * 400).buffer;
    ws.emit("session.updated");
    live.send(speech);
    ws.emit(prefix + "delta", { item_id: "first", delta: "Dzień" });
    ws.emit(prefix + "delta", { item_id: "first", delta: " dobry" });
    live.send(silence);
    live.send(silence);
    ws.emit("input_audio_buffer.committed", { item_id: "first" });
    live.send(speech);
    live.send(silence);
    const commits = ws.sent.map(s => JSON.parse(s)).filter(e => e.type === "input_audio_buffer.commit");
    expect(commits).toEqual([{ type: "input_audio_buffer.commit" }, { type: "input_audio_buffer.commit" }]);
    ws.emit(prefix + "completed", { item_id: "second", transcript: "Proszę." });
    ws.emit(prefix + "completed", { item_id: "other", transcript: "Unknown item." });
    ws.emit(prefix + "completed", { item_id: "first", transcript: "Dzień dobry." });
    expect(events).not.toContain("second Proszę.");
    ws.emit("input_audio_buffer.committed", { item_id: "second" });
    expect(events).toEqual(["start", "partial Dzień", "partial Dzień dobry", "end 160",
      "first Dzień dobry.", "start", "end 1120", "second Proszę."]);
    live.close();
    ws.emit(prefix + "failed", { item_id: "first" });
    expect(events.at(-1)).toBe("close");
  });
});
