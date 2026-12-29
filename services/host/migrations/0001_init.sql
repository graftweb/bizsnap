-- Tenants (companies). Each is one Rootstock tenant; its signing key is sealed with KEY_ENCRYPTION_KEY.
CREATE TABLE tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  logo_url TEXT,
  brand_color TEXT,
  settings TEXT NOT NULL DEFAULT '{}',
  signing_key TEXT NOT NULL,
  catalog_revision INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE users (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  login TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT,
  avatar_url TEXT,
  locale TEXT,
  time_zone TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  must_change_password INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER,
  revision INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, login)
);

CREATE TABLE roles (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  permissions TEXT NOT NULL DEFAULT '[]',
  builtin INTEGER NOT NULL DEFAULT 0,
  source TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE user_roles (
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id, user_id, role_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, role_id) REFERENCES roles(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX user_roles_by_role ON user_roles (tenant_id, role_id);

-- Sessions: the cookie holds a random token, the table its SHA-256.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX sessions_by_user ON sessions (tenant_id, user_id);

CREATE TABLE login_failures (
  tenant_id TEXT NOT NULL,
  login TEXT NOT NULL,
  failures INTEGER NOT NULL,
  locked_until INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, login)
);

-- Installed apps: what their backends declare and ask for, written by the installer.
CREATE TABLE apps (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  app_id TEXT NOT NULL,
  package_id TEXT NOT NULL,
  name TEXT,
  scopes TEXT NOT NULL DEFAULT '{}',
  delegate TEXT NOT NULL DEFAULT '[]',
  -- Reasons of delegated permissions, from the package's bizsnap.json.
  reasons TEXT NOT NULL DEFAULT '{}',
  offline INTEGER NOT NULL DEFAULT 0,
  has_front_end INTEGER NOT NULL DEFAULT 0,
  has_back_end INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, app_id)
);

-- Delegated permissions an administrator allowed for every user of an app.
CREATE TABLE pretrusted (
  tenant_id TEXT NOT NULL,
  app_id TEXT NOT NULL,
  permission TEXT NOT NULL,
  PRIMARY KEY (tenant_id, app_id, permission)
);

-- A user's answers to permission requests: allow, or deny (remember: do not ask again).
CREATE TABLE consents (
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  app_id TEXT NOT NULL,
  permission TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('allow', 'deny')),
  remember INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, user_id, app_id, permission),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  action TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  actor_id TEXT,
  actor_name TEXT,
  app_id TEXT,
  target TEXT,
  data TEXT,
  ip TEXT
);
CREATE INDEX audit_by_tenant ON audit (tenant_id, id);
