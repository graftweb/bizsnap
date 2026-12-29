-- Notifications: one row per recipient.
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  app_id TEXT,
  sender_user_id TEXT,
  title TEXT NOT NULL,
  body TEXT,
  path TEXT,
  level TEXT NOT NULL DEFAULT 'info',
  dedup_key TEXT,
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
CREATE INDEX notifications_by_user ON notifications (user_id, created_at);
CREATE UNIQUE INDEX notifications_dedup ON notifications (user_id, app_id, dedup_key) WHERE dedup_key IS NOT NULL;

-- Business audit: append only. Who and through which apps comes from the gateway's principal.
CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  action TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  user_id TEXT,
  user_name TEXT,
  app_id TEXT,
  chain TEXT,
  target_type TEXT,
  target_id TEXT,
  target_label TEXT,
  data TEXT,
  request_id TEXT
);
CREATE INDEX audit_by_action ON audit (action, id);
CREATE INDEX audit_by_app ON audit (app_id, id);
CREATE INDEX audit_by_user ON audit (user_id, id);
CREATE TRIGGER audit_append_only_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'the audit log is append only'); END;
CREATE TRIGGER audit_append_only_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'the audit log is append only'); END;

-- A user's preferences (sidebar, dashboard, theme, locale), by key.
CREATE TABLE prefs (
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  revision INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
);

-- Defaults an administrator publishes: for a role, or for everyone (role '').
CREATE TABLE defaults (
  key TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (key, role)
);
