import "./assistant-nolive";
import { describe, expect, it } from "vitest";
import { localChatSql } from "@/lib/assistant/local-sql";
import { ChatStore } from "@/lib/assistant/store";
import { CHAT } from "@/lib/assistant/limits";
import { handleCaseRequest } from "@/lib/case/handler";
import { memorySql } from "@/lib/case/memory-sql";
import { CaseStore } from "@/lib/case/store";

const open = (retired = () => false) => {
  const sql = localChatSql();
  return { sql, store: new ChatStore(sql, retired) };
};
const turn = (store: ChatStore, id: string, n: number, text = `question ${n}`) => {
  const t = store.getThread(id);
  return store.appendTurn(id, t.version, { text, page: "home" }, { text: `answer ${n}` });
};

describe("ChatStore", () => {
  it("creates, lists pinned first then newest, renames, pins and archives", () => {
    const { store } = open();
    const a = store.createThread({ origin: "page", originPage: null });
    const b = store.createThread({
      origin: "sheet",
      originPage: { page: "letter", entity: { kind: "document", id: "doc_1" }, label: "Summons" },
    });
    store.patchThread(a.id, { title: "Older chat", pinned: true });
    expect(store.listThreads().map((t) => t.id)).toEqual([a.id, b.id]);
    expect(store.listThreads({ page: "letter" }).map((t) => t.id)).toEqual([b.id]);
    expect(store.getThread(b.id).originPage).toEqual({
      page: "letter",
      entity: { kind: "document", id: "doc_1" },
      label: "Summons",
    });
    store.patchThread(b.id, { archived: true });
    expect(store.listThreads().map((t) => t.id)).toEqual([a.id]);
    expect(store.listThreads({ archived: true }).map((t) => t.id)).toEqual([b.id]);
    store.patchThread(b.id, { archived: false });
    expect(store.listThreads()).toHaveLength(2);
  });

  it("names a new chat from the first question and keeps a title the person chose", () => {
    const { store } = open();
    const t = store.createThread({ origin: "sheet", originPage: null });
    turn(store, t.id, 1, "When is my reply to the voivode due, and what happens if I am a day late with it?");
    expect(store.getThread(t.id).title).toMatch(/^When is my reply to the voivode due/);
    store.patchThread(t.id, { title: "My reply" });
    turn(store, t.id, 2);
    expect(store.getThread(t.id).title).toBe("My reply");
  });

  it("searches titles and message text without treating % or _ as wildcards", () => {
    const { store } = open();
    const a = store.createThread({ origin: "page", originPage: null, title: "Insurance" });
    const b = store.createThread({ origin: "page", originPage: null });
    turn(store, b.id, 1, "Is 100% of the fee due?");
    expect(store.listThreads({ q: "insur" }).map((t) => t.id)).toEqual([a.id]);
    expect(store.listThreads({ q: "100%" }).map((t) => t.id)).toEqual([b.id]);
    expect(store.listThreads({ q: "%" }).map((t) => t.id)).toEqual([b.id]);
    expect(store.listThreads({ q: "1_0" })).toEqual([]);
  });

  it("pages messages 50 at a time by cursor, newest page first, in reading order", () => {
    const { store } = open();
    const t = store.createThread({ origin: "page", originPage: null });
    for (let i = 1; i <= 30; i++) turn(store, t.id, i);
    const first = store.messages(t.id);
    expect(first.messages).toHaveLength(CHAT.pageSize);
    expect(first.messages.at(-1)).toMatchObject({ role: "assistant", text: "answer 30" });
    expect(first.messages[0]).toMatchObject({ role: "user", text: "question 6" });
    expect(first.nextCursor).not.toBeNull();
    const older = store.messages(t.id, first.nextCursor!);
    expect(older.messages.map((m) => m.text)).toEqual(
      Array.from({ length: 5 }, (_, i) => [`question ${i + 1}`, `answer ${i + 1}`]).flat(),
    );
    expect(older.nextCursor).toBeNull();
  });

  it("refuses a second turn that read the same version, and saves nothing for it", () => {
    const { store } = open();
    const t = store.createThread({ origin: "page", originPage: null });
    const v = store.getThread(t.id).version;
    store.appendTurn(t.id, v, { text: "first" }, { text: "reply" });
    expect(() => store.appendTurn(t.id, v, { text: "second" }, { text: "reply" })).toThrowError(
      expect.objectContaining({ code: "thread_busy", status: 409 }),
    );
    expect(store.messages(t.id).messages.map((m) => m.text)).toEqual(["first", "reply"]);
  });

  it("holds 200 chats a person and 400 messages a chat", () => {
    const { store } = open();
    for (let i = 0; i < CHAT.maxThreadsPerPerson; i++) store.createThread({ origin: "page", originPage: null });
    expect(() => store.createThread({ origin: "page", originPage: null })).toThrowError(
      expect.objectContaining({ code: "chat_limit" }),
    );
    const t = store.listThreads()[0]!;
    for (let i = 0; i < CHAT.maxMessagesPerThread / 2; i++) turn(store, t.id, i);
    expect(() => turn(store, t.id, 999)).toThrowError(expect.objectContaining({ code: "chat_full" }));
    expect(store.messages(t.id).messages.length).toBe(CHAT.pageSize);
  });

  it("deletes a chat with its messages and drafts in one transaction, and only that chat", () => {
    const { store, sql } = open();
    const a = store.createThread({ origin: "page", originPage: null });
    const b = store.createThread({ origin: "page", originPage: null });
    turn(store, a.id, 1);
    turn(store, b.id, 1);
    sql.exec(`INSERT INTO chat_drafts (id, thread_id, kind, fields, status, created_at, updated_at)
      VALUES ('d1', ?, 'add_task', '{}', 'collecting', 1, 1)`, a.id);
    store.deleteThread(a.id);
    expect(sql.exec("SELECT COUNT(*) AS n FROM chat_messages WHERE thread_id = ?", a.id)[0]).toEqual({ n: 0 });
    expect(sql.exec("SELECT COUNT(*) AS n FROM chat_drafts")[0]).toEqual({ n: 0 });
    expect(store.messages(b.id).messages).toHaveLength(2);
    expect(() => store.getThread(a.id)).toThrowError(expect.objectContaining({ code: "not_in_case", status: 404 }));
  });

  it("gives an unknown id and a removed case the same plain refusals", () => {
    const { store } = open();
    expect(() => store.getThread("th_nope")).toThrowError("That chat is not in this case.");
    expect(() => store.messages("th_nope")).toThrowError("That chat is not in this case.");
    const gone = open(() => true).store;
    expect(() => gone.createThread({ origin: "page", originPage: null })).toThrowError(
      expect.objectContaining({ code: "person_removed", status: 410 }),
    );
  });
});

