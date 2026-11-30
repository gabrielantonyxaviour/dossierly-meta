import "./assistant-nolive";
import { readFileSync } from "node:fs";
import { parseConfigFileTextToJson } from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ModelTask, TASK_ROLE } from "@/lib/config";
import { assertProviderAllowed, providerAllowed } from "@/lib/model/gate";
import { describeRole, resolveRole } from "@/lib/model/roles";

const switched = { VOICE_STT_PROVIDER: "openai", VOICE_TTS_PROVIDER: "openai" };
const origins = ["user", "demo", "eval"] as const;

beforeEach(() => {
  for (const key of ["VOICE_STT_PROVIDER", "VOICE_TTS_PROVIDER", "OPENAI_API_KEY", "ELEVENLABS_API_KEY"]) {
    vi.stubEnv(key, undefined);
  }
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("speech provider selection", () => {
  it("defaults both services to OpenAI and ignores unsupported provider values", () => {
    for (const env of [{}, { VOICE_STT_PROVIDER: "meta", VOICE_TTS_PROVIDER: "anthropic" }]) {
      expect(resolveRole("asr", env)).toMatchObject({ provider: "openai", model: "gpt-live-transcribe" });
      expect(resolveRole("tts", env)).toMatchObject({ provider: "openai", model: "gpt-realtime-2.1-mini" });
    }
  });

  it("sets both defaults explicitly for the base Worker and every named environment", () => {
    const { config, error } = parseConfigFileTextToJson("wrangler.jsonc", readFileSync("wrangler.jsonc", "utf8"));
    expect(error).toBeUndefined();
    expect(config.env).toHaveProperty("larinova");
    for (const worker of [config, ...Object.values(config.env)]) {
      expect(worker.vars).toMatchObject({
        VOICE_STT_CHAIN: "openai,gemini,elevenlabs,sarvam", VOICE_TTS_CHAIN: "openai,gemini,elevenlabs,sarvam",
      });
    }
  });

  it.each(origins)("switches either service independently for %s content", (origin) => {
    for (const stt of ["elevenlabs", "openai"]) {
      for (const tts of ["elevenlabs", "openai"]) {
        const env = { VOICE_STT_PROVIDER: stt, VOICE_TTS_PROVIDER: tts };
        expect(resolveRole("asr", env, origin).provider).toBe(stt);
        expect(resolveRole("tts", env, origin).provider).toBe(tts);
      }
    }
  });

  it("requires the selected key and exposes only its presence in descriptions", () => {
    for (const role of ["asr", "tts"] as const) {
      const env = { ...switched, ELEVENLABS_API_KEY: "fixture" };
      expect(describeRole(role, env)).toMatchObject({ hasKey: false, blocked: false, apiKey: "" });
      expect(describeRole(role, { ...env, OPENAI_API_KEY: "fixture" }))
        .toMatchObject({ hasKey: true, blocked: false, apiKey: "" });
    }
  });

  it("keeps OpenAI on its speech endpoints and models regardless of legacy role overrides", () => {
    const env = { ...switched, MODEL_ASR_BASE_URL: "https://example.test", MODEL_ASR_MODEL: "scribe_v3_live" };
    expect(resolveRole("asr", env)).toMatchObject({ baseUrl: "https://api.openai.com", model: "gpt-live-transcribe" });
    expect(resolveRole("tts", env))
      .toMatchObject({ baseUrl: "https://api.openai.com", model: "gpt-realtime-2.1-mini" });
    expect(resolveRole("tts", { ...env, OPENAI_TTS_MODEL: "reader-snapshot" }).model).toBe("reader-snapshot");
  });
});

describe("OpenAI is speech-only", () => {
  it.each(origins)("keeps every reasoning task on its existing model for %s", (origin) => {
    for (const task of Object.keys(TASK_ROLE) as ModelTask[]) {
      const role = TASK_ROLE[task];
      const env = { ...switched, [`MODEL_${role.toUpperCase()}_PROVIDER`]: "openai" };
      const cfg = resolveRole(role, env, origin, task);
      expect(cfg.provider).toBe(origin === "user" ? "anthropic" : "meta");
      expect(cfg.model).toMatch(origin === "user" ? /^claude-/ : /^muse-/);
      expect(providerAllowed("openai", origin, task)).toBe(false);
      expect(() => resolveRole("asr", env, origin, task)).toThrowError(expect.objectContaining({
        code: "provider_blocked",
      }));
    }
  });

  it.each(origins)("rejects a reasoning override pointing at the OpenAI endpoint for %s", (origin) => {
    const env = { MODEL_AGENT_BASE_URL: "https://api.openai.com/v1" };
    expect(describeRole("agent", env, origin).blocked).toBe(true);
    expect(() => resolveRole("agent", env, origin))
      .toThrowError(expect.objectContaining({ code: "provider_blocked" }));
  });

  it("denies an unspecified operation and allows both speech operations", () => {
    expect(() => assertProviderAllowed("openai", "demo")).toThrowError(expect.objectContaining({
      code: "provider_blocked",
    }));
    expect(providerAllowed("openai", "user", "stt")).toBe(true);
    expect(providerAllowed("openai", "user", "tts")).toBe(true);
  });
});
