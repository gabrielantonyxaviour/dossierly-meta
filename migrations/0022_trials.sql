-- Free trials an admin hands out: to one email, or as a share link. Additive only.
-- A trial is a household_year entitlement with source 'trial' that ends after `hours`.
CREATE TABLE trial_offers (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('email','link')),
  email TEXT UNIQUE,
  token TEXT UNIQUE,
  hours INTEGER NOT NULL DEFAULT 72 CHECK (hours BETWEEN 1 AND 720),
  max_uses INTEGER,
  entry_expires_at INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  disabled_at INTEGER,
  CHECK ((kind = 'email' AND email IS NOT NULL AND token IS NULL) OR (kind = 'link' AND token IS NOT NULL AND email IS NULL))
);

-- One row per account that has had a trial. A link starts a trial only for an account with no row here;
-- an admin's email trial is the admin's choice and replaces the row.
CREATE TABLE trials (
  account_id TEXT PRIMARY KEY,
  offer_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL
);
CREATE INDEX trials_offer ON trials (offer_id);
