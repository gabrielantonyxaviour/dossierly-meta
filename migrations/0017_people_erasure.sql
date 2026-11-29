-- Close membership before enumerating external case stores. Keep the account usable for deletion retries.
ALTER TABLE users ADD COLUMN erasing_people INTEGER NOT NULL DEFAULT 0 CHECK (erasing_people IN (0,1));
CREATE TRIGGER people_account_erasing BEFORE INSERT ON people
WHEN EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND erasing_people = 1)
  OR EXISTS (SELECT 1 FROM account_deletions WHERE account_id = NEW.user_id)
BEGIN SELECT RAISE(ABORT, 'account erasure in progress'); END;

-- Intake, agent jobs and model responses can outlive the HTTP request that authorized them.
-- Once a case is closed, its unfinished work cannot re-create personally attributable rows.
CREATE TRIGGER person_ledger_closed BEFORE INSERT ON ledger
WHEN NEW.person_id <> 'me' AND NOT EXISTS (
  SELECT 1 FROM people WHERE user_id = NEW.user_id AND id = NEW.person_id AND state = 'active'
)
BEGIN SELECT RAISE(IGNORE); END;

CREATE TRIGGER person_run_closed AFTER INSERT ON runs
WHEN NEW.person_id <> 'me' AND NOT EXISTS (
  SELECT 1 FROM people WHERE user_id = NEW.user_id AND id = NEW.person_id AND state = 'active'
)
BEGIN UPDATE runs SET user_id = NULL, person_id = NULL WHERE id = NEW.id; END;

CREATE TRIGGER person_onboarding_closed BEFORE INSERT ON onboarding_progress
WHEN NEW.person_id <> 'me' AND NOT EXISTS (
  SELECT 1 FROM people WHERE user_id = NEW.account_id AND id = NEW.person_id AND state = 'active'
)
BEGIN SELECT RAISE(ABORT, 'case removed'); END;

CREATE TRIGGER person_task_closed BEFORE INSERT ON tasks
WHEN instr(NEW.user_id, '~') > 0 AND NOT EXISTS (
  SELECT 1 FROM people WHERE user_id = substr(NEW.user_id, 1, instr(NEW.user_id, '~') - 1)
    AND id = substr(NEW.user_id, instr(NEW.user_id, '~') + 1) AND state = 'active'
)
BEGIN SELECT RAISE(ABORT, 'case removed'); END;

CREATE TRIGGER person_asr_closed BEFORE INSERT ON asr_jobs
WHEN instr(NEW.user_id, '~') > 0 AND NOT EXISTS (
  SELECT 1 FROM people WHERE user_id = substr(NEW.user_id, 1, instr(NEW.user_id, '~') - 1)
    AND id = substr(NEW.user_id, instr(NEW.user_id, '~') + 1) AND state = 'active'
)
BEGIN SELECT RAISE(ABORT, 'case removed'); END;

CREATE TRIGGER person_receipt_closed BEFORE INSERT ON connection_event_receipts
WHEN instr(NEW.account_id, '~') > 0 AND NOT EXISTS (
  SELECT 1 FROM people WHERE user_id = substr(NEW.account_id, 1, instr(NEW.account_id, '~') - 1)
    AND id = substr(NEW.account_id, instr(NEW.account_id, '~') + 1) AND state = 'active'
)
BEGIN SELECT RAISE(ABORT, 'case removed'); END;
