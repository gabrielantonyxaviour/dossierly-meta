import { z } from "zod";
import { caseClient } from "../../case/client";
import type { Env } from "../../server/env";
import { ApiError } from "../../server/http";
import { chatClient } from "../chat-client";
import { LIVE_WALKTHROUGH_IDS } from "../registry/walkthroughs";
import type { AssistantCtx } from "../route";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const progressSchema = z.object({
  walkthrough_id: z.enum(LIVE_WALKTHROUGH_IDS), steps: z.number().int().min(1).max(12), thread_id: id.optional(),
  saved_ref: z.object({ collection: z.literal("deadlines"), id }).strict().optional(),
}).strict();

export async function completedWalkthroughs(env: Env, accountId: string): Promise<Set<string>> {
  const rows = await env.DB.prepare("SELECT walkthrough_id FROM assistant_progress WHERE account_id = ?")
    .bind(accountId).all<{ walkthrough_id: string }>();
  return new Set(rows.results.map(r => r.walkthrough_id));
}

export async function recordProgress(ctx: AssistantCtx, input: z.infer<typeof progressSchema>) {
  const { walkthrough_id, thread_id, saved_ref, steps } = input;
  if (saved_ref) {
    const snap = await caseClient(ctx.userId, ctx.env).snapshot();
    if (!snap.deadlines.some(d => d.id === saved_ref.id && d.triggeredBy))
      throw new ApiError(404, "That item is not in this case.", "not_in_case");
  }
  if (ctx.sample) return { walkthrough_id, completed_at: null };
  // The note checks thread ownership first. Both writes are idempotent if the second store needs a retry.
  const note = thread_id && await chatClient(ctx.userId, ctx.env).appendNote(thread_id,
    `wt:${walkthrough_id}:${saved_ref?.id ?? ""}`, { text: "", blocks: [{
      type: "walkthrough_done", walkthroughId: walkthrough_id, steps,
      ...(saved_ref ? { deadlineId: saved_ref.id } : {}),
    }] });
  await ctx.env.DB.prepare(`INSERT INTO assistant_progress (account_id,walkthrough_id,completed_at)
    VALUES (?,?,?) ON CONFLICT DO NOTHING`).bind(ctx.accountId, walkthrough_id, Date.now()).run();
  const row = await ctx.env.DB.prepare(`SELECT completed_at FROM assistant_progress
    WHERE account_id=? AND walkthrough_id=?`).bind(ctx.accountId, walkthrough_id).first<{ completed_at: number }>();
  return { walkthrough_id, completed_at: row!.completed_at, ...(note || {}) };
}
