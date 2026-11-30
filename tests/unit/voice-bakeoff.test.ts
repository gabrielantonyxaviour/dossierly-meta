import "./assistant-nolive";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SpeechInput } from "../../src/lib/voice/providers/types";
import fixtures from "../../scripts/voice-bakeoff/lines.json";

const state = vi.hoisted(() => ({ home: "", refused: false, reads: 0, utterances: 0 }));
vi.mock("node:os", async original => ({
  ...await original<typeof import("node:os")>(), homedir: () => state.home,
}));
vi.mock("../../scripts/voice-bakeoff/reference", () => ({ readReference: () => Buffer.alloc(3200) }));
vi.mock("../../scripts/voice-bakeoff/socket", () => ({
  nodeFetch: (f: unknown) => f,
  liveTranscript: async (_stt: unknown, _pcm: Buffer, lang: keyof typeof fixtures) => fixtures[lang][0],
}));
vi.mock("../../scripts/voice-bakeoff/providers", () => ({
  adapters: (name: string) => ({
    stt: { model: "live", batchModel: "batch", configured: name !== "elevenlabs",
      transcribe: ({ lang }: { lang: keyof typeof fixtures }) => {
        state.reads++;
        return { text: fixtures[lang][0], costUsd: 0.0001234 };
      } },
    tts: { model: "reader", configured: name !== "elevenlabs",
      async *stream(input: SpeechInput) {
        state.utterances++;
        if (state.refused && name === "openai") throw Object.assign(new Error("Refused"), { status: 429 });
        input.onUsage?.(0.001);
        input.onFirstAudio?.();
        yield new Uint8Array(3200);
      } },
  }),
}));

beforeEach(async () => {
  state.home = await mkdtemp(join(tmpdir(), "voice-chain-bakeoff-"));
  state.refused = false;
  state.utterances = state.reads = 0;
  vi.stubEnv("VOICE_STT_CHAIN", "openai,gemini,elevenlabs,sarvam");
  vi.stubEnv("VOICE_TTS_CHAIN", "openai,gemini,elevenlabs,sarvam");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rm(state.home, { recursive: true, force: true });
});
const output = () => join(state.home, "Documents/hackathons/dossierly-voice-samples-30nov");

it("writes one measurement per configured provider/language/lane and never repeats a paid run", async () => {
  const { runBakeoff } = await import("../../scripts/voice-bakeoff");
  await runBakeoff();
  const rows = (await readFile(join(output(), "results-chain.csv"), "utf8")).trimEnd().split("\n").slice(1);
  expect(rows).toHaveLength(60);
  expect(rows.filter(s => s.endsWith('"ok"'))).toHaveLength(36);
  expect(rows.filter(s => s.endsWith('"not_configured"'))).toHaveLength(15);
  expect(rows.filter(s => s.endsWith('"unsupported_language"'))).toHaveLength(9);
  expect(state.utterances).toBe(12);
  expect(rows.some(s => s.startsWith('"gemini","hi","clip"') && s.includes(',"0.0001234",'))).toBe(true);
  const ceiling = rows.reduce((sum, row) => sum + Number(row.split('","').at(-2)), 0);
  expect(ceiling).toBeGreaterThan(0);
  expect(ceiling).toBeLessThanOrEqual(0.5);
  expect((await readFile(join(output(), "ta/gemini-chain.wav"))).toString("ascii", 0, 4)).toBe("RIFF");
  await expect(runBakeoff()).rejects.toMatchObject({ code: "EEXIST" });
  expect(state.utterances).toBe(12);
});

it("records refusals, skips repeat attempts and still benchmarks STT on shared audio", async () => {
  state.refused = true;
  const { runBakeoff } = await import("../../scripts/voice-bakeoff");
  await runBakeoff();
  const rows = (await readFile(join(output(), "results-chain.csv"), "utf8")).trimEnd().split("\n");
  expect(rows.filter(s => s.endsWith('"refused_http_429"'))).toHaveLength(1);
  expect(rows.filter(s => s.endsWith('"skipped_refused_http_429"'))).toHaveLength(4);
  expect(state.reads).toBe(12);
  expect(rows.some(s => s.startsWith('"openai","ta","clip"') && s.endsWith('"ok"'))).toBe(true);
  expect(rows.some(s => s.startsWith('"gemini","ta","tts"') && s.endsWith('"ok"'))).toBe(true);
});
