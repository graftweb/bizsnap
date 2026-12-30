-- What other apps of the tenant may read (rootstock.json: DB "exports"): company-wide totals of the deals by
-- stage and month, no customer or owner. A view keeps its columns when the tables behind it change.
CREATE VIEW api_deal_stats AS
SELECT stage, substr(updated_at, 1, 7) AS month, COUNT(*) AS deals, SUM(amount) AS amount
FROM deals
GROUP BY stage, month;
