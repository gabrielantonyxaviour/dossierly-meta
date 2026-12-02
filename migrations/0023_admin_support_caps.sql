CREATE TABLE support_threads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('open', 'answered', 'closed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_user_at INTEGER,
  last_admin_at INTEGER,
  admin_unread INTEGER NOT NULL DEFAULT 0,
  user_unread INTEGER NOT NULL DEFAULT 0,
  lang TEXT
);
CREATE INDEX support_status_updated ON support_threads(status, updated_at DESC);
CREATE INDEX support_user ON support_threads(user_id);
CREATE UNIQUE INDEX support_one_active ON support_threads(user_id) WHERE status <> 'closed';

CREATE TABLE support_messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES support_threads(id) ON DELETE CASCADE,
  author TEXT NOT NULL CHECK (author IN ('user', 'admin')),
  admin_email TEXT,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX support_chronology ON support_messages(thread_id, created_at);

CREATE TRIGGER support_message_received AFTER INSERT ON support_messages
BEGIN
  UPDATE support_threads SET
    status = CASE NEW.author WHEN 'user' THEN 'open' ELSE 'answered' END,
    updated_at = MAX(updated_at, NEW.created_at),
    last_user_at = CASE NEW.author WHEN 'user' THEN NEW.created_at ELSE last_user_at END,
    last_admin_at = CASE NEW.author WHEN 'admin' THEN NEW.created_at ELSE last_admin_at END,
    admin_unread = admin_unread + (NEW.author = 'user'),
    user_unread = user_unread + (NEW.author = 'admin')
  WHERE id = NEW.thread_id;
END;

CREATE TABLE admin_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL CHECK (json_valid(value)),
  updated_at INTEGER NOT NULL,
  updated_by TEXT
);

-- Concurrent assistant turns share outstanding reservations until their receipts enter runs.
CREATE TABLE assistant_spend_holds (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month_start INTEGER NOT NULL,
  amount_micro INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX assistant_holds_account ON assistant_spend_holds(account_id, month_start);
CREATE INDEX assistant_holds_expiry ON assistant_spend_holds(expires_at);
CREATE INDEX runs_time ON runs(ts);
