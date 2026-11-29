import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as status } from "@/app/api/status/route";
import { transcribeAudio } from "@/lib/server/asr";
import { spentToday } from "@/lib/server/budget";
import { freshLocalEnv } from "@/lib/server/local";
import { listRuns } from "@/lib/server/runs";
import { mintScribeToken } from "@/lib/server/scribe";
import { getSttProvider, getTtsProvider } from "@/lib/voice/providers";
import { collectAudio } from "@/lib/voice/server/tts";
import { resetVoiceMeter } from "@/lib/voice/server/meter";
import { OPENAI_STT_USD_PER_MINUTE, OPENAI_TTS_USD_PER_MINUTE } from "@/lib/config";

const switched = { VOICE_STT_PROVIDER: "openai", VOICE_TTS_PROVIDER: "openai", OPENAI_API_KEY: "fixture" };
const current = vi.hoisted(() => ({ env: undefined as ReturnType<typeof freshLocalEnv> | undefined }));
vi.mock("@/lib/server/env", () => ({ getEnv: () => current.env }));

beforeEach(() => {
  resetVoiceMeter();
  for (const key of ["ELEVENLABS_API_KEY", "OPENAI_API_KEY", "VOICE_STT_PROVIDER", "VOICE_TTS_PROVIDER"]) {
    vi.stubEnv(key, undefined);
  }
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("speech integration", () => {
  it("reports each selected service and key availability without returning credentials", async () => {
    current.env = freshLocalEnv({ VOICE_STT_PROVIDER: "openai", ELEVENLABS_API_KEY: "fixture" });
    const response = await status();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      asr: { online: false, provider: "openai", model: "gpt-4o-transcribe", batchModel: "gpt-4o-transcribe" },
      tts: { online: true, provider: "elevenlabs", model: "eleven_v4_turbo" },
    });
    expect(JSON.stringify(body)).not.toContain("fixture");
  });

  it("keeps the direct browser Scribe token endpoint closed when OpenAI handles speech input", async () => {
    const fetcher = vi.fn();
    await expect(mintScribeToken(switched, fetcher)).rejects.toMatchObject({ code: "model_unavailable" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("settles batch and synthesis once each and attributes both runs to the caller", async () => {
    const env = freshLocalEnv(switched);
    const pcm = new Uint8Array(32_000);
    pcm.set(new TextEncoder().encode("RIFF....WAVE"));
    const audio = Buffer.from(pcm).toString("base64");
    const fetcher = async () => Response.json({ text: "Dzień dobry." });
    await transcribeAudio(env, "reader", { audio, lang: "pl" }, { fetch: fetcher });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(48_000))));
    const stream = getTtsProvider(env).stream({
      text: "Dzień dobry.", lang: "pl", role: "official", format: "pcm_16000", userId: "reader",
    });
    expect(await collectAudio(stream)).toHaveLength(32_000);
    const sttCost = OPENAI_STT_USD_PER_MINUTE / 60;
    const ttsCost = OPENAI_TTS_USD_PER_MINUTE / 60;
    const runs = await listRuns(env, "reader");
    expect(runs).toHaveLength(2);
    expect(runs).toEqual(expect.arrayContaining([
      expect.objectContaining({ provider: "openai", model: "gpt-4o-transcribe", feature: "stt", costUsd: sttCost }),
      expect.objectContaining({ provider: "openai", model: "gpt-4o-mini-tts", feature: "tts", costUsd: ttsCost }),
    ]));
    expect(await spentToday(env, "global", "model_usd")).toBe(Math.round(1e6 * (sttCost + ttsCost)));
  });

  it("records synthesis that exhausts a fresh budget and refuses the next sentence", async () => {
    const env = { ...freshLocalEnv(switched), MODEL_DAILY_USD_CAP: "0.0001" };
    const mock = vi.fn(async () => new Response(new Uint8Array(48_000)));
    vi.stubGlobal("fetch", mock);
    const tts = getTtsProvider(env);
    const input = { text: "Jutro.", lang: "pl", role: "official", format: "pcm_16000", userId: "reader" } as const;
    await collectAudio(tts.stream(input));
    await expect(collectAudio(tts.stream(input))).rejects.toMatchObject({ code: "over_budget" });
    expect(mock).toHaveBeenCalledTimes(1);
    expect(await spentToday(env, "global", "model_usd")).toBe(Math.round(1e6 * OPENAI_TTS_USD_PER_MINUTE / 60));
  });

  it("uses the selected ElevenLabs adapter for MP3 samples", async () => {
    const env = freshLocalEnv({ ELEVENLABS_API_KEY: "fixture" });
    const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValue(new Response(new Uint8Array([1, 2])));
    vi.stubGlobal("fetch", fetcher);
    await collectAudio(getTtsProvider(env).stream({
      text: "Termin jutro.", role: "official", format: "mp3", lang: "pl",
    }));
    expect(fetcher.mock.calls[0][0]).toContain("output_format=mp3_44100_128");
    const stt = getSttProvider(env);
    const transcribe = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValue(Response.json({ text: "Termin jutro." }));
    await stt.transcribe({ bytes: new Uint8Array([1, 2]), lang: "pl", format: "mp3" }, transcribe);
    const form = transcribe.mock.calls[0][1]?.body as FormData;
    expect(form.get("model_id")).toBe("scribe_v3");
    expect((form.get("file") as File).type).toBe("audio/mpeg");
  });
});
