import { billingRoute } from "@/lib/billing/route";
import { eraseArchive } from "@/lib/case-archive/purge";
import { archiveIdSchema } from "@/lib/case-archive/route";
import { methodsAllowed } from "@/lib/server/get-only";

type Context = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

/** Erase now: the deleted case is gone at once instead of after 30 days. Cannot be undone. */
export const DELETE = (req: Request, { params }: Context) => billingRoute(req, null, async (env, { accountId }) => {
  await eraseArchive(env, accountId, archiveIdSchema.parse((await params).id));
  return Response.json({ ok: true });
});

const unsupported = methodsAllowed("DELETE");
export { unsupported as GET, unsupported as POST, unsupported as PUT, unsupported as PATCH };
