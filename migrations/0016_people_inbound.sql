-- Existing addresses, forwarding confirmations, pool claims and watcher receipts belong to the holder.
ALTER TABLE inbound_addresses RENAME TO inbound_addresses_v1;
CREATE TABLE inbound_addresses (
  account_id TEXT NOT NULL,
  person_id TEXT NOT NULL DEFAULT 'me',
  local_part TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  rotated_at INTEGER,
  confirm_code TEXT,
  confirm_link TEXT,
  confirm_at INTEGER,
  PRIMARY KEY(account_id, person_id)
);
INSERT INTO inbound_addresses (account_id, local_part, created_at, rotated_at, confirm_code, confirm_link, confirm_at)
  SELECT account_id, local_part, created_at, rotated_at, confirm_code, confirm_link, confirm_at
  FROM inbound_addresses_v1;
DROP TABLE inbound_addresses_v1;

ALTER TABLE inbound_pool ADD COLUMN person_id TEXT NOT NULL DEFAULT 'me';

-- A message forwarded to two people's addresses is processed once in each case.
ALTER TABLE watch_messages RENAME TO watch_messages_v1;
CREATE TABLE watch_messages (
  account_id TEXT NOT NULL,
  person_id TEXT NOT NULL DEFAULT 'me',
  message_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('processing','done','skipped','failed')),
  attempts INTEGER NOT NULL DEFAULT 1,
  received_at INTEGER,
  claimed_at INTEGER NOT NULL,
  done_at INTEGER,
  called_at INTEGER,
  call_sid TEXT,
  letter_doc_id TEXT,
  error TEXT,
  PRIMARY KEY(account_id, person_id, message_id)
);
INSERT INTO watch_messages (account_id, message_id, status, attempts, received_at, claimed_at,
                            done_at, called_at, call_sid, letter_doc_id, error)
  SELECT account_id, message_id, status, attempts, received_at, claimed_at,
         done_at, called_at, call_sid, letter_doc_id, error FROM watch_messages_v1;
DROP TABLE watch_messages_v1;
CREATE INDEX watch_messages_recent ON watch_messages(account_id, person_id, claimed_at);
