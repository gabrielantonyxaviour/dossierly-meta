import "./assistant-nolive";
import { beforeEach, expect, it, vi } from "vitest";
import { chainLive } from "@/lib/voice/providers/live-chain";
import { ModelError } from "@/lib/model/types";
import type { AsrHandlers, LiveAsr, SpeechProviderName, SttProvider } from "@/lib/voice/providers/types";

const hooks = vi.hoisted(() => ({
  markFailure: vi.fn(() => "network"), recordHop: vi.fn(), skipReason: vi.fn(),
  settleLiveLeg: vi.fn(),
}));
vi.mock("@/lib/voice/providers/routing", () => hooks);
vi.mock("@/lib/voice/providers/live-meter", () => hooks);

const handlers = () => ({
  onSpeechStart: vi.fn(), onPartial: vi.fn(), onFinal: vi.fn(), onSpeechEnd: vi.fn(),
  onError: vi.fn(), onClose: vi.fn(), onTurnLost: vi.fn(),
});
const opts = { languageBias: ["en"], keywords: [] };
const delayed = () => {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

function recognizer(name: SpeechProviderName, connect = () => Promise.resolve()) {
  let events!: AsrHandlers;
  const live: LiveAsr = {
    connect: vi.fn(connect), send: vi.fn(), close: vi.fn(() => events.onClose()),
    isOpen: true, state: "ready", sentMs: 0, stats: { sent: 0, received: 0, dropped: 0, last: "" },
  };
  const provider: SttProvider = {
    name, configured: true, model: name, batchModel: name,
    transcribe: vi.fn(), live: vi.fn((_opts, h) => { events = h; return live; }),
  };
  return { provider, live, events: () => events };
}
beforeEach(() => { vi.clearAllMocks(); });

it("replays ten seconds in order after an upgrade failure and another failure before a transcript", async () => {
  const upgrade = delayed();
  const a = recognizer("openai", () => upgrade.promise);
  const b = recognizer("gemini");
  const c = recognizer("elevenlabs");
  const events = handlers();
  const chain = chainLive({}, [a.provider, b.provider, c.provider], opts, events, "caller");
  const ready = chain.connect();
  const loud = new Int16Array(16_000).fill(6000).buffer;
  for (let i = 0; i < 12; i++) chain.send(loud);
  const error = new ModelError("Refused", "provider_unavailable", 401);
  upgrade.reject(error);
  await ready;
  expect(a.live.send).not.toHaveBeenCalled();
  expect(b.live.send).toHaveBeenCalledTimes(10);
  expect(hooks.markFailure).toHaveBeenCalledWith("stt", "openai", error);
  b.events().onSpeechStart();
  b.events().onError("Audio and text are never logged", 429);
  b.events().onClose();
  const silence = new Int16Array(16_000).buffer;
  chain.send(silence);
  await vi.waitFor(() => expect(c.live.send).toHaveBeenCalledTimes(10));
  expect(c.live.send).toHaveBeenLastCalledWith(silence);
  b.events().onFinal("stale", "old");
  c.events().onSpeechStart();
  c.events().onFinal("Accepted", "new");
  expect(events.onSpeechStart).toHaveBeenCalledTimes(1);
  expect(events.onFinal.mock.calls).toEqual([["Accepted", "new"]]);
  expect(hooks.recordHop).toHaveBeenCalledTimes(2);
  expect(events.onError).not.toHaveBeenCalled();
  chain.close();
});

it("drops the remainder of an interrupted partial and switches provider for the next turn", async () => {
  const a = recognizer("openai");
  const b = recognizer("gemini");
  const events = handlers();
  const chain = chainLive({}, [a.provider, b.provider], opts, events);
  await chain.connect();
  const speech = new Int16Array(16 * 150).fill(3000).buffer;
  chain.send(speech);
  a.events().onPartial("unfinished");
  a.events().onClose();
  chain.send(speech);
  await vi.waitFor(() => expect(b.live.connect).toHaveBeenCalledOnce());
  expect(b.live.send).not.toHaveBeenCalled();
  chain.send(new ArrayBuffer(32 * 400));
  chain.send(speech);
  b.events().onFinal("New turn", "new");
  expect(events.onTurnLost).toHaveBeenCalledOnce();
  expect(events.onFinal.mock.calls).toEqual([["New turn", "new"]]);
  expect(b.live.send).toHaveBeenCalledTimes(1);
  chain.close();
});

it("cancels an in-flight connection and ignores its late callbacks without opening another provider", async () => {
  const pending = delayed();
  const a = recognizer("openai", () => pending.promise);
  const b = recognizer("gemini");
  const events = handlers();
  const chain = chainLive({}, [a.provider, b.provider], opts, events);
  const ready = chain.connect();
  chain.close();
  await ready;
  pending.resolve();
  a.events().onFinal("Late", "late");
  expect(b.live.connect).not.toHaveBeenCalled();
  expect(a.live.close).toHaveBeenCalledOnce();
  expect(events.onFinal).not.toHaveBeenCalled();
  expect(events.onError).not.toHaveBeenCalled();
});

it("reports one plain error if every remaining provider fails after the initial upgrade", async () => {
  const a = recognizer("openai");
  const b = recognizer("gemini", () => Promise.reject(new TypeError("private failure detail")));
  const events = handlers();
  const chain = chainLive({}, [a.provider, b.provider], opts, events);
  await chain.connect();
  a.events().onClose();
  await vi.waitFor(() => expect(events.onError.mock.calls).toEqual([["Speech recognition is unavailable"]]));
  expect(chain.isOpen).toBe(false);
  chain.close();
});
