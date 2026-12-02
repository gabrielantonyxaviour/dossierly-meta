import { billingRoute } from "@/lib/billing/route";
import { archiveIdSchema, archiveLimit } from "@/lib/case-archive/route";
import { restoreCase } from "@/lib/case-archive/restore";
import { methodsAllowed } from "@/lib/server/get-only";

type Context = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

/** Brings a deleted case back exactly as it was (the holder's replaces a newly started case, which is kept 30 days). */
export const POST = (req: Request, { params }: Context) => billingRoute(req, null, async (env, { accountId }) => {
  const id = archiveIdSchema.parse((await params).id);
  await archiveLimit(env, accountId);
  return Response.json(await restoreCase(env, accountId, id));
});

const unsupported = methodsAllowed("POST");
export { unsupported as GET, unsupported as PUT, unsupported as PATCH, unsupported as DELETE };
