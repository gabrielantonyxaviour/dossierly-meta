import type { Env } from "../server/env";
import { ApiError } from "../server/http";
import { SAMPLE_USER_ID } from "../server/session";
import { disconnectAll } from "../server/connections/delete";
import { retireAccountAddress } from "../inbound/address";
import { deleteCaseData } from "../case/client";
import { deleteUserData } from "../server/ratelimit";
import { deleteAccountBlobs, deleteAccountKV, deleteAccountR2 } from "./blobs";
import { personalDataStatements } from "./rows";
import { recordLedger } from "../server/ledger";

/** External cleanup precedes the atomic D1 erasure, leaving failed storage cleanup retryable. */
export async function deleteAccount(env: Env, userId: string): Promise<void> {
  if (userId === SAMPLE_USER_ID) throw new ApiError(403, "The sample account cannot be deleted", "sample_account");
  await disconnectAll(env, userId);
  await retireAccountAddress(env, userId);
  await deleteCaseData(env, userId);
  await deleteUserData(env, userId);
  await deleteAccountBlobs(env, userId);
  await env.DB.batch(personalDataStatements(env, userId, Date.now()));
  // Requests already in flight may have written after the first cleanup pass.
  for (const [store, wipe] of [
    ["case", () => deleteCaseData(env, userId)],
    ["user", () => deleteUserData(env, userId)],
    ["r2", () => deleteAccountR2(env, userId)],
    ["kv", () => deleteAccountKV(env, userId)],
  ] as const) {
    try { await wipe(); }
    catch {
      try {
        await recordLedger(env, {
          userId: null, kind: "job", what: "account.delete.cleanup_failure", detail: { accountId: userId, store },
        });
      } catch { /* Logging must never turn a completed erasure into a failed request. */ }
    }
  }
}
