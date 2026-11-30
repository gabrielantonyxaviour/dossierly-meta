import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/voice/session/route";
import { chatClient } from "@/lib/assistant/chat-client";
import { verifyTicket } from "@/lib/voice/token";
import { req, world } from "./assistant-routes";

afterEach(() => vi.restoreAllMocks());

it("binds the signed ticket to the active person's chat and starting page", async () => {
  const w = await world({ OPENAI_API_KEY: "voice-test", VOICE_TTS_STREAM_CHAIN: "openai", ASSISTANT_GUIDE: "on" });
  const chat = chatClient(w.a, w.env);
  const thread = await chat.create({ origin: "sheet", originPage: null });
  const page = { page: "letter", entity: { kind: "document", id: "doc_sum" } };
  const issue = (cookie: string, id: string, person?: string) => POST(req("/api/voice/session", cookie, "POST",
    { mode: "agent", threadId: id, page: { ...page, label: "Client-only display label" } }, person));

  const own = await issue(w.cookieA, thread.id);
  expect(own.status).toBe(200);
  const ticket = new URL((await own.json()).path, "https://example.test").searchParams.get("t");
  expect(await verifyTicket(w.env.SESSION_SECRET, ticket)).toMatchObject({
    u: w.a, mila: { threadId: thread.id, page, guide: true, sample: false },
  });
  for (const response of [await issue(w.cookieA, thread.id, w.p1), await issue(w.cookieB, thread.id),
    await issue(w.cookieA, "th_absent")]) {
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "That chat is not in this case.", code: "not_in_case" });
  }
  expect((await verifyTicket(w.env.SESSION_SECRET, ticket))?.mila?.page).toEqual(page);
  expect(await chat.list()).toHaveLength(1);
});

it("ignores even stale or malformed assistant fields when Mila is off", async () => {
  const w = await world({ ASSISTANT_MODE: "off", OPENAI_API_KEY: "voice-test", VOICE_TTS_STREAM_CHAIN: "openai" });
  const response = await POST(req("/api/voice/session", w.cookieA, "POST",
    { mode: "agent", threadId: ["stale"], page: { label: "old" } }));
  expect(response.status).toBe(200);
  const token = new URL((await response.json()).path, "https://example.test").searchParams.get("t");
  const ticket = await verifyTicket(w.env.SESSION_SECRET, token);
  expect(ticket?.m).toBe("agent");
  expect(ticket?.mila).toBeUndefined();
});
