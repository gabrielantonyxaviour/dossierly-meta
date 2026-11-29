import { getEnv } from "@/lib/server/env";
import { ApiError } from "@/lib/server/http";
import { requireUserState } from "@/lib/server/session";
import { caseKey, HOLDER, personIdSchema } from "./identity";
import { openPerson, ownedPerson } from "./store";

export function selectedPerson(req: Request) {
  const query = new URL(req.url).searchParams.getAll("person");
  const header = req.headers.get("x-dossierly-person");
  if (query.length > 1 || (header !== null && query.length && header !== query[0])) {
    throw new ApiError(400, "Conflicting person selectors", "invalid_request");
  }
  return personIdSchema.parse(header ?? query[0] ?? HOLDER);
}

export async function requirePerson(req: Request) {
  const env = getEnv();
  const user = await requireUserState(req);
  const personId = selectedPerson(req);
  const explicit = req.headers.has("x-dossierly-person") || new URL(req.url).searchParams.has("person");
  // Old clients opt into the shared sample via the session. Every explicit selection uses the account directory.
  if (!explicit && user.userId !== user.accountId) return { ...user, env, personId };
  const row = await ownedPerson(env, user.accountId, personId);
  await openPerson(env, user.accountId, row);
  return { ...user, env, personId, userId: caseKey(user.accountId, personId) };
}
