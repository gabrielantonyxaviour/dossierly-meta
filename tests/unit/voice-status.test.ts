import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/status/route";
import * as environment from "@/lib/server/env";
import { freshLocalEnv } from "@/lib/server/local";
import { statusRequest } from "./helpers/status-request";

afterEach(() => vi.restoreAllMocks());

it.each(["guest", "member", "admin"] as const)("returns the status shape for a %s", async role => {
  const env = Object.assign(freshLocalEnv({ VOICE_TEXT_ONLY_LANGS: "ta", GEMINI_API_KEY: "fixture",
    VOICE_STT_CHAIN: "openai", VOICE_STT_STREAM_CHAIN: "gemini", VOICE_TTS_PROVIDER: "openai" }),
    { VOICE_INVALID_SETTING: "fixture" });
  vi.spyOn(environment, "getEnv").mockReturnValue(env);
  const request = await statusRequest(env, role);
  const get = vi.spyOn(env.CACHE, "get");
  const response = await GET(request);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  const body = await response.json();
  if (role === "admin") {
    expect(body.voice).toMatchObject({ config_invalid: ["VOICE_INVALID_SETTING"],
      capabilities: { stt_stream: { chain: ["gemini"], providers: expect.any(Array) } } });
    expect(body.asr).toHaveProperty("provider");
    expect(body.tts).toHaveProperty("model");
  } else {
    expect(body).toEqual({ voice: { textOnly: ["ta"] }, asr: { online: true }, tts: { online: false } });
    expect(get.mock.calls.some(([key]) => key.startsWith("voice:cool:"))).toBe(false);
  }
});
