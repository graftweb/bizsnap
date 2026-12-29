-- Sample items, so that rootstock dev has something to show. Remove this migration in a real app.
INSERT INTO items (sku, name, on_hand, min_level) VALUES
  ('BOLT-M8', 'Bolt M8', 1200, 200),
  ('NUT-M8', 'Nut M8', 900, 200),
  ('BRKT-01', 'Bracket', 40, 25);
