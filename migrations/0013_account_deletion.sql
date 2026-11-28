-- Opaque erasure marker: permits personal ledger erasure and permanently invalidates old sessions.
CREATE TABLE account_deletions (
  account_id TEXT PRIMARY KEY,
  deleted_at INTEGER NOT NULL
);

DROP TRIGGER IF EXISTS ledger_no_delete;
CREATE TRIGGER ledger_no_delete BEFORE DELETE ON ledger
WHEN NOT EXISTS (
  SELECT 1 FROM account_deletions
  WHERE account_id = OLD.user_id OR account_id = OLD.chain_id
)
BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
