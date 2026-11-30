import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { voiceFixture } from "./mila-voice-fixtures";

afterEach(() => vi.restoreAllMocks());

it.each([true, false])("resolves page changes silently, then validates POINT and GUIDE (guide=%s)", async enabled => {
  const { create, events, replies } = await voiceFixture();
  const session = create(undefined, "en", enabled);
  replies.mockImplementation(async (_env, args, hooks) => {
    if (args.messages.at(-1)?.content === "Walk me through it") {
      for (const [key, value] of [["POINT", "nav.home"], ["POINT", "nav.invented"], ["POINT", "case.tab.documents"],
        ["GUIDE", "answer_summons"], ["GUIDE", "unknown"], ["GUIDE", "count_deadline"]])
        hooks.onField?.(key, value);
    }
    return { fields: {}, model: "fixture", firstTokenMs: 0 };
  });
  await session.start();
  await vi.waitFor(() => expect(replies).toHaveBeenCalledTimes(1));
  const count = events.length;
  session.onClientText(JSON.stringify({ t: "page", context: {
    page: "home", label: "untrusted", targets: ["nav.home", "nav.invented"], rows: ["doc_sum", "doc_foreign"],
  } }));
  session.onClientText(JSON.stringify({ t: "page", context: { page: "forged", label: "untrusted" } }));
  expect(events).toHaveLength(count);
  expect(replies).toHaveBeenCalledTimes(1);
  session.onClientText(JSON.stringify({ t: "text", text: "Walk me through it" }));
  await vi.waitFor(() => expect(replies).toHaveBeenCalledTimes(2));
  const args = replies.mock.calls.at(-1)![1];
  expect(args.messages).toContainEqual({ role: "system", content: "The person is now on home." });
  expect(args.system).toContain("Visible rows: doc_sum");
  expect(args.system).not.toMatch(/nav\.invented|doc_foreign|untrusted/);
  expect(events.flatMap(e => e.t === "ui_action" ? [e.action] : [])).toEqual(enabled ? [
    { type: "point", target: "nav.home" }, { type: "navigate", page: "case", route: "/app/case" },
    { type: "point", target: "case.tab.documents" }, { type: "walkthrough", id: "count_deadline" },
  ] : []);
  await session.finish("user_ended");
});
