/*
 * The assistant flag (docs/agent-design.md 4.9). ASSISTANT_MODE is "off" (default; anything unknown counts as
 * off), "allow" (only accounts in ASSISTANT_ALLOW, so tagged test accounts see Mila on the live site while nobody
 * else does) or "on". ASSISTANT_ALLOW is a secret holding exact emails and +tag fragments. The client can never
 * turn the assistant on: it only receives the server's answer.
 */
import { verifiedEmail } from "../admin/auth";
import type { Env } from "../server/env";

export type AssistantMode = "off" | "allow" | "on";

export function assistantMode(env: Pick<Env, "ASSISTANT_MODE">): AssistantMode {
  const m = String(env.ASSISTANT_MODE ?? "").trim().toLowerCase();
  return m === "on" || m === "allow" ? m : "off";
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

/** Whether this account may use the assistant. Pass `email` when it is already known; otherwise it is looked up. */
export async function assistantEnabled(
  env: Pick<Env, "ASSISTANT_MODE" | "ASSISTANT_ALLOW" | "DB">,
  account: { accountId: string; email?: string | null },
): Promise<boolean> {
  const mode = assistantMode(env);
  if (mode === "off") return false;
  if (mode === "on") return true;
  const email = account.email === undefined ? await verifiedEmail(env as Env, account.accountId) : account.email;
  return allowedBy(env.ASSISTANT_ALLOW, email);
}
