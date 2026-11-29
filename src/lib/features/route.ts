import { NextResponse } from "next/server";
import type { ZodType } from "zod";
import { ModelError } from "../model";
import { requirePerson } from "../people/request";
import type { UserState } from "../server/session";
import { caseKey } from "../people/identity";
import { getEnv } from "../server/env";
import { errorResponse as platformError, jsonError } from "../server/http";
import type { Ctx } from "../model";
import { boundedJson, sameOrigin } from "../server/request";

/** Parse + validate the body with zod, require a session, run the handler, map any failure to `{ error, code? }`. */
export async function handle<I, O>(
  request: Request, schema: ZodType<I>, run: (ctx: Ctx, input: I, state: UserState) => Promise<O>,
) {
  try {
    sameOrigin(request, getEnv());
    // A sample context is fictional data, never an authorization principal for private input or tasks.
    const state = await requirePerson(request);
    const body = await boundedJson(request, { parse: (value) => value }, 25_000_000);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return jsonError(400, `Invalid request: ${issue.path.join(".") || "body"} ${issue.message}`, "invalid_request");
    }
    const ctx: Ctx = { env: state.env, userId: caseKey(state.accountId, state.personId), origin: "user" };
    const result = await run(ctx, parsed.data, state);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ModelError) return jsonError(err.status, err.message, err.code);
    return platformError(err);
  }
}
