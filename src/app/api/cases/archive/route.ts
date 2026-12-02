import { z } from "zod";
import { billingRoute } from "@/lib/billing/route";
import { archiveCase } from "@/lib/case-archive/archive";
import { archiveLimit } from "@/lib/case-archive/route";
import { HOLDER, personIdSchema } from "@/lib/people/identity";
import { methodsAllowed } from "@/lib/server/get-only";

export const dynamic = "force-dynamic";

const Body = z.object({ personId: personIdSchema }).strict();

/** Deletes one person's case. It is kept 30 days (restorable from Settings), then erased. */
export const POST = (req: Request) => billingRoute(req, Body, async (env, { accountId }, { personId }) => {
  await archiveLimit(env, accountId);
  const archive = await archiveCase(env, accountId, personId);
  return Response.json({ archive, next: personId === HOLDER ? "/onboarding" : "/app/people" });
});

const unsupported = methodsAllowed("POST");
export { unsupported as GET, unsupported as PUT, unsupported as PATCH, unsupported as DELETE };
