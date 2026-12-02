import { caseKey } from "../people/identity";
import type { Env } from "../server/env";
import { auditScrubStatements } from "./audit";

/** These tables use the case storage key. Account-level connections and billing use the account id. */
export function scopedCaseRows(env: Env, accountId: string, personId: string) {
  const key = caseKey(accountId, personId);
  return [
    ...["tasks", "asr_jobs"].map(table => env.DB.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(key)),
    env.DB.prepare("DELETE FROM mcp_tokens WHERE account_id = ? AND case_user_id = ?").bind(accountId, key),
    env.DB.prepare("DELETE FROM budgets WHERE scope = ?").bind(`user:${key}`),
    env.DB.prepare("DELETE FROM onboarding_progress WHERE account_id = ? AND person_id = ?").bind(accountId, personId),
    env.DB.prepare("DELETE FROM connection_event_receipts WHERE account_id = ?").bind(key),
  ];
}

/** Fixed schema allowlist; all values, including emails read by subqueries, stay inside D1. */
export function personalDataStatements(env: Env, id: string, now: number, otherPeople: string[] = []) {
  const q = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values);
  const statements = [
    q("INSERT OR IGNORE INTO account_deletions (account_id, deleted_at) VALUES (?, ?)", id, now),
    // Keep the used email as the one-time grant's anti-reuse key, even after its identity is erased.
    q(`UPDATE email_whitelist SET used_at = COALESCE(used_at, ?), used_by_account = COALESCE(used_by_account, ?),
       note = '' WHERE used_by_account = ? OR email IN (SELECT email FROM email_identities WHERE user_id = ?)`,
    now, id, id, id),
    ...auditScrubStatements(env, id),
    // Re-read addresses in the final transaction, including claims made during external cleanup.
    q(`INSERT OR IGNORE INTO inbound_retired (local_part, account_id, retired_at)
       SELECT local_part, account_id, ? FROM inbound_addresses WHERE account_id = ?`, now, id),
    q(`INSERT OR IGNORE INTO inbound_retired (local_part, account_id, retired_at)
       SELECT local_part, claimed_by, ? FROM inbound_pool WHERE claimed_by = ?`, now, id),
    q("DELETE FROM inbound_pool WHERE claimed_by = ?", id),
    ...["promo_codes", "email_whitelist"].map(table => q(
      `UPDATE ${table} SET created_by = ?, note = '' WHERE created_by = ?
       OR created_by IN (SELECT email FROM email_identities WHERE user_id = ?)`, id, id, id)),
    q(`DELETE FROM email_login_challenges WHERE attach_user_id = ?
       OR email IN (SELECT email FROM email_identities WHERE user_id = ?)`, id, id),
    q("DELETE FROM ledger WHERE user_id = ? OR chain_id = ?", id, id),
    q("DELETE FROM budgets WHERE scope = ?", `user:${id}`),
    q("DELETE FROM mcp_tokens WHERE account_id = ? OR case_user_id = ?", id, id),
    q("DELETE FROM household_members WHERE holder_id = ?", id),
    q("DELETE FROM case_archives WHERE account_id = ?", id),
    q("UPDATE runs SET user_id = NULL, person_id = NULL WHERE user_id = ?", id),
    q("DELETE FROM account_discounts WHERE account_id = ? AND applied_purchase_id IS NULL", id),
    q("UPDATE account_discounts SET account_id = 'deleted' WHERE account_id = ?", id),
    ...[
      "onboarding_progress", "connection_accounts", "connection_intents", "connection_event_receipts",
      "connection_usage", "connection_retirements", "watch_accounts", "watch_messages",
      "inbound_addresses", "letter_read_receipts", "assistant_progress",
    ].map(table => q(`DELETE FROM ${table} WHERE account_id = ?`, id)),
    ...["webauthn_credentials", "tasks", "asr_jobs", "referral_codes", "email_identities"]
      .map(table => q(`DELETE FROM ${table} WHERE user_id = ?`, id)),
    ...otherPeople.flatMap(personId => scopedCaseRows(env, id, personId)),
    q("DELETE FROM people WHERE user_id = ?", id),
    q("DELETE FROM users WHERE id = ?", id),
    // Deterministic audit id makes retries produce one erasure event, with no email or name.
    q(`INSERT OR IGNORE INTO audit_log (id, at, actor, action, subject, detail)
       VALUES (?, ?, ?, 'account.deleted', ?, '')`, `account.deleted:${id}`, now, id, id),
  ];
  return statements;
}
