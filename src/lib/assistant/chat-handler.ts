/*
 * The `/chat/*` routes inside a person's CaseDO (called by handleCaseRequest before its collection switch):
 *   GET|POST /chat/threads            GET|PATCH|DELETE /chat/threads/:id
 *   GET /chat/threads/:id/messages?cursor=&limit=     GET /chat/threads/:id/history?n=
 *   POST /chat/threads/:id/turn       { expectedVersion, user, assistant }
 */
import { z } from "zod";
import { ChatError, type ChatStore } from "./store";
import { CHAT, TURN } from "./limits";
import { blockSchema, originPageSchema, refSchema,
  suggestionSchema, threadPatchSchema, uiActionsSchema } from "./schema";

const json = (body: unknown, status = 200) => Response.json(body, { status });

const createSchema = z
  .object({
    origin: z.enum(["page", "sheet", "call"]),
    originPage: originPageSchema.nullable().optional(),
    title: z.string().max(CHAT.maxTitleChars).optional(),
  })
  .strict();

const messageSchema = z
  .object({
    text: z.string().max(12_000),
    refused: z.boolean().optional(),
    blocks: z.array(blockSchema).max(8).optional(),
    ui_actions: uiActionsSchema.optional(),
    refs: z.array(refSchema).max(12).optional(),
    suggestions: z.array(suggestionSchema).max(TURN.maxSuggestions).optional(),
    page: z.string().max(40).optional(),
  })
  .strict();

export const appendSchema = z
  .object({
    expectedVersion: z.number().int().min(0),
    user: messageSchema,
    assistant: messageSchema,
  })
  .strict();

const int = (v: string | null, fallback: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : fallback;
};

export async function handleChatRequest(chat: ChatStore, req: Request, parts: string[]): Promise<Response> {
  const [, section, id, action] = parts;
  const url = new URL(req.url);
  const m = req.method;
  const body = async () => {
    try {
      return await req.json();
    } catch {
      throw new ChatError(400, "Request body must be JSON", "invalid_json");
    }
  };
  if (section === "first-turn" && parts.length === 2 && m === "POST") {
    const input = createSchema.extend({ user: messageSchema, assistant: messageSchema }).parse(await body());
    req.signal.throwIfAborted();
    return json(chat.startTurn(input.origin, input.originPage ?? null, input.user, input.assistant), 201);
  }
  if (section !== "threads" || parts.length > 4) throw new ChatError(404, "Not found", "not_found");
  if (!id) {
    if (m === "GET") {
      const page = url.searchParams.get("page") ?? undefined;
      const q = url.searchParams.get("q") ?? undefined;
      return json({ threads: chat.listThreads({ archived: url.searchParams.get("archived") === "1", page, q }) });
    }
    if (m === "POST") {
      const input = createSchema.extend({
        callSessionId: z.string().regex(/^[0-9a-f-]{32,36}$/i).optional(),
      }).refine(v => !v.callSessionId || v.origin === "call").parse(await body());
      return json(
        {
          thread: chat.createThread({
            origin: input.origin,
            originPage: input.originPage ?? null,
            title: input.title, callSessionId: input.callSessionId,
          }),
        },
        201,
      );
    }
  } else if (!action) {
    if (m === "GET") return json({ thread: chat.getThread(id) });
    if (m === "PATCH") return json({ thread: chat.patchThread(id, threadPatchSchema.parse(await body())) });
    if (m === "DELETE") {
      chat.deleteThread(id);
      return json({ ok: true });
    }
  } else if (action === "messages" && m === "GET") {
    const cursor = url.searchParams.get("cursor") ?? undefined;
    if (cursor && !/^\d{1,12}$/.test(cursor)) throw new ChatError(400, "Invalid cursor", "invalid_request");
    return json({
      thread: chat.getThread(id),
      ...chat.messages(id, cursor, int(url.searchParams.get("limit"), CHAT.pageSize, CHAT.pageSize)),
    });
  } else if (action === "history" && m === "GET") {
    return json({
      thread: chat.getThread(id),
      messages: chat.history(id, int(url.searchParams.get("n"), TURN.historyMessages, 50)),
    });
  } else if (action === "note" && m === "POST") {
    const note = z.object({ key: z.string().min(1).max(160), message: messageSchema }).strict().parse(await body());
    return json({ message_id: await chat.appendNote(id, note.key, note.message) });
  } else if (action === "turn" && m === "POST") {
    const input = appendSchema.parse(await body());
    req.signal.throwIfAborted();
    return json(chat.appendTurn(id, input.expectedVersion, input.user, input.assistant), 201);
  }
  throw new ChatError(405, "Method not allowed", "method_not_allowed");
}