describe("/chat routes inside the case object", () => {
  const call = (store: CaseStore, chat: ChatStore, path: string, method = "GET", body?: unknown) =>
    handleCaseRequest(
      store,
      new Request(`https://case.do/chat/${path}`, {
        method,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      chat,
    );

  it("serves threads and keeps the case snapshot free of chats", async () => {
    const store = new CaseStore(memorySql());
    const chat = new ChatStore(localChatSql());
    const created = await (await call(store, chat, "threads", "POST", { origin: "sheet" })).json();
    expect(created.thread.id).toMatch(/^th_/);
    const turned = await call(store, chat, `threads/${created.thread.id}/turn`, "POST", {
      expectedVersion: 0,
      user: { text: "hi" },
      assistant: { text: "hello" },
    });
    expect(turned.status).toBe(201);
    const page = await (await call(store, chat, `threads/${created.thread.id}/messages`)).json();
    expect(page.messages.map((m: { text: string }) => m.text)).toEqual(["hi", "hello"]);
    expect(JSON.stringify(store.snapshot())).not.toContain("hello");
    const missing = await call(store, chat, "threads/th_other");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "That chat is not in this case.", code: "not_in_case" });
    expect((await call(store, chat, "threads", "POST", { origin: "bogus" })).status).toBe(400);
    expect((await handleCaseRequest(store, new Request("https://case.do/chat/threads"))).status).toBe(404);
  });
});
