import type { Env, DOStubLike } from "./env";
import { ApiError, errorResponse, requireBridge } from "./http";

export const DELETE_ALL_PATH = "/internal/delete-all";
export const RETIRE_CASE_HEADER = "x-retire-person-case";

/** Destructive operations require the same server-only bearer credential as bridge operations. */
export async function handleDeleteAll(req: Request, env: Pick<Env, "BRIDGE_SECRET">, wipe: () => Promise<void>) {
  try {
    requireBridge(req, env);
    if (req.method !== "POST") throw new ApiError(405, "Use POST", "method_not_allowed");
    await wipe();
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function deleteAllFromStub(env: Env, stub: DOStubLike, host: "case" | "user", retire = false) {
  if (!env.BRIDGE_SECRET) throw new ApiError(503, "Account storage is unavailable", "storage_unavailable");
  const res = await stub.fetch(`https://${host}.do${DELETE_ALL_PATH}`, {
    method: "POST", headers: { authorization: `Bearer ${env.BRIDGE_SECRET}`, ...(retire && { [RETIRE_CASE_HEADER]: "1" }) },
  });
  if (!res.ok) throw new ApiError(503, "Could not clear account storage. Try again.", "storage_unavailable");
}
