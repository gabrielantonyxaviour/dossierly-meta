import { HOLDER, splitCaseKey } from "../people/identity";
import type { Env } from "../server/env";
import { ApiError } from "../server/http";

/** A slow model or attachment download may finish after deletion has already swept this case. */
async function discardIfRemoved(env: Env, caseId: string, discard: () => Promise<void>) {
  const { accountId, personId } = splitCaseKey(caseId);
  if (personId === HOLDER) return;
  const active = await env.DB.prepare("SELECT 1 FROM people WHERE user_id=? AND id=? AND state='active'")
    .bind(accountId, personId).first();
  if (active) return;
  await discard();
  throw new ApiError(410, "This case was removed", "person_removed");
}

export async function writeCaseBlob(env: Env, caseId: string, key: string, data: string | Uint8Array | ArrayBuffer) {
  await env.BLOBS.put(key, data);
  await discardIfRemoved(env, caseId, () => env.BLOBS.delete(key));
}

export async function writeCaseCache(env: Env, caseId: string, key: string, value: string, expirationTtl: number) {
  await env.CACHE.put(key, value, { expirationTtl });
  await discardIfRemoved(env, caseId, () => env.CACHE.delete(key));
}
