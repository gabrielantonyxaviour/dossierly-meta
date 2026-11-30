import "./assistant-nolive";
import { expect, it } from "vitest";
import { geminiStt } from "../../src/lib/voice/providers/gemini";
import { openaiStt } from "../../src/lib/voice/providers/openai-stt";
import { sarvamStt } from "../../src/lib/voice/providers/sarvam";
import type { AsrHandlers, FetchLike, SttProvider } from "../../src/lib/voice/providers/types";

/*
 * Cloudflare Workers' fetch throws "TypeError: Illegal invocation" when it is called as a method of another object
 * (this.upgradeFetch(...)). That broke every live listening session in production on 30 Nov 2026 while the unit
 * tests, which inject plain arrow functions, stayed green. This fake behaves like the Workers fetch.
 */
function workersLikeFetch(calls: string[]): FetchLike {
  return function (this: unknown, input: RequestInfo | URL) {
    if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
    calls.push(String(input));
    return Promise.resolve(new Response("refused", { status: 503 }));
  } as FetchLike;
}

const handlers: AsrHandlers = {
  onSpeechStart() {}, onPartial() {}, onSpeechEnd() {}, onFinal() {}, onError() {}, onClose() {},
};

const cases: [string, (f: FetchLike) => SttProvider, string][] = [
  ["openai", f => openaiStt({ OPENAI_API_KEY: "fixture" }, f), "pl"],
  ["gemini", f => geminiStt({ GEMINI_API_KEY: "fixture" }, f), "pl"],
  ["sarvam", f => sarvamStt({ SARVAM_API_KEY: "fixture", VOICE_STT_CHAIN: "sarvam" }, f), "hi"],
];

it.each(cases)("%s live listening reaches the network with a Workers-style fetch", async (_name, make, lang) => {
  const calls: string[] = [];
  const live = make(workersLikeFetch(calls)).live({ languageBias: [lang], keywords: [] }, handlers);
  const error = await live.connect().then(() => null, (e: unknown) => e);
  live.close();
  expect(error).not.toBeInstanceOf(TypeError);
  expect(calls).toHaveLength(1);
});
