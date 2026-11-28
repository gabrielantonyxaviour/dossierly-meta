import type { Env } from "../server/env";
import { ApiError } from "../server/http";
import { SAMPLE_USER_ID } from "../server/session";
import { disconnectAll } from "../server/connections/delete";
import { retireAccountAddress } from "../inbound/address";
import { deleteCaseData } from "../case/client";
import { deleteUserData } from "../server/ratelimit";
import { deleteAccountBlobs } from "./blobs";
import { personalDataStatements } from "./rows";

/** External cleanup precedes the atomic D1 erasure, leaving failed storage cleanup retryable. */
export async function deleteAccount(env: Env, userId: string): Promise<void> {
  if (userId === SAMPLE_USER_ID) throw new ApiError(403, "The sample account cannot be deleted", "sample_account");
  await disconnectAll(env, userId);
  await retireAccountAddress(env, userId);
  await deleteCaseData(env, userId);
  await deleteUserData(env, userId);
  await deleteAccountBlobs(env, userId);
  await env.DB.batch(personalDataStatements(env, userId, Date.now()));
}
