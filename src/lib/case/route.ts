import { requirePerson } from "@/lib/people/request";
import { errorResponse } from "@/lib/server/http";
import { caseClient, CaseClientError, type CaseClient } from "./client";

const noStore = { "cache-control": "no-store" };
type Context = Awaited<ReturnType<typeof requirePerson>> & { body: () => Promise<unknown> };

/** Authenticate the account and resolve membership before any callback can touch a case. */
export async function withCase(
  req: Request,
  fn: (c: CaseClient, ctx: Context) => Promise<unknown>,
  status = 200,
): Promise<Response> {
  try {
    const person = await requirePerson(req);
    const body = async () => {
      try { return await req.json(); }
      catch { throw new CaseClientError(400, "Request body must be JSON", "invalid_json"); }
    };
    const data = await fn(caseClient(person.userId, person.env), { ...person, body });
    return Response.json(data, { status, headers: noStore });
  } catch (error) {
    const response = errorResponse(error);
    response.headers.set("cache-control", "no-store");
    return response;
  }
}
