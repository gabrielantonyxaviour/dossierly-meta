import { chatClient } from "@/lib/assistant/chat-client";
import { assistantError, assistantGate, json, toThreadDto, withinBurst } from "@/lib/assistant/route";
import { withoutGuide, messagesQuerySchema, threadPatchSchema } from "@/lib/assistant/schema";
import { notInCase } from "@/lib/assistant/store";
import { ApiError } from "@/lib/server/http";
import { boundedJson } from "@/lib/server/request";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function open(req: Request, write: boolean) {
  const ctx = await assistantGate(req, { write });
  if (!(await withinBurst(ctx, "threads"))) throw new ApiError(429, "Too many requests. Try again shortly.", "rate_limited");
  // A chat of the shared sample case is never saved, so every id there is unknown.
  if (ctx.sample) throw notInCase();
  return { ctx, chat: chatClient(ctx.userId, ctx.env) };
}

/** One chat's newest messages (50), with `nextCursor` for the older ones. 404 not_in_case for any chat that is not this person's. */
export async function GET(req: Request, { params }: Ctx) {
  try {
    const { chat, ctx } = await open(req, false);
    const { cursor } = messagesQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
    const page = await chat.messages((await params).id, cursor);
    const messages = ctx.guide ? page.messages : page.messages.flatMap(withoutGuide);
    return json({ thread: toThreadDto(page.thread), messages, nextCursor: page.nextCursor });
  } catch (e) {
    return assistantError(e);
  }
}

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const { chat } = await open(req, true);
    const patch = await boundedJson(req, threadPatchSchema, 4096);
    return json({ thread: toThreadDto(await chat.patch((await params).id, patch)) });
  } catch (e) {
    return assistantError(e);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const { chat } = await open(req, true);
    await chat.remove((await params).id);
    return json({ ok: true });
  } catch (e) {
    return assistantError(e);
  }
}
