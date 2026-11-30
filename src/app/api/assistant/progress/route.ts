import { progressSchema, recordProgress } from "@/lib/assistant/guide/progress";
import { assistantError, assistantGate, json, withinBurst } from "@/lib/assistant/route";
import { ApiError } from "@/lib/server/http";
import { boundedJson } from "@/lib/server/request";

export async function POST(req: Request) {
  try {
    const ctx = await assistantGate(req, { write: true });
    if (!ctx.guide) throw new ApiError(404, "Not found", "not_found");
    if (!(await withinBurst(ctx, "threads")))
      throw new ApiError(429, "Too many requests. Try again shortly.", "rate_limited");
    const input = await boundedJson(req, progressSchema, 2048);
    return json(await recordProgress(ctx, input));
  } catch (error) {
    return assistantError(error);
  }
}
