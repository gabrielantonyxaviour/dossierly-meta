import "./assistant-nolive";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type ReaderOptions = Parameters<typeof import("../../src/lib/voice/providers/openai-tts").openaiTts>[1];

const run = vi.hoisted(() => ({ home: "", text: "", refuse: false }));
vi.mock("node:os", async original => ({
  ...await original<typeof import("node:os")>(), homedir: () => run.home,
}));
vi.mock("../../scripts/voice-bakeoff/socket", () => ({
  openSocket() {}, liveTranscript: async () => run.text,
}));
vi.mock("../../src/lib/voice/providers/openai-stt", () => ({
  openaiStt: () => ({ model: "live", batchModel: "clip", transcribe: async () => ({ text: run.text }) }),
}));
vi.mock("../../src/lib/voice/providers/openai-tts", () => ({
  openaiTts: (_env: unknown, options?: ReaderOptions) => ({
    model: "reader",
    async *stream(input: { text: string }) {
      options?.onBeforeAttempt?.();
      if (run.refuse) throw new Error("Speech service refused the connection");
      run.text = input.text;
      options?.onAttempt?.({ matched: true, firstByteMs: 150, usageKnown: true, costUsd: 0.001 });
      yield new Uint8Array(3200);
    },
  }),
}));

beforeEach(async () => {
  run.home = await mkdtemp(join(tmpdir(), "voice-bakeoff-"));
  vi.stubEnv("OPENAI_API_KEY", "offline-fixture");
  run.refuse = false;
  vi.resetModules();
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rm(run.home, { recursive: true, force: true });
});
const output = () => join(run.home, "Documents/hackathons/dossierly-voice-samples-30nov");
it("writes 15 WAVs, both recognizers per line, and ten language-model summaries from measured samples", async () => {
  const { runBakeoff } = await import("../../scripts/voice-bakeoff");
  await runBakeoff();
  const csv = await readFile(join(output(), "results-new.csv"), "utf8");
  const rows = csv.trimEnd().split("\n");
  expect(rows).toHaveLength(41);
  expect(rows.filter(row => row.endsWith(',"ok","1"'))).toHaveLength(30);
  expect(rows.filter(row => row.includes(',"summary",') && row.endsWith(',"measured","1"'))).toHaveLength(10);
  const wav = await readFile(join(output(), "ta/openai-new-3.wav"));
  expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
  expect(wav.length).toBe(3244);
  await expect(runBakeoff()).rejects.toThrow("already contains a run");
});

it("keeps language metrics unmeasured when the reader refuses the first line", async () => {
  run.refuse = true;
  const { runBakeoff } = await import("../../scripts/voice-bakeoff");
  await expect(runBakeoff()).rejects.toThrow("refused");
  const csv = await readFile(join(output(), "results-new.csv"), "utf8");
  expect(csv.match(/,"unmeasured",""/g)).toHaveLength(10);
  expect(csv).toContain(',"tts_failed",""');
});
