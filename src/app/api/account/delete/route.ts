import { z } from "zod";
import { deleteAccount } from "@/lib/account/delete";
import { getEnv } from "@/lib/server/env";
import { ApiError, errorResponse, readJson } from "@/lib/server/http";
import { clearedCookie, requireUserState, SAMPLE_USER_ID, userIdFromRequest } from "@/lib/server/session";
import { checkEmailOrigin } from "@/lib/server/email-auth";

export const dynamic = "force-dynamic";
const schema = z.object({ confirm: z.literal("DELETE") }).strict();

export async function POST(req: Request): Promise<Response> {
  try {
    const env = getEnv();
    if (await userIdFromRequest(req, env) === SAMPLE_USER_ID) {
      throw new ApiError(403, "The sample account cannot be deleted", "sample_account");
    }
    const { accountId, plan } = await requireUserState(req);
    await readJson(req, schema);
    checkEmailOrigin(req, env);
    const pending = await env.DB.prepare(`SELECT 1 FROM purchases WHERE user_id = ?
      AND status NOT IN ('succeeded', 'failed', 'expired', 'refunded') AND created_at >= ? LIMIT 1`)
      .bind(accountId, Date.now() - 30 * 60_000).first();
    if (pending) {
      throw new ApiError(409, "A payment is still being processed. Try again in a few minutes.", "payment_pending");
    }
    await deleteAccount(env, accountId);
    return Response.json({ ok: true, hadPaidPlan: plan.kind === "one_case" || plan.kind === "household_year" }, {
      headers: { "set-cookie": clearedCookie(env), "cache-control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
