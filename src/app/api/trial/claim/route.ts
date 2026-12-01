import { claimTrialLink, trialClaimInput } from "@/lib/billing/trials";
import { getEnv } from "@/lib/server/env";
import { errorResponse } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/ratelimit";
import { boundedJson, sameOrigin } from "@/lib/server/request";
import { requireUserState } from "@/lib/server/session";

export const dynamic = "force-dynamic";

/** A signed-in account takes a free trial from a share link (/trial/<token>). */
export async function POST(req: Request) {
  try {
    const env = getEnv();
    sameOrigin(req, env);
    const state = await requireUserState(req);
    if (!(await rateLimit(env, state.accountId, "trial_claim", 10, 3600)).ok) {
      return Response.json({ error: "Too many tries. Please wait a little.", code: "rate_limited" }, { status: 429 });
    }
    const { token } = await boundedJson(req, trialClaimInput, 1024);
    const paid = state.plan.kind !== "free" && !state.plan.trial;
    const out = await claimTrialLink(env, state.accountId, token, paid);
    return Response.json(out, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
