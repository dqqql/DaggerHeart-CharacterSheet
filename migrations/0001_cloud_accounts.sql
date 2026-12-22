PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS cloud_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cloud_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES cloud_users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cloud_session_expiry ON cloud_sessions(expires_at);
CREATE TABLE IF NOT EXISTS cloud_heads (
  user_id TEXT PRIMARY KEY REFERENCES cloud_users(id) ON DELETE CASCADE,
  revision TEXT NOT NULL DEFAULT '0'
);
-- Chunk the JSON so image-bearing collections do not exceed D1's row limit.
CREATE TABLE IF NOT EXISTS cloud_chunks (
  user_id TEXT NOT NULL REFERENCES cloud_users(id) ON DELETE CASCADE,
  revision TEXT NOT NULL,
  position INTEGER NOT NULL,
  content TEXT NOT NULL,
  PRIMARY KEY(user_id, revision, position)
);
CREATE TABLE IF NOT EXISTS cloud_rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cloud_rate_expiry ON cloud_rate_limits(expires_at);
