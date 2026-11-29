import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openaiStt, openaiTts } from "@/lib/voice/providers/openai";
import { resetTtsBudget, ttsCharsToday } from "@/lib/voice/server/tts-budget";

const env = { VOICE_STT_PROVIDER: "openai", VOICE_TTS_PROVIDER: "openai", OPENAI_API_KEY: "offline-fixture" };
const line = { text: "Proszę okazać paszport.", lang: "pl", role: "official" } as const;
const collect = async (stream: AsyncGenerator<Uint8Array>) => {
  const bytes: number[] = [];
  for await (const chunk of stream) bytes.push(...chunk);
  return bytes;
};

beforeEach(resetTtsBudget);
afterEach(() => { vi.unstubAllGlobals(); });

describe("OpenAI speech HTTP requests", () => {
  it.each(["wav", "mp3"] as const)("uploads a %s with its MIME type, language and spelling hints", async format => {
    const input = Buffer.from([99, 1, 2, 88]).subarray(1, 3);
    const mock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValue(Response.json({ text: " Paszport. " }));
    const result = await openaiStt(env).transcribe({ bytes: input, format, lang: "pl", keyterms: ["Mazowsze"] }, mock);
    const [url, options] = mock.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect(options?.method).toBe("POST");
    expect(new Headers(options?.headers).has("Authorization")).toBe(true);
    const form = options?.body as FormData;
    expect(form.get("model")).toBe("gpt-4o-transcribe");
    expect(form.get("language")).toBe("pl");
    expect(form.get("prompt")).toBe("Mazowsze");
    const file = form.get("file") as File;
    expect(file.name).toBe(`audio.${format}`);
    expect(file.type).toBe(format === "mp3" ? "audio/mpeg" : "audio/wav");
    expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([1, 2]);
    expect(result).toEqual({ text: "Paszport.", model: "gpt-4o-transcribe", language: "pl" });
  });

  it("maps errors without echoing the response", async () => {
    const result = openaiStt(env).transcribe({ bytes: new Uint8Array(1), format: "wav" },
      async () => new Response("private provider details", { status: 429 }));
    await expect(result).rejects.toMatchObject({ code: "rate_limited", status: 429 });
  });

  it.each([
    ["pcm_16000", "official", "cedar", [0, 0, 0, 0]],
    ["ulaw_8000", "agent", "marin", [255]],
    ["mp3", "agent", "marin", [0, 0, 0, 0, 0, 0]],
  ] as const)("streams %s for %s, including split PCM samples", async (format, role, voice, expected) => {
    const bytes = new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(new Uint8Array(1));
      controller.enqueue(new Uint8Array(5));
      controller.close();
    } });
    const mock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValue(new Response(bytes));
    vi.stubGlobal("fetch", mock);
    expect(await collect(openaiTts(env).stream({ ...line, format, role }))).toEqual(expected);
    const [url, init] = mock.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/audio/speech");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toMatchObject({
      model: "gpt-4o-mini-tts", input: line.text, voice, response_format: format === "mp3" ? "mp3" : "pcm",
      instructions: expect.stringContaining(role === "official" ? "Polish" : "conversational"),
    });
    expect((await ttsCharsToday(env)).used).toBe(line.text.length);
  });

  it("checks character and kill-switch gates before fetch and refunds a failed request", async () => {
    const mock = vi.fn(async () => new Response("private", { status: 500 }));
    vi.stubGlobal("fetch", mock);
    const input = { ...line, format: "pcm_16000" } as const;
    await expect(collect(openaiTts({ ...env, ELEVENLABS_DAILY_CHAR_CAP: "1" }).stream(input)))
      .rejects.toMatchObject({ code: "tts_cap" });
    await expect(collect(openaiTts({ ...env, MODELS_DISABLED: "1" }).stream(input)))
      .rejects.toMatchObject({ code: "models_disabled" });
    expect(mock).not.toHaveBeenCalled();
    await expect(collect(openaiTts(env).stream(input))).rejects.toMatchObject({ code: "provider_unavailable" });
    expect((await ttsCharsToday(env)).used).toBe(0);
  });
});
