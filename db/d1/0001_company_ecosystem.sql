-- CAELUS company ecosystem (Cloudflare D1: database "caelus-db", binding DB).
-- Companies, user accounts, roles inside a company, invites, and manually entered ships + photos.
-- The worker also runs these statements on first use (functions/api/v1/company/_schema.ts),
-- so this file is the reference copy for `wrangler d1 execute caelus-db --remote --file`.
-- Later migrations (e.g. ship certificates) go in 0002_*.sql and reference ships(id).

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  pw_hash TEXT NOT NULL,
  pw_salt TEXT NOT NULL,
  pw_iter INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  legal_name TEXT NOT NULL,
  short_code TEXT,
  country_iso2 TEXT,
  city TEXT,
  address TEXT,
  home_port_unlocode TEXT,
  imo_company_number TEXT,
  tax_number TEXT,
  website TEXT,
  email TEXT,
  phone TEXT,
  brand_color TEXT,
  accent_color TEXT,
  logo_key TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'fleet_manager', 'viewer')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (company_id, user_id)
);
CREATE INDEX IF NOT EXISTS memberships_user ON memberships(user_id);

CREATE TABLE IF NOT EXISTS invites (
  code_hash TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'fleet_manager', 'viewer')),
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_by TEXT,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS invites_company ON invites(company_id);

CREATE TABLE IF NOT EXISTS ships (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  imo TEXT NOT NULL,
  name TEXT NOT NULL,
  mmsi TEXT,
  call_sign TEXT,
  flag_iso2 TEXT,
  port_of_registry TEXT,
  ship_type TEXT,
  class_society TEXT,
  status TEXT,
  builder TEXT,
  yard_number TEXT,
  build_year INTEGER,
  loa_m REAL,
  lbp_m REAL,
  beam_m REAL,
  depth_m REAL,
  draft_m REAL,
  air_draft_m REAL,
  gross_tonnage INTEGER,
  net_tonnage INTEGER,
  deadweight_t INTEGER,
  teu INTEGER,
  passengers INTEGER,
  crew INTEGER,
  cars INTEGER,
  lane_meters INTEGER,
  main_engine TEXT,
  engine_power_kw INTEGER,
  service_speed_kn REAL,
  max_speed_kn REAL,
  hull_material TEXT,
  ice_class TEXT,
  registered_owner TEXT,
  ship_manager TEXT,
  pi_club TEXT,
  notes TEXT,
  field_sources TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (company_id, imo)
);
CREATE INDEX IF NOT EXISTS ships_company ON ships(company_id);

CREATE TABLE IF NOT EXISTS ship_photos (
  id TEXT PRIMARY KEY,
  ship_id TEXT NOT NULL REFERENCES ships(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  view TEXT NOT NULL CHECK (view IN ('starboard', 'port', 'bow', 'stern', 'aerial', 'bridge', 'other')),
  caption TEXT,
  content_type TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ship_photos_ship ON ship_photos(ship_id);

CREATE TABLE IF NOT EXISTS company_audit (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS company_audit_company ON company_audit(company_id, at);
