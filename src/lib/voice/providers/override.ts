import { z } from "zod";
import type { KVLike } from "../../server/env";
import { reportInvalid, validateVars } from "./chain";

const document = z.record(z.string(), z.string());
type Override = { values: Record<string, string>; invalid: boolean };
const resolved = Symbol("resolved voice config");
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
  const previous = (env as { [resolved]?: Override } | undefined)?.[resolved];
  if (previous) return { env, override_invalid: previous.invalid, revision: previous.values };
  const kv = voiceKv(env);
  if (!kv) return { env, override_invalid: false, revision: undefined };
  let entry = cache.get(kv);
  if (!entry || entry.expires <= Date.now()) {
    const previous = entry?.read;
    const read = readOverride(kv).then(async next => {
      const old = await previous;
      return old && old.invalid === next.invalid && JSON.stringify(old.values) === JSON.stringify(next.values)
        ? old : next;
    });
    entry = { expires: Date.now() + 60_000, read };
    cache.set(kv, entry);
  }
  const override = await entry.read;
  const scoped = Object.assign(Object.create(env ?? null), override.values, { [resolved]: override }) as T;
  return { env: scoped, revision: override.values, override_invalid: override.invalid };
}
