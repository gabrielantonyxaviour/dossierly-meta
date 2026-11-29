/* How the API routes reach a person's chats: the same Durable Object stub caseClient uses, under /chat/*. */
import { caseStub } from "../case/client";
import { getEnv, type Env } from "../server/env";
import { ApiError } from "../server/http";
import type { HistoryMessage, MessageDto, OriginPage } from "./schema";
import type { MessageIn, Thread } from "./store";

export interface ChatApi {
  appendNote(threadId: string, key: string, message: MessageIn): Promise<{ message_id: string }>;
  list(opts?: { archived?: boolean; page?: string; q?: string }): Promise<Thread[]>;
  create(input: {
    origin: "page" | "sheet" | "call";
    originPage: OriginPage | null;
    title?: string;
  }): Promise<Thread>;
  get(id: string): Promise<Thread>;
  patch(id: string, patch: { title?: string; pinned?: boolean; archived?: boolean }): Promise<Thread>;
  remove(id: string): Promise<void>;
  messages(
    id: string,
    cursor?: string,
  ): Promise<{ thread: Thread; messages: MessageDto[]; nextCursor: string | null }>;
  history(id: string, n: number): Promise<HistoryMessage[]>;
  startTurn(
    origin: Thread["origin"],
    originPage: OriginPage | null,
    user: MessageIn,
    assistant: MessageIn,
    signal?: AbortSignal,
  ): Promise<{ messageIds: [string, string]; thread: Thread }>;
  appendTurn(
    id: string,
    expectedVersion: number,
    user: MessageIn,
    assistant: MessageIn,
    signal?: AbortSignal,
  ): Promise<{ messageIds: [string, string]; thread: Thread }>;
}

export function chatClient(userId: string, env: Env = getEnv()): ChatApi {
  const call = async <T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> => {
    const res = await caseStub(userId, env).fetch(`https://case.do/chat/${path}`, {
      method, signal,
      ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    if (!res.ok) throw new ApiError(res.status, data.error ?? "Chat request failed", data.code);
    return data as T;
  };
  const enc = encodeURIComponent;
  return {
    list: async (o = {}) => {
      const q = new URLSearchParams();
      if (o.archived) q.set("archived", "1");
      if (o.page) q.set("page", o.page);
      if (o.q) q.set("q", o.q);
      return (await call<{ threads: Thread[] }>(`threads?${q}`)).threads;
    },
    create: async (input) => (await call<{ thread: Thread }>("threads", "POST", input)).thread,
    get: async (id) => (await call<{ thread: Thread }>(`threads/${enc(id)}`)).thread,
    patch: async (id, patch) => (await call<{ thread: Thread }>(`threads/${enc(id)}`, "PATCH", patch)).thread,
    remove: async (id) => void (await call(`threads/${enc(id)}`, "DELETE")),
    messages: (id, cursor) => call(`threads/${enc(id)}/messages${cursor ? `?cursor=${enc(cursor)}` : ""}`),
    history: async (id, n) =>
      (
        await call<{ messages: HistoryMessage[] }>(
          `threads/${enc(id)}/history?n=${n}`,
        )
      ).messages,
    startTurn: (origin, originPage, user, assistant, signal) =>
      call("first-turn", "POST", { origin, originPage, user, assistant }, signal),
    appendNote: (id, key, message) => call(`threads/${enc(id)}/note`, "POST", { key, message }),
    appendTurn: (id, expectedVersion, user, assistant, signal) =>
      call(`threads/${enc(id)}/turn`, "POST", { expectedVersion, user, assistant }, signal),
  };
}
