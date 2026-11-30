import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { buildExtras } from "@/lib/assistant/blocks";
import { Ledger } from "@/lib/assistant/ledger";
import { makeMasker } from "@/lib/assistant/masking";
import { quoteArticle } from "@/lib/assistant/tools/article";
import { getCaseItem } from "@/lib/assistant/tools/item";
import { getLetter } from "@/lib/assistant/tools/letter";
import { caseClient } from "@/lib/case/client";
import { warsawToday } from "@/lib/case/warsaw";
import { callVisual } from "@/lib/voice/server/call-visual";
import { Speaker } from "@/lib/voice/server/speaker";
import { voiceFixture } from "./mila-voice-fixtures";

afterEach(() => vi.restoreAllMocks());

it.each(["deadline|ddl_sum", "law|kpa57.1", "law|op12.1", "letter|doc_sum", "items|tasks", "items|documents"])(
  "builds the same %s card as a chat lookup", async line => {
    const { w } = await voiceFixture();
    const c = caseClient(w.a, w.env);
    await c.create("tasks", { title: "Request proof of insurance", status: "open", origin: "agent" });
    const snapshot = await c.snapshot();
    const now = new Date();
    const ledger = new Ledger(warsawToday(now));
    const ctx = { snapshot, now, ledger, masker: makeMasker(snapshot) };
    const [kind, id] = line.split("|");
    const article = id.startsWith("op") ? "12" : "57";
    if (kind === "law") quoteArticle({ act: id.startsWith("op") ? "OP" : "KPA", article, paragraph: "1" }, ctx);
    if (kind === "letter") getLetter({ document_id: id }, ctx);
    if (id === "tasks" || id === "documents")
      for (const row of snapshot[id]) getCaseItem({ collection: id, id: row.id }, ctx);
    const { blocks } = buildExtras(ledger, snapshot, { text: `art. ${article}`, dateIds: new Set() }, new Set(),
      kind === "deadline" ? id : undefined);
    expect(blocks.length).toBeGreaterThan(0);
    expect(callVisual(line, snapshot, "en", now)?.block).toEqual(blocks[0]);
  });

it.each([true, false])("speaks a screen confirmation only after a delivered visual (valid=%s)", async valid => {
  const { create, events, replies } = await voiceFixture();
  const order: string[] = [];
  vi.mocked(Speaker.prototype.say).mockImplementation((_id, text) => { order.push(text); });
  replies.mockImplementation(async (_env, _args, hooks) => {
    hooks.onSentence?.("SAY", "It's on your screen.");
    hooks.onField?.("SHOW", valid ? "deadline|ddl_sum" : "deadline|missing");
    if (events.some(e => e.t === "visual")) order.push("visual");
    return { fields: {}, model: "fixture", firstTokenMs: 0 };
  });
  const session = create();
  await session.start();
  await vi.waitFor(() => expect(replies).toHaveBeenCalled());
  await session.finish("user_ended");
  expect(order).toEqual(valid ? ["visual", "It's on your screen now."] : []);
  expect(session.turns.map(t => t.text)).toEqual(valid ? ["It's on your screen now."] : []);
});
