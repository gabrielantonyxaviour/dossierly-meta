import { methodsAllowed } from "@/lib/server/get-only";
import { billingRoute } from "@/lib/billing/route";
import { newPerson } from "@/lib/people/schema";
import { addPerson } from "@/lib/people/store";
import { householdCases, newPersonSummary, personSummary } from "@/lib/people/summary";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => billingRoute(req, null, async (env, { accountId }) => {
  const cases = await householdCases(env, accountId);
  return Response.json({ people: cases.map(({ row, snapshot }) => personSummary(row, snapshot)) });
});

export const POST = (req: Request) => billingRoute(req, newPerson, async (env, { accountId }, input) => {
  const row = await addPerson(env, accountId, input);
  return Response.json({ person: newPersonSummary(row) }, { status: 201 });
});

const unsupported = methodsAllowed("GET, HEAD, POST");
export { unsupported as PUT, unsupported as PATCH, unsupported as DELETE };
