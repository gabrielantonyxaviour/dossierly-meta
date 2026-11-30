export const Q = {
  threads: `CREATE TABLE IF NOT EXISTS chat_threads (
    id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', pinned INTEGER NOT NULL DEFAULT 0,
    origin TEXT NOT NULL CHECK (origin IN ('page','sheet','call')), origin_page TEXT,
    version INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, archived_at INTEGER)`,
  threadsIdx:
    "CREATE INDEX IF NOT EXISTS chat_threads_recent ON chat_threads (archived_at, pinned DESC, updated_at DESC)",
  messages: `CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content TEXT NOT NULL, page TEXT, created_at INTEGER NOT NULL)`,
  messagesIdx: "CREATE INDEX IF NOT EXISTS chat_messages_thread ON chat_messages (thread_id, created_at, id)",
  drafts: `CREATE TABLE IF NOT EXISTS chat_drafts (
    id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, kind TEXT NOT NULL, fields TEXT NOT NULL, saved_ref TEXT,
    status TEXT NOT NULL CHECK (status IN ('collecting','ready','saved','discarded')),
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, CHECK ((status = 'saved') = (saved_ref IS NOT NULL)))`,
  countThreads: "SELECT COUNT(*) AS n FROM chat_threads",
  countMessages: "SELECT COUNT(*) AS n FROM chat_messages WHERE thread_id = ?",
  getThread: "SELECT * FROM chat_threads WHERE id = ?",
  insertThread: `INSERT INTO chat_threads
    (id, title, pinned, origin, origin_page, version, created_at, updated_at, archived_at)
    VALUES (?, ?, 0, ?, ?, 0, ?, ?, NULL)`,
  updateThread: "UPDATE chat_threads SET title = ?, pinned = ?, archived_at = ?, updated_at = ? WHERE id = ?",
  bumpThread: "UPDATE chat_threads SET title = ?, version = version + 1, updated_at = ? WHERE id = ?",
  insertNote: `INSERT OR IGNORE INTO chat_messages (id, thread_id, role, content, page, created_at)
    VALUES (?, ?, 'assistant', ?, NULL, ?)`,
  insertMessage:
    "INSERT INTO chat_messages (id, thread_id, role, content, page, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  deleteMessages: "DELETE FROM chat_messages WHERE thread_id = ?",
  deleteDrafts: "DELETE FROM chat_drafts WHERE thread_id = ?",
  deleteThread: "DELETE FROM chat_threads WHERE id = ?",
  pageMessages: `SELECT rowid AS seq, id, role, content, page, created_at FROM chat_messages
    WHERE thread_id = ? AND rowid < ? ORDER BY rowid DESC LIMIT ?`,
} as const;
