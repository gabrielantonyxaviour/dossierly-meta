import "./assistant-nolive";
import { statusRequest } from "./helpers/status-request";
import { readFileSync } from "node:fs";
import { parseConfigFileTextToJson } from "typescript";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/status/route";
import * as environment from "@/lib/server/env";
import { freshLocalEnv } from "@/lib/server/local";
import { CAPS, parseChain, SPEECH_PROVIDERS } from "@/lib/voice/providers/chain";
import { getSttProvider, getTtsProvider } from "@/lib/voice/providers";
import { recordFailure, resetVoiceBreakers } from "@/lib/voice/providers/cooldown";
import { voiceConfig } from "@/lib/voice/providers/override";
import { collectAudio } from "@/lib/voice/server/tts";

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); resetVoiceBreakers(); });

it("resolves feature and language, feature, language, base and built-in in order", () => {
  const env: Record<string, string> = { VOICE_TTS_STREAM_CHAIN_CALL_TA: "sarvam", VOICE_TTS_STREAM_CHAIN_CALL: "gemini",
    VOICE_TTS_STREAM_CHAIN_TA: "elevenlabs", VOICE_TTS_STREAM_CHAIN: "openai" };
  for (const [key, name] of Object.entries(env)) {
    expect(parseChain(env, "tts_stream", "ta-IN", "CALL").names).toEqual([name]);
    delete env[key];
  }
  expect(parseChain(env, "tts_stream", "ta", "CALL").names).toEqual(SPEECH_PROVIDERS);
});

it.each(["", "openai,", "gemini,gemini", "openai,bogus", "cascade"])("discards the entire invalid chain", raw => {
  expect(parseChain({ VOICE_TTS_CHAIN: raw }, "tts")).toEqual({ names: [...SPEECH_PROVIDERS], warning: true });
});

it("reports an unknown key once without logging its value or failing the status request", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const env = Object.assign(freshLocalEnv(), { VOICE_TYPO: "private-value", VOICE_TTS_CHAIN: "sarvam" });
  vi.spyOn(environment, "getEnv").mockReturnValue(env);
  const response = await GET(await statusRequest(env, "admin"));
  expect(response.status).toBe(200);
  const { voice } = await response.json();
  expect(voice.config_invalid).toEqual(["VOICE_TYPO"]);
  expect(voice.capabilities.tts.chain).toEqual(["sarvam"]);
  expect(warn.mock.calls).toEqual([["config_invalid", "VOICE_TYPO"]]);
  expect(JSON.stringify(voice)).not.toContain("private-value");
});

it("coalesces KV reads, refreshes at 60 seconds and rejects an override containing non-voice keys", async () => {
  vi.useFakeTimers();
  const env = freshLocalEnv({ VOICE_TTS_CHAIN: "sarvam" });
  const get = vi.spyOn(env.CACHE, "get");
  await env.CACHE.put("voice:config", JSON.stringify({ VOICE_TTS_CHAIN: "gemini" }));
  const [config] = await Promise.all([voiceConfig(env), voiceConfig(env)]);
  expect(parseChain(config.env, "tts").names).toEqual(["gemini"]);
  expect(get).toHaveBeenCalledTimes(1);
  await env.CACHE.put("voice:config", JSON.stringify({ VOICE_TTS_CHAIN: "openai", OPENAI_API_KEY: "fake" }));
  await vi.advanceTimersByTimeAsync(59_999);
  expect((await voiceConfig(env)).override_invalid).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  vi.spyOn(environment, "getEnv").mockReturnValue(env);
  const { voice } = await (await GET(await statusRequest(env, "admin"))).json();
  expect(voice.override_invalid).toBe(true);
  expect(voice.capabilities.tts.chain).toEqual(["sarvam"]);
  expect(voice.config_invalid).toEqual([]);
  expect(JSON.stringify(voice)).not.toContain("fake");
});

it("exposes four resolved chains, scoped overrides, auth and the cooldown expiry", async () => {
  const env = Object.assign(freshLocalEnv({ GEMINI_API_KEY: "fixture" }), { VOICE_STT_CHAIN_DICTATION_TA: "sarvam" });
  await recordFailure(env, "gemini", "stt", "en", "auth");
  vi.spyOn(environment, "getEnv").mockReturnValue(env);
  const { voice } = await (await GET(await statusRequest(env, "admin"))).json();
  expect(Object.keys(voice.capabilities)).toEqual(CAPS);
  expect(voice.capabilities.stt.overrides.DICTATION_TA).toEqual(["sarvam"]);
  expect(voice.capabilities.stt.providers).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: "openai", state: "no_key" }),
    expect.objectContaining({ name: "gemini", state: "cooling:auth", auth: true, until: expect.any(Number) }),
  ]));
  expect(voice.capabilities.tts.providers[1].state).toBe("ok");
});

