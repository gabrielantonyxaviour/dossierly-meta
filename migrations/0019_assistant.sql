-- Mila, the in-app assistant. Chats live in each person's Durable Object, never here.
-- This table is content-free: which guided walkthroughs an account has finished, and when.
CREATE TABLE assistant_progress (
  account_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  walkthrough_id TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, walkthrough_id)
);
