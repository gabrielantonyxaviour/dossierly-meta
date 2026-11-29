import { removePerson } from "@/lib/account/remove-person";
import { methodsAllowed } from "@/lib/server/get-only";
import { billingRoute } from "@/lib/billing/route";
import { importHousehold } from "@/lib/people/backfill";
import { personIdSchema } from "@/lib/people/identity";
import { editPerson } from "@/lib/people/schema";
import { openPerson, ownedPerson } from "@/lib/people/store";
import { personSummary } from "@/lib/people/summary";

type Context = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

export const PATCH = (req: Request, { params }: Context) =>
  billingRoute(req, editPerson, async (env, { accountId }, input) => {
    const row = await ownedPerson(env, accountId, personIdSchema.parse((await params).id));
    const c = await openPerson(env, accountId, row);
    await c.patchProfile({ fullName: input.name, relation: input.relation });
    return Response.json({ person: personSummary(row, await c.snapshot()) });
  });

export const DELETE = (req: Request, { params }: Context) =>
  billingRoute(req, null, async (env, { accountId }) => {
    const id = personIdSchema.parse((await params).id);
    await importHousehold(env, accountId);
    await removePerson(env, accountId, id);
    return Response.json({ ok: true });
  });

const unsupported = methodsAllowed("PATCH, DELETE");
export { unsupported as GET, unsupported as POST, unsupported as PUT, unsupported as HEAD };
