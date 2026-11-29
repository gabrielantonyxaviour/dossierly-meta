-- Count a completed read and its retry receipt in the same transaction.
-- Existing users keep their historical letters_used balance.
CREATE TABLE letter_read_receipts (
  account_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  read_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, fingerprint)
);

CREATE TRIGGER count_letter_read AFTER INSERT ON letter_read_receipts BEGIN
  UPDATE users SET letters_used = letters_used + 1 WHERE id = NEW.account_id;
END;
