import type { Env } from "@/lib/server/env";
import { LETTER_LIMIT_MESSAGE, letterAllowed } from "@/lib/server/entitlements";
import { ApiError } from "@/lib/server/http";
import type { UserState } from "@/lib/server/session";
import { sha256Hex } from "@/lib/server/util";
import { FREE_LETTERS } from "./plans";

const RETRY_MS = 5 * 60_000;
type Reader = Pick<UserState, "accountId" | "plan" | "lettersUsed">;

/** The same ordered image payload within the retry window counts once, including across both photo readers. */
export async function letterFingerprint(accountId: string, pages: string[]) {
  const hashes = [];
  for (const page of pages) hashes.push(await sha256Hex(page));
  return sha256Hex([accountId, ...hashes].join("\n"));
}

async function hasReceipt(env: Env, account: string, fingerprint: string, now: number) {
  return !!await env.DB.prepare(
    "SELECT 1 FROM letter_read_receipts WHERE account_id = ? AND fingerprint = ? AND read_at > ?",
  ).bind(account, fingerprint, now - RETRY_MS).first();
}

export async function checkReadAllowance(env: Env, reader: Reader, fingerprint: string) {
  if (letterAllowed(reader.plan, reader.lettersUsed)) return;
  if (await hasReceipt(env, reader.accountId, fingerprint, Date.now())) return;
  throw new ApiError(402, LETTER_LIMIT_MESSAGE, "payment_required");
}

/** Recheck the live counter when the read succeeds. A competing read can have taken the last place. */
export async function countRead(env: Env, reader: Reader, fingerprint: string) {
  const now = Date.now();
  const id = reader.accountId;
  const [, inserted] = await env.DB.batch([
    env.DB.prepare("DELETE FROM letter_read_receipts WHERE account_id = ? AND read_at <= ?").bind(id, now - RETRY_MS),
    env.DB.prepare(`INSERT OR IGNORE INTO letter_read_receipts (account_id, fingerprint, read_at)
      SELECT id, ?, ? FROM users WHERE id = ? AND (letters_used < ? OR ? = 1)`)
      .bind(fingerprint, now, id, FREE_LETTERS, reader.plan.kind === "free" ? 0 : 1),
  ]) as { meta?: { changes?: number } }[];
  if (inserted.meta?.changes || await hasReceipt(env, id, fingerprint, now)) return;
  throw new ApiError(402, LETTER_LIMIT_MESSAGE, "payment_required");
}