it("uses KV dictation and read settings, model IDs, script detection and a Tamil voice on the adapters",
  async () => {
    const env = freshLocalEnv({ VOICE_STT_CHAIN: "openai", VOICE_TTS_CHAIN: "openai", SARVAM_API_KEY: "fixture" });
    await env.CACHE.put("voice:config", JSON.stringify({ VOICE_STT_CHAIN_DICTATION_TA: "sarvam",
      VOICE_TTS_CHAIN_READ_TA: "sarvam", VOICE_SARVAM_TTS_MODEL: "bulbul:v4-fixture",
      VOICE_SARVAM_STT_MODEL: "saaras:v4-fixture", VOICE_SARVAM_VOICE_DEFAULT_TA: "tamil_fixture" }));
    const http = vi.fn()
      .mockResolvedValueOnce(Response.json({ transcript: "வணக்கம்", language_code: "ta-IN" }))
      .mockResolvedValueOnce(new Response(Uint8Array.of(1, 0)));
    vi.stubGlobal("fetch", http);
    const clip = await getSttProvider(env).transcribe({ format: "wav", bytes: new Uint8Array(32_000), lang: "ta-IN" });
    expect(clip).toMatchObject({ provider: "sarvam", model: "saaras:v4-fixture" });
    expect(await collectAudio(getTtsProvider(env).stream({
      format: "pcm_16000", text: "வணக்கம்", role: "agent", lang: "auto",
    }))).toEqual(Uint8Array.of(1, 0));
    expect(JSON.parse(http.mock.calls[1][1].body)).toMatchObject({
      model: "bulbul:v4-fixture", speaker: "tamil_fixture", language_code: "ta-IN",
    });
  });

it("applies the global Wrangler flag and declares the owner's four Tamil chains in both targets", () => {
  const { config, error } = parseConfigFileTextToJson("wrangler.jsonc", readFileSync("wrangler.jsonc", "utf8"));
  expect(error).toBeUndefined();
  expect(config.keep_vars).toBe(true);
  for (const value of Object.values(config.env)) expect(value).not.toHaveProperty("keep_vars");
  for (const { vars } of [config, config.env.larinova]) {
    for (const cap of CAPS) {
      expect(vars["VOICE_" + cap.toUpperCase() + "_CHAIN_TA"]).toBe("sarvam,elevenlabs,openai");
      expect(vars["VOICE_" + cap.toUpperCase() + "_CHAIN"])
        .toBe(cap === "tts_stream" ? "openai,elevenlabs,gemini,sarvam" : SPEECH_PROVIDERS.join(","));
    }
  }
});

it("routes a Tamil call through the streaming overrides independently of batch speech", async () => {
  const env = freshLocalEnv({ VOICE_STT_CHAIN: "gemini", VOICE_TTS_CHAIN: "gemini", SARVAM_API_KEY: "fixture" });
  await env.CACHE.put("voice:config", JSON.stringify({
    VOICE_STT_STREAM_CHAIN_CALL_TA: "sarvam", VOICE_TTS_STREAM_CHAIN_CALL_TA: "sarvam",
  }));
  const ws = Object.assign(new EventTarget(), { close: vi.fn(), accept: vi.fn(), send: vi.fn() });
  const http = vi.fn().mockResolvedValueOnce(Object.assign(new Response(null), { webSocket: ws }))
    .mockResolvedValueOnce(new Response(Uint8Array.of(2)));
  vi.stubGlobal("fetch", http);
  const live = getSttProvider(env).live({ lang: "ta", languageBias: ["ta"], keywords: [] }, {
    onSpeechStart: vi.fn(), onSpeechEnd: vi.fn(), onPartial: vi.fn(), onFinal: vi.fn(),
    onClose: vi.fn(), onError: vi.fn(),
  });
  await live.connect();
  expect(String(http.mock.calls[0][0])).toContain("api.sarvam.ai/speech-to-text-realtime");
  live.close();
  const audio = getTtsProvider(env, "CALL").stream({
    role: "agent", format: "ulaw_8000", lang: "ta", text: "வணக்கம்",
  });
  expect(await collectAudio(audio)).toEqual(Uint8Array.of(2));
  expect(JSON.parse(http.mock.calls[1][1].body).output_audio_codec).toBe("mulaw");
});

it("retains valid KV keys and falls back to env for the invalid key", async () => {
  const env = freshLocalEnv({ VOICE_STT_CHAIN: "sarvam" });
  await env.CACHE.put("voice:config", JSON.stringify({ VOICE_STT_CHAIN: 42, VOICE_TTS_CHAIN: "gemini" }));
  vi.spyOn(environment, "getEnv").mockReturnValue(env);
  const { voice } = await (await GET(await statusRequest(env, "admin"))).json();
  expect(voice.config_invalid).toEqual(["VOICE_STT_CHAIN"]);
  expect(voice.capabilities.tts.chain).toEqual(["gemini"]);
  expect(voice.capabilities.stt.chain).toEqual(["sarvam"]);
});
