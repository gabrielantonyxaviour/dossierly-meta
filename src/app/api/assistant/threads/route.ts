import { chatClient } from "@/lib/assistant/chat-client";
import { originPageFor } from "@/lib/assistant/page-context";
import { assistantError, assistantGate, json, sampleThread, toThreadDto, withinBurst } from "@/lib/assistant/route";
import { threadCreateSchema, threadsQuerySchema } from "@/lib/assistant/schema";
import { caseClient } from "@/lib/case/client";
import { ApiError } from "@/lib/server/http";
import { boundedJson } from "@/lib/server/request";

export const dynamic = "force-dynamic";

/** The active person's chats, pinned first then newest. Archived chats only with ?archived=1. */
export async function GET(req: Request) {
  try {
    const ctx = await assistantGate(req, { write: false });
    if (!(await withinBurst(ctx, "threads"))) throw new ApiError(429, "Too many requests. Try again shortly.", "rate_limited");
    const q = threadsQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
    if (ctx.sample) return json({ threads: [] });
    const threads = await chatClient(ctx.userId, ctx.env).list({ archived: q.archived === "1", page: q.page, q: q.q });
    return json({ threads: threads.map(toThreadDto) });
  } catch (e) {
    return assistantError(e);
  }
}

/** Starts an empty chat, remembering the page it was opened from. */
export async function POST(req: Request) {
  try {
    const ctx = await assistantGate(req, { write: true });
    if (!(await withinBurst(ctx, "threads"))) throw new ApiError(429, "Too many requests. Try again shortly.", "rate_limited");
    const body = await boundedJson(req, threadCreateSchema, 16_384);
    if (ctx.sample) return json({ thread: sampleThread(body.origin) }, 201);
    const snapshot = await caseClient(ctx.userId, ctx.env).snapshot();
    const thread = await chatClient(ctx.userId, ctx.env).create({ origin: body.origin, originPage: originPageFor(body.page_context, snapshot) });
    return json({ thread: toThreadDto(thread) }, 201);
  } catch (e) {
    return assistantError(e);
  }
}
