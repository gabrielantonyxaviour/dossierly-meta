import { z } from "zod";
import { deleteAccount } from "@/lib/account/delete";
import { getEnv } from "@/lib/server/env";
import { ApiError, errorResponse, readJson } from "@/lib/server/http";
import { clearedCookie, requireUserState, SAMPLE_USER_ID, userIdFromRequest } from "@/lib/server/session";
import { checkEmailOrigin } from "@/lib/server/email-auth";

export const dynamic = "force-dynamic";
const schema = z.object({ confirm: z.literal("DELETE") }).strict();

export async function POST(req: Request): Promise<Response> {
  try {
    const env = getEnv();
    if (await userIdFromRequest(req, env) === SAMPLE_USER_ID) {
      throw new ApiError(403, "The sample account cannot be deleted", "sample_account");
    }
    const { accountId } = await requireUserState(req);
    await readJson(req, schema);
    checkEmailOrigin(req, env);
    await deleteAccount(env, accountId);
    return Response.json({ ok: true }, {
      headers: { "set-cookie": clearedCookie(env), "cache-control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
