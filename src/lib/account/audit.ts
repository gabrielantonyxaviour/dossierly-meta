import type { Env } from "../server/env";

// RFC email atom characters, dots and @ stay in a token; surrounding prose is preserved verbatim.
const EMAIL_CHARACTER = "[A-Za-z0-9.!#$%&'*+/=?^_`{|}~@-]";

/** Tokenize inside D1 so identities are scrubbed in the same transaction that deletes them. */
export function auditScrubStatements(env: Env, accountId: string) {
  return (["actor", "subject", "detail"] as const).map(column => env.DB.prepare(`
    WITH RECURSIVE scrub(id, remaining, token, output) AS (
      SELECT id, ${column} || char(10), '', '' FROM audit_log
      WHERE EXISTS (SELECT 1 FROM email_identities WHERE user_id = ? AND instr(${column}, email) > 0)
      UNION ALL
      SELECT id, substr(remaining, 2),
        CASE WHEN substr(remaining, 1, 1) GLOB ? THEN token || substr(remaining, 1, 1) ELSE '' END,
        CASE WHEN substr(remaining, 1, 1) GLOB ? THEN output ELSE output ||
          CASE WHEN token IN (SELECT email FROM email_identities WHERE user_id = ?) THEN 'deleted'
            ELSE token END || substr(remaining, 1, 1) END
      FROM scrub WHERE length(remaining) > 0
    )
    UPDATE audit_log SET ${column} = (
      SELECT substr(output, 1, length(output) - 1) FROM scrub
      WHERE scrub.id = audit_log.id AND remaining = ''
    ) WHERE id IN (SELECT id FROM scrub WHERE remaining = '')
  `).bind(accountId, EMAIL_CHARACTER, EMAIL_CHARACTER, accountId));
}
