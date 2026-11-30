import "./assistant-nolive";
import { statusRequest } from "./helpers/status-request";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ModelError } from "@/lib/model/types";
import { freshLocalEnv } from "@/lib/server/local";
import { listRuns } from "@/lib/server/runs";
import { transcribeChain } from "@/lib/voice/providers/clip-chain";
import { getSttProvider, getTtsProvider } from "@/lib/voice/providers";
import { providerStatus, resetVoiceBreakers } from "@/lib/voice/providers/routing";
import { ttsChainSession } from "@/lib/voice/providers/tts-chain";
import type { SpeechProviderName, SpeechInput, SttProvider, TtsProvider } from "@/lib/voice/providers/types";
import { collectAudio } from "@/lib/voice/server/tts";
import { GET as status } from "@/app/api/status/route";
import * as environment from "@/lib/server/env";

beforeEach(() => resetVoiceBreakers());
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); resetVoiceBreakers(); });
const names = ["openai", "gemini", "elevenlabs", "sarvam"] as const;
const clip = { bytes: new Uint8Array(3200), format: "wav", lang: "en", userId: "caller" } as const;
const sentence = { text: "Pay 5 tomorrow.", format: "pcm_16000", lang: "en", role: "agent" } as const;
const fixtures = (name: SpeechProviderName) => ({ name, model: name + "-model", configured: true });

function recognizer(name: SpeechProviderName, transcribe: SttProvider["transcribe"]): SttProvider {
  return { ...fixtures(name), batchModel: name + "-clip", live: vi.fn(), transcribe };
}

