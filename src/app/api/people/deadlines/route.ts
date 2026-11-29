import { billingRoute } from "@/lib/billing/route";
import { combinedDeadlines } from "@/lib/people/summary";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => billingRoute(req, null, async (env, { accountId }) =>
  Response.json({ deadlines: await combinedDeadlines(env, accountId) }));

export { POST, PUT, PATCH, DELETE } from "@/lib/server/get-only";
