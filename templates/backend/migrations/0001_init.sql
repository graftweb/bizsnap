-- on_hand can never go below zero: an update that would breaks the CHECK, which fails its whole batch.
CREATE TABLE items (
  sku TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  on_hand INTEGER NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  min_level INTEGER NOT NULL DEFAULT 0,
  -- The organization unit that keeps the item (the Host's claims.orgUnits); NULL: every unit sees it.
  org_unit TEXT,
  -- Who is told when the stock falls below min_level.
  owner_id TEXT
);

CREATE TABLE movements (
  id INTEGER PRIMARY KEY,
  sku TEXT NOT NULL REFERENCES items (sku),
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref TEXT,
  user_id TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX movements_sku ON movements (sku, id);

-- One reservation per caller reference (an order number): reserving again with the same ref is a no-op.
CREATE TABLE reservations (
  ref TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  app_id TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
