-- Prompt 27 (Part A.8): a damage or rust note on one ship photo. A vision model may write a
-- draft, but only the text a member confirms is stored here, with who confirmed it and when.
CREATE TABLE IF NOT EXISTS ship_photo_notes (
  photo_id TEXT PRIMARY KEY REFERENCES ship_photos(id) ON DELETE CASCADE,
  ship_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('damage', 'rust', 'damage_and_rust', 'none')),
  note TEXT NOT NULL,
  drafted_by_model TEXT,
  confirmed_by TEXT NOT NULL,
  confirmed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ship_photo_notes_ship ON ship_photo_notes (ship_id);
