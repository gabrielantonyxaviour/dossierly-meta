import { z } from "zod";
import type { KVLike } from "../../server/env";
import { reportInvalid, validateVars } from "./chain";

const document = z.record(z.string(), z.string());
type Override = { values: Record<string, string>; invalid: boolean };
const cache = new WeakMap<KVLike, { expires: number; read: Promise<Override> }>();

export function voiceKv(env: object | undefined) {
  return (env as { CACHE?: KVLike } | undefined)?.CACHE;
}

async function readOverride(kv: KVLike): Promise<Override> {
  const raw = await kv.get("voice:config").catch(() => null);
  if (raw === null) return { values: {}, invalid: false };
  try {
    const values = document.parse(JSON.parse(raw));
    if (!validateVars(values).invalid.length) return { values, invalid: false };
  } catch { /* Reject the entire document, including any otherwise valid entries. */ }
  reportInvalid("override_invalid", ["voice:config"]);
  return { values: {}, invalid: true };
}

export async function voiceConfig<T extends object | undefined>(env: T) {
  const kv = voiceKv(env);
  if (!kv) return { env, override_invalid: false, revision: undefined };
  let entry = cache.get(kv);
  if (!entry || entry.expires <= Date.now()) {
    entry = { expires: Date.now() + 60_000, read: readOverride(kv) };
    cache.set(kv, entry);
  }
  const override = await entry.read;
  return { env: Object.assign(Object.create(env ?? null), override.values) as T, revision: override.values,
    override_invalid: override.invalid };
}
