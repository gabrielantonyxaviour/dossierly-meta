import { deleteCaseData } from "../case/client";
import type { Env } from "../server/env";
import { recordLedger } from "../server/ledger";
import { deleteUserData } from "../server/ratelimit";
import { deleteAccountBlobs, deleteAccountKV, deleteAccountR2 } from "./blobs";

/** Every case owns its CaseDO, its reminder UserDO and its R2/KV namespace. */
export async function wipeCaseStorage(env: Env, key: string) {
  await deleteCaseData(env, key);
  await deleteUserData(env, key);
  await deleteAccountBlobs(env, key);
}

/** Requests already in flight may have written after the first pass. Try each store independently. */
export async function sweepDeletedAccount(env: Env, accountId: string, key: string) {
  for (const [store, wipe] of [
    ["case", () => deleteCaseData(env, key)],
    ["user", () => deleteUserData(env, key)],
    ["r2", () => deleteAccountR2(env, key)],
    ["kv", () => deleteAccountKV(env, key)],
  ] as const) {
    try { await wipe(); }
    catch {
      try {
        await recordLedger(env, {
          userId: null, kind: "job", what: "account.delete.cleanup_failure", detail: { accountId, store },
        });
      } catch { /* Logging must never turn a completed erasure into a failed request. */ }
    }
  }
}
