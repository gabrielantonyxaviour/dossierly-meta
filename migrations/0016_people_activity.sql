-- Existing account rows and their ledger hashes belong to the holder.
ALTER TABLE runs ADD COLUMN person_id TEXT DEFAULT 'me';
ALTER TABLE ledger ADD COLUMN person_id TEXT DEFAULT 'me';
CREATE INDEX runs_person ON runs(user_id, person_id, ts DESC);

DROP TRIGGER ledger_no_delete;
CREATE TRIGGER ledger_no_delete BEFORE DELETE ON ledger
WHEN NOT EXISTS (
  SELECT 1 FROM account_deletions WHERE account_id = OLD.user_id OR account_id = OLD.chain_id
) AND NOT EXISTS (
  SELECT 1 FROM people WHERE user_id = OLD.user_id AND id = OLD.person_id AND state = 'deleting' AND id <> 'me'
)
BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;

ALTER TABLE onboarding_progress RENAME TO onboarding_progress_legacy;
CREATE TABLE onboarding_progress (
  account_id TEXT NOT NULL REFERENCES users(id),
  person_id TEXT NOT NULL DEFAULT 'me',
  step INTEGER NOT NULL DEFAULT 1 CHECK (step BETWEEN 1 AND 6),
  language TEXT NOT NULL DEFAULT 'en',
  needs TEXT NOT NULL DEFAULT '[]',
  reviewed_needs TEXT NOT NULL DEFAULT '[]',
  revision INTEGER NOT NULL DEFAULT 0,
  case_id TEXT,
  completed_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(account_id, person_id)
);
INSERT INTO onboarding_progress(account_id,step,language,needs,reviewed_needs,revision,case_id,completed_at,updated_at)
SELECT account_id,step,language,needs,reviewed_needs,revision,case_id,completed_at,updated_at FROM onboarding_progress_legacy;
DROP TABLE onboarding_progress_legacy;
