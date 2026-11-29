import { z } from "zod";
import { withCase } from "../case/route";
import { ApiError } from "../server/http";
import { checkEmailOrigin } from "../server/email-auth";
import { getOrCreateAddress, rotateAddress } from "./address";

const rotateBody = z.object({}).strict();

export function addressHandler(action: "get" | "rotate") {
  return (req: Request) => withCase(req, async (_c, { env, accountId, personId }) => {
    if (action === "get") return getOrCreateAddress(env, accountId, Date.now(), personId);
    checkEmailOrigin(req, env);
    const text = await req.text();
    if (text.length > 100) throw new ApiError(413, "Request too large.", "request_too_large");
    let body: unknown = {};
    try { body = text.trim() ? JSON.parse(text) : {}; }
    catch { throw new ApiError(400, "Send valid JSON.", "invalid_json"); }
    rotateBody.parse(body);
    return rotateAddress(env, accountId, Date.now(), personId);
  });
}
