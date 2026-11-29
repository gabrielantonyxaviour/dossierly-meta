-- The holder's object stays at the original users.id. Other objects use user_id || '~' || id.
CREATE TABLE people (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT,
  relation TEXT NOT NULL CHECK (relation IN ('self','spouse','child','parent','friend','client')),
  permit_type TEXT,
  legacy_profile_id TEXT,
  created_at INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active','deleting')),
  seeded INTEGER NOT NULL DEFAULT 0,
  imported INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, id),
  UNIQUE (user_id, legacy_profile_id)
);

INSERT INTO people (user_id,id,relation,seeded,created_at)
SELECT id,'me','self',1,created_at FROM users
WHERE NOT EXISTS (SELECT 1 FROM account_deletions WHERE account_id=users.id);

CREATE TRIGGER people_holder AFTER INSERT ON users
WHEN NOT EXISTS (SELECT 1 FROM account_deletions WHERE account_id=NEW.id) BEGIN
  INSERT INTO people (user_id,id,relation,seeded,created_at) VALUES (NEW.id,'me','self',1,NEW.created_at);
END;
