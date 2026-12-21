-- Prompt 27 (Part B.5 / 24.7): a company's public, verified fleet showcase.
-- Off until an admin turns it on. ship_fields lists the ship fields the company made public
-- (JSON array); only values whose field source is "official" are ever shown.
CREATE TABLE IF NOT EXISTS company_public_pages (
  company_id TEXT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 0,
  ship_fields TEXT NOT NULL DEFAULT '[]',
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
