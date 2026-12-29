-- Organization units (departments, teams) and who belongs to them.
CREATE TABLE org_units (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  parent_id TEXT,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE user_org_units (
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  PRIMARY KEY (tenant_id, user_id, unit_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, unit_id) REFERENCES org_units(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX user_org_units_by_unit ON user_org_units (tenant_id, unit_id);
