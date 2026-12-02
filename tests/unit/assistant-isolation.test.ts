import "./assistant-nolive";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as list, POST as create } from "@/app/api/assistant/threads/route";
import { GET as read, PATCH as patch, DELETE as remove } from "@/app/api/assistant/threads/[id]/route";
import { POST as turn } from "@/app/api/assistant/turn/route";
import { DELETE as removePerson } from "@/app/api/people/[id]/route";
import { chatClient } from "@/lib/assistant/chat-client";
import { resolvePage } from "@/lib/assistant/page-context";
import { caseClient } from "@/lib/case/client";
import { caseKey } from "@/lib/people/identity";
import { addPerson } from "@/lib/people/store";
import { provide, req, sse, world, type World } from "./assistant-routes";
import { say } from "./assistant-fixtures";

let w: World;
beforeEach(async () => { w = await world(); });
afterEach(() => vi.restoreAllMocks());

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const letterPage = { page: "letter", entity: { kind: "document", id: "doc_sum" } };

async function ask(cookie: string, person?: string, body: Record<string, unknown> = {}) {
  const res = await turn(req("/api/assistant/turn", cookie, "POST",
    { text: "What does this letter want?", origin: "sheet", mode: "chat", locale: "en", ...body }, person));
  return sse(res);
}

