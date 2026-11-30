import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/onboarding/intake/speech/route";
import { freshLocalEnv } from "@/lib/server/local";
import { FakeReaderSocket } from "./reader-socket";

const current = vi.hoisted(() => ({ env: undefined as ReturnType<typeof freshLocalEnv> | undefined }));
vi.mock("@/lib/server/env", () => ({ getEnv: () => current.env }));
vi.mock("@/lib/people/request", () => ({ requirePerson: () => ({ userId: "reader" }) }));
afterEach(() => { vi.unstubAllGlobals(); });

it.each(["body", "request"])("cancels a pending guarded onboarding read on %s abort", async source => {
  const id = crypto.randomUUID();
  current.env = freshLocalEnv({ VOICE_TTS_PROVIDER: "openai", OPENAI_API_KEY: "fixture" });
  await current.env.CACHE.put("obvoice:reader:" + id, JSON.stringify({ text: "Pay 2 zł.", lang: "en" }));
  const ws = new FakeReaderSocket();
  ws.onResponse = () => ws.audio();
  vi.stubGlobal("fetch", vi.fn(async () => ({ webSocket: ws })));
  const controller = new AbortController();
  const request = new Request("https://example.test/api/onboarding/intake/speech?id=" + id, {
    signal: controller.signal,
  });
  const response = await GET(request);
  const reader = response.body!.getReader();
  const pending = reader.read();
  await vi.waitFor(() => expect(ws.sent.some(event => event.type === "response.create")).toBe(true));
  if (source === "body") await reader.cancel();
  else controller.abort();
  expect(await pending).toEqual({ done: true, value: undefined });
  expect(ws.sent.at(-1)).toEqual({ type: "response.cancel" });
  expect(ws.close).toHaveBeenCalledOnce();
});
