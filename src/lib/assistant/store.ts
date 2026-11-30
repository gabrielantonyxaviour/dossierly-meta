/*
 * Mila's chats, kept in the person's own CaseDO beside the case (docs/agent-design.md 4.4). The object is
 * addressed by caseKey(account, person), so no query here can cross people, and erasing the case erases the
 * chats. The constructor creates the tables, as CaseStore does. A thread has a version: a turn saves only if the
 * thread is still at the version it read, so two turns in one chat cannot both land.
 */
import { ApiError } from "../server/http";
import type { SqlLike } from "../case/store";
import { Q } from "./chat-sql";
import { CHAT } from "./limits";
import {
  historyMessage, type HistoryMessage,
  originPageSchema,
  type UiAction,
  type Block,
  type MessageDto,
  type OriginPage,
  type Ref,
  type Suggestion,
  type ThreadDto,
} from "./schema";

import { toMessage, type MessageRow } from "./message-row";

export class ChatError extends ApiError {}

/** The one sentence for a chat that is unknown, forged or another person's: they cannot be told apart. */
export const notInCase = () => new ChatError(404, "That chat is not in this case.", "not_in_case");

interface ThreadRow {
  id: string; title: string; pinned: number;
  origin: "page" | "sheet" | "call";
  origin_page: string | null;
  version: number;
  created_at: number;
  updated_at: number;
  archived_at: number | null;
}
export interface MessageIn {
  refused?: boolean;
  text: string;
  blocks?: Block[];
  refs?: Ref[];
  ui_actions?: UiAction[];
  suggestions?: Suggestion[];
  page?: string;
}
export interface Thread extends ThreadDto {
  version: number;
  archived: boolean;
}

const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const iso = (ms: number) => new Date(ms).toISOString();

