import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { adapterProvider } from "@/lib/model/roles";
import { SPEECH_PROVIDERS } from "@/lib/voice/providers/chain";
import { elevenStt, elevenTts } from "@/lib/voice/providers/elevenlabs";
import { geminiStt, geminiTts } from "@/lib/voice/providers/gemini";
import { openaiStt, openaiTts } from "@/lib/voice/providers/openai";
import { sarvamStt, sarvamTts } from "@/lib/voice/providers/sarvam";
import type { AsrHandlers } from "@/lib/voice/providers/types";
import { workersLikeFetch } from "./helpers/workers-fetch";

const handlers: AsrHandlers = {
  onSpeechStart() {}, onPartial() {}, onSpeechEnd() {}, onFinal() {}, onError() {}, onClose() {},
};
const adapters = {
  openai: [openaiStt, openaiTts], gemini: [geminiStt, geminiTts],
  elevenlabs: [elevenStt, elevenTts], sarvam: [sarvamStt, sarvamTts],
} as const;
afterEach(() => vi.unstubAllGlobals());

for (const name of SPEECH_PROVIDERS) {
  it.each(["clip", "live", "tts"] as const)(name + " %s reaches the transport with a Workers-style fetch", async cap => {
    const respond = vi.fn(async () => new Response(null, { status: 503 }));
    const request = workersLikeFetch(respond);
    vi.stubGlobal("fetch", request);
    const env = { [adapterProvider]: name, [name.toUpperCase() + "_API_KEY"]: "fixture" };
    const [stt, tts] = adapters[name];
    if (cap === "clip") {
      await expect(stt(env).transcribe({ format: "wav", bytes: Uint8Array.of(1) }, request)).rejects.toThrow();
    } else if (cap === "live") {
      const live = stt(env, request).live({ languageBias: ["hi"], keywords: [] }, handlers);
      try { await expect(live.connect()).rejects.toThrow(); } finally { live.close(); }
    } else {
      const stream = tts(env).stream({ format: "pcm_16000", role: "agent", text: "Hello", lang: "en" });
      await expect(stream.next()).rejects.toThrow();
    }
    expect(respond).toHaveBeenCalledOnce();
  });
}
