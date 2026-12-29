-- Uploaded packages and their versions. The .bizsnap files are in R2 (PACKAGES).
CREATE TABLE packages (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  icon TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE package_versions (
  tenant_id TEXT NOT NULL,
  package_id TEXT NOT NULL,
  version TEXT NOT NULL,
  manifest TEXT NOT NULL,
  -- "sha256-<hex>" of the .bizsnap.
  digest TEXT NOT NULL,
  size INTEGER NOT NULL,
  issues TEXT NOT NULL DEFAULT '[]',
  -- Per app: { graft?: { contentHash, version }, rootstock?: { digest, version } }.
  apps TEXT NOT NULL DEFAULT '{}',
  uploaded_at INTEGER NOT NULL,
  uploaded_by TEXT,
  PRIMARY KEY (tenant_id, package_id, version),
  FOREIGN KEY (tenant_id, package_id) REFERENCES packages(tenant_id, id) ON DELETE CASCADE
);

-- What is installed: one row per package.
CREATE TABLE installs (
  tenant_id TEXT NOT NULL,
  package_id TEXT NOT NULL,
  version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('installing', 'installed', 'upgrading', 'failed', 'uninstalling')),
  installed_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, package_id),
  FOREIGN KEY (tenant_id, package_id) REFERENCES packages(tenant_id, id) ON DELETE CASCADE
);

-- The front ends clients install (CatalogSync).
CREATE TABLE catalog_apps (
  tenant_id TEXT NOT NULL,
  app_id TEXT NOT NULL,
  package_id TEXT NOT NULL,
  version TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  PRIMARY KEY (tenant_id, app_id)
);

-- The Rootstock deployment of each app and package version, for rollbacks.
CREATE TABLE app_deployments (
  tenant_id TEXT NOT NULL,
  app_id TEXT NOT NULL,
  package_version TEXT NOT NULL,
  deployment_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, app_id, package_version)
);

CREATE TABLE jobs (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  package_id TEXT NOT NULL,
  version TEXT NOT NULL,
  from_version TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('install', 'upgrade', 'rollback', 'uninstall')),
  status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'compensated')),
  -- The decisions the job applies (never secrets).
  input TEXT NOT NULL DEFAULT '{}',
  steps TEXT NOT NULL DEFAULT '[]',
  started_by TEXT,
  started_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  ended_at INTEGER,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX jobs_by_package ON jobs (tenant_id, package_id, started_at);
