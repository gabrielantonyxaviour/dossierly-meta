/*
 * The assistant flag (docs/agent-design.md 4.9). ASSISTANT_MODE is "off" (default; anything unknown counts as
 * off), "allow" (only accounts in ASSISTANT_ALLOW, so tagged test accounts see Mila on the live site while nobody
 * else does) or "on". ASSISTANT_ALLOW is a secret holding exact emails and +tag fragments. The client can never
 * turn the assistant on: it only receives the server's answer.
 */
import { verifiedEmail } from "../admin/auth";
import type { Env } from "../server/env";

export type AssistantMode = "off" | "allow" | "on";

function modeOf(value?: string): AssistantMode {
  const m = String(value ?? "").trim().toLowerCase();
  return m === "on" || m === "allow" ? m : "off";
}

export function assistantMode(env: Pick<Env, "ASSISTANT_MODE">): AssistantMode {
  return modeOf(env.ASSISTANT_MODE);
}

/** Entries holding "@" are exact emails; entries starting with "+" match any address whose local part contains them. */
export function allowedBy(list: string | undefined, email: string | null | undefined): boolean {
  const mail = (email ?? "").trim().toLowerCase();
  if (!mail.includes("@")) return false;
  const local = mail.slice(0, mail.lastIndexOf("@"));
  return String(list ?? "").split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean).some((entry) => {
    if (entry.includes("@")) return entry === mail;
    return entry.startsWith("+") && entry.length >= 3 && local.includes(entry);
  });
}

type Account = { accountId: string; email?: string | null };
type AllowEnv = Pick<Env, "ASSISTANT_ALLOW" | "DB">;

async function enabledFor(mode: AssistantMode, env: AllowEnv, account: Account): Promise<boolean> {
  if (mode !== "allow") return mode === "on";
  const email = account.email === undefined ? await verifiedEmail(env as Env, account.accountId) : account.email;
  return allowedBy(env.ASSISTANT_ALLOW, email);
}

export function assistantEnabled(env: AllowEnv & Pick<Env, "ASSISTANT_MODE">, account: Account): Promise<boolean> {
  return enabledFor(assistantMode(env), env, account);
}

export function guideEnabled(env: AllowEnv & Pick<Env, "ASSISTANT_GUIDE">, account: Account): Promise<boolean> {
  return enabledFor(modeOf(env.ASSISTANT_GUIDE), env, account);
}
