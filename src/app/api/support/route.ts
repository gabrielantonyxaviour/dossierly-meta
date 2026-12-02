import { getEnv } from "@/lib/server/env";
import { errorResponse } from "@/lib/server/http";
import { boundedJson, sameOrigin } from "@/lib/server/request";
import { requireUserState } from "@/lib/server/session";
import { messageInput, postUserMessage, threadId, userSupport } from "@/lib/support-chat/user";

export const dynamic = "force-dynamic";
const json = (body: unknown) => Response.json(body, { headers: { "cache-control": "no-store" } });

export async function GET(req: Request) {
  try {
    const { accountId } = await requireUserState(req);
    const id = new URL(req.url).searchParams.get("id");
    return json(await userSupport(getEnv(), accountId, id === null ? undefined : threadId.parse(id)));
  } catch (e) { return errorResponse(e); }
}

export async function POST(req: Request) {
  try {
    const env = getEnv();
    const { accountId } = await requireUserState(req);
    sameOrigin(req, env);
    const { body } = await boundedJson(req, messageInput);
    return json(await postUserMessage(env, accountId, body));
  } catch (e) { return errorResponse(e); }
}