describe("a chat belongs to one person of one account", () => {
  it("other people, other accounts and unknown thread IDs receive identical responses", async () => {
    provide([() => say("The letter asks for a passport copy.")]);
    const made = await ask(w.cookieA, undefined, { page_context: letterPage });
    const final = made.at(-1)!;
    expect(final.event).toBe("final");
    const id = String(final.data.thread_id);

    const listed = async (cookie: string, person?: string) =>
      (await (await list(req("/api/assistant/threads", cookie, "GET", undefined, person))).json()).threads;
    expect((await listed(w.cookieA)).map((t: { id: string }) => t.id)).toEqual([id]);
    expect(await listed(w.cookieA, w.p1)).toEqual([]);
    expect(await listed(w.cookieB)).toEqual([]);

    const probe = async (cookie: string, person: string | undefined, thread: string) => {
      const res = await read(req(`/api/assistant/threads/${thread}`, cookie, "GET", undefined, person), ctx(thread));
      return { status: res.status, body: await res.json() };
    };
    const other = await probe(w.cookieA, w.p1, id);
    const stranger = await probe(w.cookieB, undefined, id);
    const unknown = await probe(w.cookieA, w.p1, "th_00000000000000000000");
    expect(other).toEqual({ status: 404, body: { error: "That chat is not in this case.", code: "not_in_case" } });
    expect(stranger).toEqual(other);
    expect(unknown).toEqual(other);

    for (const [cookie, person] of [[w.cookieA, w.p1], [w.cookieB, undefined]] as const) {
      const p = await patch(
        req(`/api/assistant/threads/${id}`, cookie, "PATCH", { title: "Mine now" }, person),
        ctx(id),
      );
      const d = await remove(req(`/api/assistant/threads/${id}`, cookie, "DELETE", undefined, person), ctx(id));
      expect([p.status, d.status]).toEqual([404, 404]);
    }
    const mine = await (await read(req(`/api/assistant/threads/${id}`, w.cookieA), ctx(id))).json();
    expect(mine.thread.title).not.toBe("Mine now");
    expect(mine.messages.map((m: { role: string }) => m.role)).toEqual(["user", "assistant"]);
    expect(mine.thread.originPage).toEqual({
      page: "letter",
      entity: { kind: "document", id: "doc_sum" },
      label: "Summons to complete the application",
    });
  });

  it("an inaccessible thread returns the unknown-thread error without a model call", async () => {
    const p = provide([() => say("hi")]);
    const id = String((await ask(w.cookieA)).at(-1)!.data.thread_id);
    const calls = p.calls.length;
    const forged = (await ask(w.cookieA, w.p1, { thread_id: id })).at(-1)!;
    const unknown = (await ask(w.cookieA, w.p1, { thread_id: "th_00000000000000000000" })).at(-1)!;
    expect(forged).toEqual({ event: "error", data: { error: "That chat is not in this case.", code: "not_in_case" } });
    expect(unknown).toEqual(forged);
    expect(p.calls).toHaveLength(calls);
  });

  it("a page entity from another person's case reads exactly like one that never existed", async () => {
    const mine = await caseClient(w.a, w.env).snapshot();
    const theirs = await caseClient(caseKey(w.a, w.p1), w.env).snapshot();
    await caseClient(caseKey(w.a, w.p1), w.env).create("documents", {
      id: "doc_only_p1",
      kind: "letter",
      title: "Secret of Olena",
    });
    const withOther = resolvePage({ page: "letter", entity: { kind: "document", id: "doc_only_p1" } }, mine);
    const withNone = resolvePage({ page: "letter", entity: { kind: "document", id: "doc_never" } }, mine);
    expect(withOther).toEqual({ ...withNone });
    expect(withOther?.entity).toBeNull();
    expect(
      resolvePage(
        { page: "letter", entity: { kind: "document", id: "doc_only_p1" } },
        await caseClient(caseKey(w.a, w.p1), w.env).snapshot(),
      )?.entity?.title,
    ).toBe("Secret of Olena");
    expect(theirs.documents.some((d) => d.title === "Summons to complete the application")).toBe(true);
  });

  it("keeps assistant chats out of D1 and sends no page text or history from the browser", async () => {
    await ask(w.cookieA);
    const tables = (
      await w.env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>()
    ).results.map((t) => t.name);
    expect(tables.filter((n) => /^chat_|thread|draft/.test(n))).toEqual(["support_threads"]);
    expect(await w.env.DB.prepare("SELECT COUNT(*) AS n FROM support_messages").first()).toEqual({ n: 0 });
    expect(await w.env.DB.prepare("SELECT COUNT(*) AS n FROM support_threads").first()).toEqual({ n: 0 });
    expect(tables).toContain("assistant_progress");
    const res = await turn(
      req("/api/assistant/turn", w.cookieA, "POST", {
        text: "hi",
        origin: "sheet",
        mode: "chat",
        locale: "en",
        history: [{ role: "user", text: "x" }],
      }),
    );
    expect((await sse(res)).at(-1)).toMatchObject({ event: "error", data: { code: "invalid" } });
  });

  it("removing a person erases their chats, and adding the person again starts with none", async () => {
    provide([() => say("The letter asks for a passport copy.")]);
    await ask(w.cookieA, w.p1);
    const key = caseKey(w.a, w.p1);
    expect(await chatClient(key, w.env).list()).toHaveLength(1);
    expect((await removePerson(req(`/api/people/${w.p1}`, w.cookieA, "DELETE"), ctx(w.p1))).status).toBe(200);
    expect(await chatClient(key, w.env).list()).toEqual([]);
    await expect(chatClient(key, w.env).create({ origin: "sheet", originPage: null })).rejects.toMatchObject({
      status: 410,
    });
    const again = await addPerson(w.env, w.a, {
      name: "Olena Marchuk",
      relation: "client",
      permitType: "temporary_residence_work",
    });
    const res = await list(req("/api/assistant/threads", w.cookieA, "GET", undefined, again.id));
    expect((await res.json()).threads).toEqual([]);
  });

  it("creates an empty chat that remembers its page, and holds each person's list apart", async () => {
    const created = await create(
      req("/api/assistant/threads", w.cookieA, "POST", {
        origin: "page",
        page_context: { page: "deadline", entity: { kind: "deadline", id: "ddl_sum" } },
      }),
    );
    expect(created.status).toBe(201);
    const { thread } = await created.json();
    expect(thread).toMatchObject({
      pinned: false,
      origin: "page",
      originPage: { page: "deadline", label: "Reply to the summons" },
    });
    expect(Object.keys(thread).sort()).toEqual(["id", "originPage", "origin", "pinned", "title", "updatedAt"].sort());
    const filtered = await (await list(req("/api/assistant/threads?page=letter", w.cookieA))).json();
    expect(filtered.threads).toEqual([]);
    const byPage = await (await list(req("/api/assistant/threads?page=deadline", w.cookieA))).json();
    expect(byPage.threads).toHaveLength(1);
  });
});
