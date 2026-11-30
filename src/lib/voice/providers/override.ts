import { z } from "zod";
import type { KVLike } from "../../server/env";
import { reportInvalid, validateVars } from "./chain";

const document = z.record(z.string().startsWith("VOICE_"), z.unknown());
type Override = { values: Record<string, string>; invalid: boolean; invalidKeys: string[] };
const resolved = Symbol("resolved voice config");
const cache = new WeakMap<KVLike, { expires: number; read: Promise<Override> }>();

export function voiceKv(env: object | undefined) {
  return (env as { CACHE?: KVLike } | undefined)?.CACHE;
}

async function readOverride(kv: KVLike): Promise<Override> {
  const raw = await kv.get("voice:config").catch(() => null);
  if (raw === null) return { values: {}, invalid: false, invalidKeys: [] };
  try {
    const entries = document.parse(JSON.parse(raw));
    const { invalid } = validateVars(entries);
    const values: Record<string, string> = {};
    for (const [key, value] of Object.entries(entries)) {
      if (invalid.includes(key)) continue;
      if (typeof value === "string") values[key] = value;
      else invalid.push(key);
    }
    reportInvalid("config_invalid", invalid);
    return { values, invalid: invalid.length > 0, invalidKeys: invalid };
  } catch { /* Malformed documents and non-voice settings are never applied. */ }
  reportInvalid("override_invalid", ["voice:config"]);
  return { values: {}, invalid: true, invalidKeys: [] };
}

export async function voiceConfig<T extends object | undefined>(env: T) {
  const previous = (env as { [resolved]?: Override } | undefined)?.[resolved];
  if (previous) return {
    env, invalidKeys: previous.invalidKeys, override_invalid: previous.invalid, revision: previous.values,
  };
  const kv = voiceKv(env);
  if (!kv) return { env, invalidKeys: [], override_invalid: false, revision: undefined };
  let entry = cache.get(kv);
  if (!entry || entry.expires <= Date.now()) {
    const previous = entry?.read;
    const read = readOverride(kv).then(async next => {
      const old = await previous;
      return old && JSON.stringify(old) === JSON.stringify(next) ? old : next;
    });
    entry = { expires: Date.now() + 60_000, read };
    cache.set(kv, entry);
  }
  const override = await entry.read;
  const scoped = Object.assign(Object.create(env ?? null), override.values, { [resolved]: override }) as T;
  return {
    env: scoped, invalidKeys: override.invalidKeys, revision: override.values, override_invalid: override.invalid,
  };
}
