import type { Env } from "../server/env";
import { ApiError } from "../server/http";

/** Prefixes end in a delimiter so deleting u_1 never touches u_10. Cursors are opaque provider tokens. */
export async function deleteAccountBlobs(env: Env, userId: string) {
  if (!env.BLOBS.list || !env.CACHE.list) {
    throw new ApiError(503, "Account storage is unavailable", "storage_unavailable");
  }
  await deleteAccountR2(env, userId);
  await deleteAccountKV(env, userId);
}

export async function deleteAccountR2(env: Env, userId: string) {
  if (!env.BLOBS.list) throw new ApiError(503, "Account storage is unavailable", "storage_unavailable");
  for (const root of ["looks", "inbound", "case", "photos"]) {
    let cursor: string | undefined;
    do {
      const page = await env.BLOBS.list({ prefix: `${root}/${userId}/`, cursor });
      if (page.objects.length) await env.BLOBS.delete(page.objects.map(object => object.key));
      cursor = page.truncated ? page.cursor : undefined;
      if (page.truncated && !cursor) throw new Error("Missing R2 continuation cursor");
    } while (cursor);
  }
}

/** Email readings and intake speech contain personal case content, despite their short TTLs. */
export async function deleteAccountKV(env: Env, userId: string) {
  if (!env.CACHE.list) throw new ApiError(503, "Account storage is unavailable", "storage_unavailable");
  for (const prefix of [`obscan:v8:${userId}:`, `obvoice:${userId}:`]) {
    let cursor: string | undefined;
    do {
      const page = await env.CACHE.list({ prefix, cursor });
      for (const key of page.keys) await env.CACHE.delete(key.name);
      cursor = page.list_complete ? undefined : page.cursor;
      if (!page.list_complete && !cursor) throw new Error("Missing KV continuation cursor");
    } while (cursor);
  }
}
