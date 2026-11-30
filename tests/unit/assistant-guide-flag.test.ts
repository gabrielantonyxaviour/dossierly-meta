import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { POST as progress } from "@/app/api/assistant/progress/route";
import { GET as status } from "@/app/api/assistant/status/route";
import { GET as read } from "@/app/api/assistant/threads/[id]/route";
import { POST as turn } from "@/app/api/assistant/turn/route";
import { chatClient } from "@/lib/assistant/chat-client";
import { guideEnabled } from "@/lib/assistant/flag";
import { baseInput, callTools, say } from "./assistant-fixtures";
import { provide, req, sse, world } from "./assistant-routes";

afterEach(() => vi.restoreAllMocks());
const body = baseInput({ text: "How do I count my deadline?", page_context: { page: "home", targets: ["nav.case"] } });
const guideTools = ["app_guide", "point_at", "navigate", "start_walkthrough", "count_deadline"];
const readTools = ["get_case_item", "get_letter", "quote_article", "residence_status"];
const walk = { walkthrough_id: "count_deadline", steps: 7 };

it("defaults closed and uses the same exact email and tag rules as Mila", async () => {
  const { env, a } = await world({ ASSISTANT_ALLOW: "reader@example.com,+guide" });
  const account = { accountId: a, email: "reader@example.com" };
  for (const mode of [undefined, "", "off", "unknown"]) {
    expect(await guideEnabled({ ...env, ASSISTANT_GUIDE: mode }, account)).toBe(false);
  }
  const allow = { ...env, ASSISTANT_GUIDE: "allow" };
  expect(await guideEnabled(allow, account)).toBe(true);
  expect(await guideEnabled(allow, { ...account, email: "reader+guide-42@example.com" })).toBe(true);
  expect(await guideEnabled(allow, { ...account, email: "other@example.com" })).toBe(false);
});

it("serves S1 and S2 to different signed-in accounts on the same deployment", async () => {
  const w = await world({ ASSISTANT_GUIDE: "allow", ASSISTANT_ALLOW: "+guide" });
  await w.env.DB.prepare("INSERT INTO email_identities (email, user_id, verified_at) VALUES (?, ?, 1)")
    .bind("mila+guide-42@example.com", w.a).run();
  const statusOf = async (cookie: string) => (await status(req("/api/assistant/status", cookie))).json();
  expect(await statusOf(w.cookieA)).toMatchObject({ enabled: true, guide: true });
  expect(await statusOf(w.cookieB)).toMatchObject({ enabled: true, guide: false });
  const post = (cookie: string, input: unknown) => turn(req("/api/assistant/turn", cookie, "POST", input)).then(sse);
  const p = provide([() => callTools([["point_at", { target: "nav.case" }], ["count_deadline", {}]]),
    () => say("Your letters are in the case.")]);
  const menu = (await post(w.cookieA, body)).at(-1)!;
  expect(menu.data.suggestions).toHaveLength(2);
  expect(p.calls).toHaveLength(0);
  const stale = { ...body, walkthrough: { id: "retired", step: "gone" }, route_choice: "obsolete" };
  expect((await post(w.cookieA, stale)).at(-1)?.data.code).toBe("invalid");
  const events = await post(w.cookieB, stale);
  const last = events.at(-1)!;
  expect(last.event).toBe("final");
  expect(last.data.text).toBe("Your letters are in the case.");
  for (const field of ["ui_actions", "blocks", "suggestions"]) expect(last.data).not.toHaveProperty(field);
  expect(p.calls).toHaveLength(2);
  for (const call of p.calls) {
    expect(call.tools).toEqual(readTools.map(name => expect.objectContaining({ name })));
    expect(call.system).not.toContain("point_at");
    expect(JSON.stringify(call.messages)).not.toContain("ON SCREEN:");
  }
  expect(JSON.stringify(p.calls[1]!.messages)).toContain("Unknown tool");
  expect(events.map(e => e.data.key)).not.toContain("stage.finding_place");
  expect(events.map(e => e.data.key)).not.toContain("stage.counting");
  expect((await progress(req("/api/assistant/progress", w.cookieB, "POST", walk))).status).toBe(404);
  const on = provide([() => say("Your letters are in the case.")]);
  await post(w.cookieA, { ...body, text: "What letters are in my case?" });
  expect(on.calls[0]?.tools).toHaveLength(9);
  for (const name of guideTools) expect(on.calls[0]?.tools).toContainEqual(expect.objectContaining({ name }));
  expect(JSON.stringify(on.calls[0]?.messages)).toContain("ON SCREEN:");
  const id = String(menu.data.thread_id);
  const path = "/api/assistant/threads/" + id;
  const messages = async () => (await (await read(req(path, w.cookieA), { params: Promise.resolve({ id }) })).json())
    .messages;
  const note = await progress(req("/api/assistant/progress", w.cookieA, "POST", { ...walk, thread_id: id }));
  expect(note.status).toBe(200);
  const chip = { key: "assistant.suggest.whats_next" };
  await chatClient(w.a, w.env).appendNote(id, "preview", {
    text: "Here is the count.",
    blocks: [{ type: "deadline_preview", documentId: "doc_sum", dueDate: "2026-12-14", startDate: "2026-12-07",
      saved: false, rule: "Seven days", steps: [] }],
    suggestions: [chip, { key: "assistant.suggest.save_on_letter",
      action: { type: "walkthrough", id: "count_deadline" } }],
    ui_actions: [{ type: "point", target: "nav.case" }],
  });
  expect(JSON.stringify(await messages())).toContain("walkthrough_done");
  w.env.ASSISTANT_GUIDE = "off";
  const reopened = await messages();
  expect(reopened).toHaveLength(3);
  expect(reopened[2]).toMatchObject({ text: "Here is the count.", suggestions: [chip] });
  expect(reopened[2]).not.toHaveProperty("blocks");
  expect(reopened[2]).not.toHaveProperty("ui_actions");
  expect(reopened[1]).not.toHaveProperty("suggestions");
  expect(reopened[1]).not.toHaveProperty("ui_actions");
});
