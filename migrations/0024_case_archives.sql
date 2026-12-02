-- Deleted cases (Gabriel, 2 Dec 2026): a deleted case is kept 30 days so it can be restored, then erased.
-- The case itself (every case row, Mila's chats, setup progress and files) lives in R2 under archives/<account>/<id>/;
-- this row is the index the app lists and the nightly job erases from.
CREATE TABLE case_archives (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  name TEXT,
  relation TEXT NOT NULL,
  permit_type TEXT,
  state TEXT NOT NULL CHECK (state IN ('archiving','archived','restoring')),
  archived_at INTEGER NOT NULL,
  purge_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX case_archives_account ON case_archives (account_id, archived_at);
CREATE INDEX case_archives_purge ON case_archives (state, purge_at);
-- One deletion at a time per person: a second tap or tab gets a clear conflict instead of a half-copied case.
CREATE UNIQUE INDEX case_archives_one_busy ON case_archives (account_id, person_id) WHERE state = 'archiving';
