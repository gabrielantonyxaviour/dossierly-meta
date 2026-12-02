import { billingRoute } from "@/lib/billing/route";
import { listArchives } from "@/lib/case-archive/purge";
import { KEEP_DAYS } from "@/lib/case-archive/storage";
import { methodsAllowed } from "@/lib/server/get-only";

export const dynamic = "force-dynamic";

/** Deleted cases still inside their 30 days, newest first. */
export const GET = (req: Request) => billingRoute(req, null, async (env, { accountId }) =>
  Response.json({ archives: await listArchives(env, accountId), keepDays: KEEP_DAYS }));

const unsupported = methodsAllowed("GET, HEAD");
export { unsupported as POST, unsupported as PUT, unsupported as PATCH, unsupported as DELETE };
