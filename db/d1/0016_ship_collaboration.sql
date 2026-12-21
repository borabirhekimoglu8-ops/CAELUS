-- Prompt 27 (Part A.9): per-ship chat and tasks for company members. Nothing here is sent
-- outside the app; the activity feed reads company_audit plus these rows.
CREATE TABLE IF NOT EXISTS ship_messages (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ship_messages_ship ON ship_messages (ship_id, created_at);

CREATE TABLE IF NOT EXISTS ship_tasks (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  assignee_id TEXT,
  due_date TEXT,
  status TEXT NOT NULL CHECK (status IN ('open', 'done')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  done_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ship_tasks_ship ON ship_tasks (ship_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_ship_tasks_assignee ON ship_tasks (company_id, assignee_id, status);
