import { ARCHIVE_PATH, type CaseDump } from "../case/archive-do";
import { caseStub } from "../case/client";
import type { Env } from "../server/env";
import { ApiError } from "../server/http";

/* Storage helpers for deleted cases: the CaseDO archive calls and the R2 copies. */

export const KEEP_DAYS = 30;
export const KEEP_MS = KEEP_DAYS * 86_400_000;
/** Every R2 root a case writes under `<root>/<case key>/`, as account deletion erases them. */
export const CASE_ROOTS = ["case", "looks", "inbound", "photos"] as const;
export const ONBOARDING_COLUMNS = [
  "step", "language", "needs", "reviewed_needs", "revision", "case_id", "completed_at", "updated_at",
] as const;

export type Manifest = {
  v: 1;
  personId: string;
  dump: CaseDump;
  onboarding: Record<string, unknown> | null;
  /** Original R2 keys; each copy sits at `<archive prefix>blobs/<original key>`. */
  blobs: string[];
};

export const archivePrefix = (accountId: string, id?: string) => `archives/${accountId}/${id ? `${id}/` : ""}`;
export const manifestKey = (accountId: string, id: string) => `${archivePrefix(accountId, id)}case.json`;

async function doCall<T>(env: Env, key: string, action: string, body?: unknown): Promise<T> {
  if (!env.BRIDGE_SECRET) throw new ApiError(503, "Case storage is unavailable", "storage_unavailable");
  const res = await caseStub(key, env).fetch(`https://case.do${ARCHIVE_PATH}/${action}`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.BRIDGE_SECRET}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) {
    if (res.status === 409) throw new ApiError(409, data.error ?? "The case changed. Try again.", data.code);
    throw new ApiError(503, "Could not reach this case. Try again.", "storage_unavailable");
  }
  return data as T;
}

export const exportCase = (env: Env, key: string) => doCall<{ dump: CaseDump; digest: string }>(env, key, "export");
export const clearCase = (env: Env, key: string, digest: string) => doCall(env, key, "clear", { digest });
export const loadCase = (env: Env, key: string, dump: CaseDump) => doCall(env, key, "load", dump);

export async function listKeys(env: Env, prefix: string): Promise<string[]> {
  if (!env.BLOBS.list) throw new ApiError(503, "Case storage is unavailable", "storage_unavailable");
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.BLOBS.list({ prefix, cursor });
    keys.push(...page.objects.map((o) => o.key));
    cursor = page.truncated ? page.cursor : undefined;
    if (page.truncated && !cursor) throw new Error("Missing R2 continuation cursor");
  } while (cursor);
  return keys;
}

export async function copyBlob(env: Env, from: string, to: string): Promise<boolean> {
  const object = await env.BLOBS.get(from);
  if (!object) return false;
  await env.BLOBS.put(to, await object.arrayBuffer());
  return true;
}

export async function deletePrefix(env: Env, prefix: string): Promise<void> {
  const keys = await listKeys(env, prefix);
  for (let i = 0; i < keys.length; i += 500) await env.BLOBS.delete(keys.slice(i, i + 500));
}

export async function readManifest(env: Env, accountId: string, id: string): Promise<Manifest | null> {
  const object = await env.BLOBS.get(manifestKey(accountId, id));
  if (!object) return null;
  return JSON.parse(new TextDecoder().decode(await object.arrayBuffer())) as Manifest;
}
