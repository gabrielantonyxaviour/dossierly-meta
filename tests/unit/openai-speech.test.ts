import "./assistant-nolive";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openaiStt } from "@/lib/voice/providers/openai-stt";

const env = { OPENAI_API_KEY: "offline-fixture" };
afterEach(() => { vi.unstubAllGlobals(); });

describe("OpenAI clip transcription", () => {
  it.each(["wav", "mp3"] as const)("uploads a %s with its MIME type, language and spelling hints", async format => {
    const input = Buffer.from([99, 1, 2, 88]).subarray(1, 3);
    const mock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValue(Response.json({ text: " Paszport. ", languages: [{ code: "pl" }] }));
    const result = await openaiStt(env).transcribe({ bytes: input, format, lang: "pl", keyterms: ["Mazowsze"] }, mock);
    const [url, options] = mock.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect(options?.method).toBe("POST");
    expect(new Headers(options?.headers).has("Authorization")).toBe(true);
    const form = options?.body as FormData;
    expect(form.get("model")).toBe("gpt-transcribe");
    expect(form.has("language")).toBe(false);
    expect(form.getAll("languages[]")).toEqual(["pl"]);
    expect(form.getAll("keywords[]")).toEqual(["Mazowsze"]);
    expect(form.get("prompt")).toEqual(expect.any(String));
    const file = form.get("file") as File;
    expect(file.name).toBe(`audio.${format}`);
    expect(file.type).toBe(format === "mp3" ? "audio/mpeg" : "audio/wav");
    expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([1, 2]);
    expect(result).toEqual({ text: "Paszport.", model: "gpt-transcribe", language: "pl" });
  });

  it("maps errors without echoing the response", async () => {
    const result = openaiStt(env).transcribe({ bytes: new Uint8Array(1), format: "wav" },
      async () => new Response("private provider details", { status: 429 }));
    await expect(result).rejects.toMatchObject({ code: "rate_limited", status: 429 });
  });

  it("uses the batch override and returns null when the service cannot identify the language", async () => {
    const stt = openaiStt({ ...env, OPENAI_STT_MODEL: "batch-snapshot" });
    const mock = vi.fn(async () => Response.json({ text: "Tak.", languages: [] }));
    const result = await stt.transcribe({ bytes: new Uint8Array([1]), format: "wav", lang: "pl" }, mock);
    expect(result).toMatchObject({ language: null, model: "batch-snapshot" });
  });
});
