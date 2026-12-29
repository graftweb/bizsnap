-- Sample rows, so that a fresh install has something to show.
INSERT INTO customers (id, name, city, created_by) VALUES
  (1, 'Acme', 'Shanghai', 'system'),
  (2, 'Bolt Logistics', 'Shenzhen', 'system'),
  (3, 'Cobalt Foods', 'Hangzhou', 'system');
INSERT INTO deals (customer_id, title, amount, stage, owner_id, owner_name) VALUES
  (1, 'ERP rollout', 120000, 'proposal', 'dev-user', 'Dev User'),
  (1, 'Support renewal', 18000, 'won', 'dev-user', 'Dev User'),
  (2, 'Fleet tracking', 64000, 'qualified', 'dev-user', 'Dev User'),
  (3, 'Cold chain sensors', 9000, 'lead', 'dev-user', 'Dev User');
