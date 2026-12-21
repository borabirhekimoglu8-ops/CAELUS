-- Prompt 22.7: which team members look after which ship.
-- A member can look after several ships and a ship can have several responsible members.
-- Rows go away with the ship, with the user, and (in the router) when the member leaves the company.
CREATE TABLE IF NOT EXISTS ship_responsibles (
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_by TEXT NOT NULL REFERENCES users(id),
  assigned_at TEXT NOT NULL,
  PRIMARY KEY (ship_id, user_id)
);
CREATE INDEX IF NOT EXISTS ship_responsibles_member ON ship_responsibles(company_id, user_id);
