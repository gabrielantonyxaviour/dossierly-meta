import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { GET as getThread } from "@/app/api/assistant/threads/[id]/route";
import { POST } from "@/app/api/assistant/progress/route";
import { chatClient } from "@/lib/assistant/chat-client";
import { completedWalkthroughs } from "@/lib/assistant/guide/progress";
import { caseClient } from "@/lib/case/client";
import { caseKey } from "@/lib/people/identity";
import { POST as switchCase } from "@/app/api/session/route";
import { SAMPLE_USER_ID } from "@/lib/server/session";
import { baseInput, deps, scripted } from "./assistant-fixtures";
import { req, world } from "./assistant-routes";
import { go } from "./assistant-turn-helpers";

afterEach(() => vi.restoreAllMocks());
const progress = { walkthrough_id: "count_deadline", steps: 7 };
const path = "/api/assistant/progress";
const post = (cookie: string, body: unknown) => POST(req(path, cookie, "POST", body));

it("deduplicates concurrent completions, returns the first timestamp and saves one note per chat", async () => {
  const w = await world({ ASSISTANT_GUIDE: "on" });
  const chat = chatClient(w.a, w.env);
  const first = await chat.create({ origin: "sheet", originPage: null });
  const body = { ...progress, thread_id: first.id, saved_ref: { collection: "deadlines", id: "ddl_sum" } };
  const both = await Promise.all([post(w.cookieA, body), post(w.cookieA, body)]);
  expect(both.map(r => r.status)).toEqual([200, 200]);
  const result = await both[0]!.json();
  expect(result).toEqual({ walkthrough_id: "count_deadline", completed_at: expect.any(Number),
    message_id: expect.any(String) });
  expect(await both[1]!.json()).toEqual(result);
  expect((await chat.messages(first.id)).messages).toEqual([expect.objectContaining({
    role: "assistant", id: result.message_id, blocks: [{
      type: "walkthrough_done", steps: 7, walkthroughId: "count_deadline", deadlineId: "ddl_sum",
    }],
  })]);
  expect((await chat.get(first.id)).version).toBe(1);
  expect(await completedWalkthroughs(w.env, w.a)).toEqual(new Set(["count_deadline"]));
  expect(await completedWalkthroughs(w.env, w.b)).toEqual(new Set());
  const provider = scripted([]);
  const { final } = await go(deps(w.env, w.a, w.a, { guide: true, fetch: provider.fetch }),
    baseInput({ text: "How do I count my deadline?" }));
  expect(provider.calls).toHaveLength(0);
  expect(final.suggestions?.map(s => s.key)).toEqual(["assistant.suggest.route_tell", "assistant.suggest.route_show"]);
});

it("returns the appended completion note on the first thread GET after the progress POST", async () => {
  const w = await world({ ASSISTANT_GUIDE: "on" });
  const { thread, messageIds } = await chatClient(w.a, w.env).startTurn("sheet", null,
    { text: "Show me in the app." }, { text: "Choose how the letter reached you." });
  const res = await post(w.cookieA, { ...progress, thread_id: thread.id,
    saved_ref: { collection: "deadlines", id: "ddl_sum" } });
  expect(res.status).toBe(200);
  const { message_id } = await res.json();
  expect(message_id).toEqual(expect.any(String));
  const read = await getThread(req(`/api/assistant/threads/${thread.id}`, w.cookieA),
    { params: Promise.resolve({ id: thread.id }) });
  expect(read.status).toBe(200);
  expect((await read.json()).messages).toEqual([
    ...messageIds.map(id => expect.objectContaining({ id })),
    expect.objectContaining({ id: message_id, role: "assistant", blocks: [{
      type: "walkthrough_done", walkthroughId: "count_deadline", steps: 7, deadlineId: "ddl_sum",
    }] }),
  ]);
});

it("checks the active person's deadline, its source letter and the chat before any write", async () => {
  const w = await world({ ASSISTANT_GUIDE: "on" });
  const cases = caseClient(caseKey(w.a, w.p1), w.env);
  await cases.create("deadlines", { id: "ddl_other", title: "Other person's deadline", dueDate: "2026-12-10",
    triggeredBy: "doc_sum" });
  await caseClient(w.a, w.env).create("deadlines", { id: "ddl_unlinked", title: "Reminder", dueDate: "2026-12-12" });
  const errors = [];
  for (const id of ["ddl_other", "ddl_missing", "ddl_unlinked"]) {
    const res = await post(w.cookieA, { ...progress, saved_ref: { collection: "deadlines", id } });
    expect(res.status).toBe(404);
    errors.push(await res.json());
  }
  expect(errors[0]).toMatchObject({ code: "not_in_case" });
  expect(errors).toEqual(Array(3).fill(errors[0]));
  const other = await chatClient(w.b, w.env).create({ origin: "page", originPage: null });
  expect((await post(w.cookieA, { ...progress, thread_id: other.id })).status).toBe(404);
  expect(await completedWalkthroughs(w.env, w.a)).toEqual(new Set());
});

it("checks the flag and strict body and never writes sample progress", async () => {
  const off = await world({ ASSISTANT_MODE: "off" });
  expect((await post(off.cookieA, progress)).status).toBe(404);
  const w = await world({ ASSISTANT_GUIDE: "on" });
  for (const input of [{ ...progress, steps: 0 }, { ...progress, walkthrough_id: "answer_summons" },
    { ...progress, unknown: true }]) expect((await post(w.cookieA, input)).status).toBe(400);
  expect((await switchCase(req("/api/session", w.cookieA, "POST", { sample: true }))).status).toBe(200);
  const res = await post(w.cookieA, { ...progress, thread_id: "sample" });
  expect(await res.json()).toEqual({ walkthrough_id: "count_deadline", completed_at: null });
  expect(await completedWalkthroughs(w.env, w.a)).toEqual(new Set());
  expect(await chatClient(SAMPLE_USER_ID, w.env).list()).toEqual([]);
});