it.each(["stt", "tts"] as const)("%s tries quota, auth and server failures in order, then recovers", async cap => {
  vi.useFakeTimers();
  const calls: string[] = [];
  const statuses = [402, 401, 503, 200];
  function attempt(name: typeof names[number]) {
    calls.push(name);
    const status = statuses[names.indexOf(name)];
    if (status >= 400) throw new ModelError("Request refused", "provider_unavailable", status);
  }
  const out = { model: "actual", language: "en", text: "test" };
  const stt = names.map(name => recognizer(name, async () => { attempt(name); return out; }));
  const tts = names.map(name => ({
    ...fixtures(name), async *stream() { attempt(name); yield Uint8Array.of(7); },
  }));
  if (cap === "stt") expect(await transcribeChain({}, stt, clip)).toMatchObject({ provider: "sarvam" });
  else expect(await collectAudio(ttsChainSession({}, tts).stream(sentence))).toEqual(Uint8Array.of(7));
  expect(calls).toEqual(names);
  const ok = () => stt.map(p => providerStatus(p, cap === "tts" ? "tts_stream" : "stt").ok);
  expect(ok()).toEqual([false, false, true, true]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(ok()).toEqual([false, false, true, true]);
  await vi.advanceTimersByTimeAsync(3_540_000);
  expect(ok()).toEqual([true, true, true, true]);
});

it.each(["stt", "tts"] as const)("%s aborts a stalled request and continues on the deadline", async cap => {
  vi.useFakeTimers();
  let stalled: AbortSignal | undefined;
  const hang = (signal?: AbortSignal) => {
    stalled = signal;
    return new Promise<never>(() => {});
  };
  const result = { model: "fallback", text: "fixture", language: "en" };
  const a = recognizer("openai", async c => hang(c.signal));
  const b = recognizer("gemini", async () => result);
  const run = cap === "stt" ? transcribeChain({}, [a, b], clip) : collectAudio(ttsChainSession({}, [
    { ...fixtures("openai"), async *stream(input) { yield await hang(input.signal); } },
    { ...fixtures("gemini"), async *stream() { yield Uint8Array.of(1); } },
  ]).stream(sentence));
  await vi.advanceTimersByTimeAsync(cap === "stt" ? 33 : 7999);
  expect(stalled?.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await run;
  expect(stalled?.aborted).toBe(true);
  expect(providerStatus(a, cap === "tts" ? "tts_stream" : "stt").ok).toBe(true);
});

it("keeps a guarded reading on OpenAI once raw audio arrives before the startup deadline", async () => {
  vi.useFakeTimers();
  const stream = async function* (input: SpeechInput) {
    input.onFirstAudio?.();
    await new Promise(resolve => setTimeout(resolve, 5000));
    yield Uint8Array.of(1);
  };
  const run = collectAudio(ttsChainSession({}, [{ ...fixtures("openai"), stream }]).stream(sentence));
  await vi.advanceTimersByTimeAsync(5000);
  expect(await run).toEqual(Uint8Array.of(1));
});

it("never sends the rest of a playing sentence to another provider", async () => {
  const first: TtsProvider = {
    ...fixtures("openai"), async *stream() { yield Uint8Array.of(1); throw new TypeError("network failure"); },
  };
  const second: TtsProvider = { ...fixtures("gemini"), stream: vi.fn() };
  const stream = ttsChainSession({}, [first, second]).stream(sentence);
  expect((await stream.next()).value).toEqual(Uint8Array.of(1));
  await expect(stream.next()).rejects.toThrow();
  expect(second.stream).not.toHaveBeenCalled();
  expect(providerStatus(first, "tts_stream")).toMatchObject({ ok: true, lastFailure: "network" });
});

it("skips unsupported Polish and attributes real adapter requests and hops", async () => {
  const env = freshLocalEnv({
    VOICE_STT_CHAIN: "openai,sarvam,gemini", OPENAI_API_KEY: "fixture", SARVAM_API_KEY: "fixture",
    GEMINI_API_KEY: "fixture",
  });
  const f = vi.fn().mockResolvedValueOnce(new Response(null, { status: 429 })).mockResolvedValueOnce(Response.json({
    candidates: [{ content: { parts: [{ audioTranscription: { text: "sensitive sentence" } }] } }],
  }));
  expect(await getSttProvider(env).transcribe({ ...clip, lang: "pl" }, f)).toMatchObject({ provider: "gemini" });
  const hosts = f.mock.calls.map(([url]) => new URL(url).host);
  expect(hosts).toEqual(["api.openai.com", "generativelanguage.googleapis.com"]);
  const runs = await listRuns(env, clip.userId);
  expect(runs.map(r => r.feature).sort()).toEqual(["stt", "voice_attempt", "voice_attempt", "voice_attempt"]);
  expect(runs.find(r => r.feature === "stt")?.provider).toBe("gemini");
  const rows = await env.DB.prepare("SELECT what, detail FROM ledger ORDER BY seq").all();
  expect(JSON.stringify(rows.results)).not.toContain("sensitive sentence");
  expect(rows.results.map(row => row.what)).toEqual(["gemini-3.5-transcribe"]);
});

it("publishes ordered availability and safe configuration warnings through the status endpoint", async () => {
  const env = freshLocalEnv({
    VOICE_TTS_CHAIN: "gemini,unknown,sarvam", GEMINI_API_KEY: "fixture", SARVAM_API_KEY: "",
    VOICE_STT_PROVIDER: "elevenlabs", ELEVENLABS_API_KEY: "",
  });
  vi.spyOn(environment, "getEnv").mockReturnValue(env);
  const body = await (await status(await statusRequest(env, "admin"))).json();
  expect(body.voice).toMatchObject({
    tts: [{ name: "openai" }, { name: "gemini", ok: true }, { name: "elevenlabs" }, { name: "sarvam", ok: false }],
    config_invalid: ["VOICE_TTS_CHAIN"], stt: [{ name: "elevenlabs", ok: false }],
    configWarning: { stt: false, tts: true },
  });
  expect(getTtsProvider(env).name).toBe("gemini");
  expect(JSON.stringify(body.voice)).not.toMatch(/unknown|fixture/);
});

it("distinguishes a temporary request limit from exhausted quota and never returns the upstream message", async () => {
  vi.useFakeTimers();
  const provider = getSttProvider({ VOICE_STT_PROVIDER: "openai", OPENAI_API_KEY: "fixture" });
  const f = async () => Response.json({
    error: { code: "rate_limit_exceeded", message: "private upstream error" },
  }, { status: 429 });
  await expect(provider.transcribe(clip, f)).rejects.toMatchObject({ status: 429, message: "Speech service is busy" });
  const p = fixtures("openai");
  expect(providerStatus(p)).toMatchObject({ state: "cooling:rate_limit", until: Date.now() + 30_000 });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(providerStatus(p).ok).toBe(true);
});

it("keeps text containing digits intact when OpenAI refuses and the dedicated Gemini reader serves it", async () => {
  const env = freshLocalEnv({
    VOICE_TTS_CHAIN: "openai,gemini", OPENAI_API_KEY: "fixture", GEMINI_API_KEY: "fixture",
  });
  const event = { candidates: [{
    finishReason: "STOP", content: { parts: [{ inlineData: { data: "AQABAAEA", mimeType: "audio/L16" } }] },
  }] };
  const f = vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(new Response("data: " + JSON.stringify(event) + "\n\n"));
  vi.stubGlobal("fetch", f);
  try {
    const bytes = await collectAudio(getTtsProvider(env).stream({ ...sentence, userId: clip.userId }));
    expect(bytes).toHaveLength(4);
    expect(JSON.parse(f.mock.calls[1][1].body).contents[0].parts).toEqual([{ text: sentence.text }]);
    const runs = await listRuns(env, clip.userId);
    expect(runs.map(r => [r.feature, r.provider])).toEqual(expect.arrayContaining([
      ["tts", "gemini"], ["voice_attempt", "gemini"],
    ]));
  } finally { vi.unstubAllGlobals(); }
});
