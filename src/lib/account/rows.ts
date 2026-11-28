import type { Env } from "../server/env";

/** Fixed schema allowlist; all values, including emails read by subqueries, stay inside D1. */
export function personalDataStatements(env: Env, id: string, now: number) {
  const q = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values);
  const statements = [
    q("INSERT OR IGNORE INTO account_deletions (account_id, deleted_at) VALUES (?, ?)", id, now),
    // Keep the used email as the one-time grant's anti-reuse key, even after its identity is erased.
    q(`UPDATE email_whitelist SET used_at = COALESCE(used_at, ?), used_by_account = COALESCE(used_by_account, ?),
       note = '' WHERE used_by_account = ? OR email IN (SELECT email FROM email_identities WHERE user_id = ?)`,
    now, id, id, id),
    // Accounting rows have no email/name columns. Their free-text audit fields can contain either.
    q(`UPDATE audit_log SET
       actor = CASE WHEN EXISTS (SELECT 1 FROM email_identities WHERE user_id = ?
         AND instr(audit_log.actor, email) > 0) THEN ? ELSE actor END,
       subject = ?, detail = ''
       WHERE actor = ? OR subject = ? OR instr(detail, ?) > 0
       OR EXISTS (SELECT 1 FROM email_identities WHERE user_id = ?
         AND (instr(audit_log.actor, email) > 0 OR instr(audit_log.subject, email) > 0
           OR instr(audit_log.detail, email) > 0))`, id, id, id, id, id, id, id),
    ...["promo_codes", "email_whitelist"].map(table => q(
      `UPDATE ${table} SET created_by = ?, note = '' WHERE created_by = ?
       OR created_by IN (SELECT email FROM email_identities WHERE user_id = ?)`, id, id, id)),
    q(`DELETE FROM email_login_challenges WHERE attach_user_id = ?
       OR email IN (SELECT email FROM email_identities WHERE user_id = ?)`, id, id),
    q("DELETE FROM ledger WHERE user_id = ? OR chain_id = ?", id, id),
    q("DELETE FROM budgets WHERE scope = ?", `user:${id}`),
    q("DELETE FROM mcp_tokens WHERE account_id = ? OR case_user_id = ?", id, id),
    q("DELETE FROM household_members WHERE holder_id = ?", id),
    ...[
      "onboarding_progress", "connection_accounts", "connection_intents", "connection_event_receipts",
      "connection_usage", "connection_retirements", "watch_accounts", "watch_messages", "account_discounts",
      "inbound_addresses",
    ].map(table => q(`DELETE FROM ${table} WHERE account_id = ?`, id)),
    ...["webauthn_credentials", "tasks", "runs", "asr_jobs", "referral_codes", "email_identities"]
      .map(table => q(`DELETE FROM ${table} WHERE user_id = ?`, id)),
    q("DELETE FROM users WHERE id = ?", id),
    // Deterministic audit id makes retries produce one erasure event, with no email or name.
    q(`INSERT OR IGNORE INTO audit_log (id, at, actor, action, subject, detail)
       VALUES (?, ?, ?, 'account.deleted', ?, '')`, `account.deleted:${id}`, now, id, id),
  ];
  return statements;
}