function parseOriginPage(raw: string | null): OriginPage | null {
  if (!raw) return null;
  try {
    const r = originPageSchema.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

function toThread(r: ThreadRow): Thread {
  return {
    id: r.id,
    title: r.title,
    pinned: r.pinned === 1,
    origin: r.origin,
    originPage: parseOriginPage(r.origin_page),
    updatedAt: iso(r.updated_at),
    version: r.version,
    archived: r.archived_at !== null,
  };
}

function titleFrom(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  if (one.length <= 60) return one;
  const cut = one.slice(0, 60);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 30)).trimEnd()}…`;
}

export class ChatStore {
  constructor(
    private sql: SqlLike,
    private retired: () => boolean = () => false,
  ) {
    for (const q of [Q.threads, Q.threadsIdx, Q.messages, Q.messagesIdx, Q.drafts]) sql.exec(q);
  }

  private writable() {
    if (this.retired()) throw new ChatError(410, "This case was removed", "person_removed");
  }

  private row(id: string): ThreadRow {
    const r = this.sql.exec<ThreadRow>(Q.getThread, id)[0];
    if (!r) throw notInCase();
    return r;
  }

  getThread(id: string): Thread {
    return toThread(this.row(id));
  }

  listThreads(opts: { archived?: boolean; page?: string; q?: string } = {}): Thread[] {
    const where = [opts.archived ? "archived_at IS NOT NULL" : "archived_at IS NULL"];
    const args: unknown[] = [];
    if (opts.page) {
      where.push("json_extract(origin_page, '$.page') = ?");
      args.push(opts.page);
    }
    if (opts.q) {
      where.push(
        `(title LIKE ? ESCAPE '\\' OR id IN (SELECT thread_id FROM chat_messages WHERE content LIKE ? ESCAPE '\\'))`,
      );
      args.push(like(opts.q), like(opts.q));
    }
    const rows = this.sql.exec<ThreadRow>(
      `SELECT * FROM chat_threads WHERE ${where.join(" AND ")} ORDER BY pinned DESC, updated_at DESC, id LIMIT ?`,
      ...args,
      CHAT.maxThreadsPerPerson,
    );
    return rows.map(toThread);
  }

  createThread(input: { origin: Thread["origin"]; originPage: OriginPage | null; title?: string;
    callSessionId?: string }): Thread {
    return this.sql.transactionSync(() => {
      const id = input.callSessionId && input.origin === "call" ? `vc_${input.callSessionId}` : undefined;
      if (id) {
        this.writable();
        const existing = this.sql.exec<ThreadRow>(Q.getThread, id)[0];
        if (existing) return toThread(existing);
      }
      return this.insertThread(input, id);
    });
  }

  private insertThread(input: { origin: Thread["origin"]; originPage: OriginPage | null; title?: string },
    id = newId("th")): Thread {
    this.writable();
    if ((this.sql.exec<{ n: number }>(Q.countThreads)[0]?.n ?? 0) >= CHAT.maxThreadsPerPerson) {
      throw new ChatError(409, "There are too many chats. Delete one first.", "chat_limit");
    }
    const at = Date.now();
    this.sql.exec(
      Q.insertThread,
      id,
      (input.title ?? "").slice(0, CHAT.maxTitleChars),
      input.origin,
      input.originPage ? JSON.stringify(input.originPage) : null,
      at,
      at,
    );
    return this.getThread(id);
  }

  patchThread(id: string, patch: { title?: string; pinned?: boolean; archived?: boolean }): Thread {
    this.writable();
    return this.sql.transactionSync(() => {
      const r = this.row(id);
      const archivedAt =
        patch.archived === undefined ? r.archived_at : patch.archived ? (r.archived_at ?? Date.now()) : null;
      this.sql.exec(
        Q.updateThread,
        patch.title ?? r.title,
        (patch.pinned ?? r.pinned === 1) ? 1 : 0,
        archivedAt,
        Date.now(),
        id,
      );
      return this.getThread(id);
    });
  }

  /** The chat, its messages and its drafts, in one transaction (no reliance on cascades). */
  deleteThread(id: string): void {
    this.writable();
    this.sql.transactionSync(() => {
      this.row(id);
      this.sql.exec(Q.deleteMessages, id);
      this.sql.exec(Q.deleteDrafts, id);
      this.sql.exec(Q.deleteThread, id);
    });
  }

  /** The newest page first read, in reading order; `nextCursor` reaches the older ones (null when none). */
  messages(
    threadId: string,
    cursor?: string,
    limit: number = CHAT.pageSize,
  ): { messages: MessageDto[]; nextCursor: string | null } {
    this.row(threadId);
    const size = Math.min(Math.max(limit, 1), CHAT.pageSize);
    const before = cursor ? Number(cursor) : Number.MAX_SAFE_INTEGER;
    const rows = this.sql.exec<MessageRow>(Q.pageMessages, threadId, before, size + 1);
    const more = rows.length > size;
    const page = rows.slice(0, size);
    return { messages: page.map(toMessage).reverse(), nextCursor: more ? String(page[page.length - 1]!.seq) : null };
  }

  history(threadId: string, n: number): HistoryMessage[] {
    this.row(threadId);
    return this.sql
      .exec<MessageRow>(Q.pageMessages, threadId, Number.MAX_SAFE_INTEGER, n)
      .reverse()
      .filter((row) => {
        try {
          return JSON.parse(row.content)?.refused !== true;
        } catch {
          return false;
        }
      })
      .map(toMessage)
      .map(historyMessage);
  }

  async appendNote(threadId: string, key: string, message: MessageIn): Promise<string> {
    const bytes = new TextEncoder().encode(JSON.stringify([threadId, key]));
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const id = "ms_" + Array.from(hash.slice(0, 20), b => b.toString(16).padStart(2, "0")).join("");
    return this.sql.transactionSync(() => {
      this.writable();
      const thread = this.row(threadId);
      if (this.sql.exec("SELECT id FROM chat_messages WHERE thread_id = ? AND id = ?", threadId, id).length) return id;
      if ((this.sql.exec<{ n: number }>(Q.countMessages, threadId)[0]?.n ?? 0) >= CHAT.maxMessagesPerThread)
        throw new ChatError(409, "This chat is full. Start a new one.", "chat_full");
      const at = Date.now();
      this.sql.exec(Q.insertNote, id, threadId, JSON.stringify(message), at);
      this.sql.exec(Q.bumpThread, thread.title, at, threadId);
      return id;
    });
  }

  /** Saves the person's message and Mila's reply together, if the chat is still at `expectedVersion`. */
  appendTurn(
    threadId: string,
    expectedVersion: number,
    user: MessageIn,
    assistant: MessageIn,
  ): { messageIds: [string, string]; thread: Thread } {
    return this.sql.transactionSync(() => this.insertTurn(threadId, expectedVersion, user, assistant));
  }

  startTurn(origin: Thread["origin"], originPage: OriginPage | null, user: MessageIn, assistant: MessageIn) {
    return this.sql.transactionSync(() => {
      const thread = this.insertThread({ origin, originPage });
      return this.insertTurn(thread.id, thread.version, user, assistant);
    });
  }

  private insertTurn(threadId: string, expectedVersion: number, user: MessageIn, assistant: MessageIn) {
    this.writable();
    const r = this.row(threadId);
    if (r.version !== expectedVersion)
      throw new ChatError(409, "This chat changed while Mila was answering.", "thread_busy");
    if ((this.sql.exec<{ n: number }>(Q.countMessages, threadId)[0]?.n ?? 0) + 2 > CHAT.maxMessagesPerThread) {
      throw new ChatError(409, "This chat is full. Start a new one.", "chat_full");
    }
    const at = Date.now();
    const ids: [string, string] = [newId("ms"), newId("ms")];
    const put = (id: string, role: "user" | "assistant", m: MessageIn, when: number) => {
      const { text, blocks, refs, suggestions } = m;
      this.sql.exec(
        Q.insertMessage,
        id,
        threadId,
        role,
        JSON.stringify({
          text,
          ...(m.refused ? { refused: true } : {}),
          ...(blocks?.length ? { blocks } : {}),
          ...(m.ui_actions?.length ? { ui_actions: m.ui_actions } : {}),
          ...(refs?.length ? { refs } : {}),
          ...(suggestions?.length ? { suggestions } : {}),
        }),
        m.page ?? null,
        when,
      );
    };
    put(ids[0], "user", user, at);
    put(ids[1], "assistant", assistant, at);
    this.sql.exec(Q.bumpThread, r.title || titleFrom(user.text), at, threadId);
    return { messageIds: ids, thread: this.getThread(threadId) };
  }
}
