PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS maritime_agencies (
    agency_id               TEXT PRIMARY KEY,
    legal_name              TEXT NOT NULL CHECK (length(trim(legal_name)) > 0),
    iso_country_code        TEXT NOT NULL CHECK (length(iso_country_code) = 2),
    headquarters_unlocode   TEXT CHECK (headquarters_unlocode IS NULL OR length(headquarters_unlocode) = 5),
    imo_company_number      TEXT CHECK (imo_company_number IS NULL OR length(imo_company_number) = 7),
    website_url             TEXT,
    ops_email               TEXT,
    ops_phone_24_7          TEXT,
    accreditations_json     TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(accreditations_json)),
    source_url              TEXT NOT NULL CHECK (length(trim(source_url)) > 0),
    verified_at_utc         TEXT NOT NULL CHECK (length(verified_at_utc) >= 20),
    sha256_provenance       TEXT NOT NULL CHECK (length(sha256_provenance) = 64)
) STRICT;

CREATE TABLE IF NOT EXISTS agency_port_coverage (
    agency_id               TEXT NOT NULL REFERENCES maritime_agencies(agency_id) ON DELETE CASCADE,
    unlocode                TEXT NOT NULL CHECK (length(unlocode) = 5),
    services_json           TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(services_json)),
    is_branch_office        INTEGER NOT NULL DEFAULT 0 CHECK (is_branch_office IN (0, 1)),
    local_ops_email         TEXT,
    local_ops_phone_24_7    TEXT,
    PRIMARY KEY (agency_id, unlocode)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS agency_scorecards (
    scorecard_id                    TEXT PRIMARY KEY,
    agency_id                       TEXT NOT NULL REFERENCES maritime_agencies(agency_id) ON DELETE CASCADE,
    unlocode                        TEXT CHECK (unlocode IS NULL OR length(unlocode) = 5),
    accreditation_score             REAL CHECK (accreditation_score IS NULL OR (accreditation_score >= 0.0 AND accreditation_score <= 100.0)),
    service_breadth_score           REAL CHECK (service_breadth_score IS NULL OR (service_breadth_score >= 0.0 AND service_breadth_score <= 100.0)),
    port_network_score              REAL CHECK (port_network_score IS NULL OR (port_network_score >= 0.0 AND port_network_score <= 100.0)),
    operational_reliability_score   REAL CHECK (operational_reliability_score IS NULL OR (operational_reliability_score >= 0.0 AND operational_reliability_score <= 100.0)),
    composite_score                 REAL CHECK (composite_score IS NULL OR (composite_score >= 0.0 AND composite_score <= 100.0)),
    methodology_version             TEXT NOT NULL,
    calculated_at_utc               TEXT NOT NULL,
    source_provenance_json          TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(source_provenance_json))
) STRICT;

CREATE TABLE IF NOT EXISTS port_call_sof (
    sof_id                      TEXT PRIMARY KEY,
    vessel_imo                  TEXT NOT NULL CHECK (length(vessel_imo) = 7),
    unlocode                    TEXT NOT NULL CHECK (length(unlocode) = 5),
    agency_id                   TEXT REFERENCES maritime_agencies(agency_id) ON DELETE SET NULL,
    voyage_number               TEXT,
    berth_or_terminal           TEXT,
    nor_tendered_utc            TEXT,
    all_fast_utc                TEXT,
    atd_utc                     TEXT,
    total_turnaround_minutes    INTEGER CHECK (total_turnaround_minutes IS NULL OR total_turnaround_minutes >= 0),
    deductible_delay_minutes    INTEGER NOT NULL DEFAULT 0 CHECK (deductible_delay_minutes >= 0),
    net_laytime_minutes         INTEGER CHECK (net_laytime_minutes IS NULL OR net_laytime_minutes >= 0),
    created_at_utc              TEXT NOT NULL,
    sha256_seal                 TEXT NOT NULL CHECK (length(sha256_seal) = 64)
) STRICT;

CREATE TABLE IF NOT EXISTS port_call_sof_events (
    event_id            TEXT PRIMARY KEY,
    sof_id              TEXT NOT NULL REFERENCES port_call_sof(sof_id) ON DELETE CASCADE,
    event_code          TEXT NOT NULL,
    timestamp_utc       TEXT NOT NULL,
    duration_minutes    INTEGER CHECK (duration_minutes IS NULL OR duration_minutes >= 0),
    is_deductible       INTEGER NOT NULL DEFAULT 0 CHECK (is_deductible IN (0, 1)),
    remarks_i18n_key    TEXT,
    recorded_by         TEXT
) STRICT;

CREATE INDEX IF NOT EXISTS idx_coverage_unlocode ON agency_port_coverage(unlocode);
CREATE INDEX IF NOT EXISTS idx_scorecard_agency_port ON agency_scorecards(agency_id, unlocode);
CREATE INDEX IF NOT EXISTS idx_sof_vessel_port ON port_call_sof(vessel_imo, unlocode);
CREATE INDEX IF NOT EXISTS idx_sof_events_sof ON port_call_sof_events(sof_id, timestamp_utc);

CREATE VIRTUAL TABLE IF NOT EXISTS maritime_agencies_fts USING fts5(
    agency_id UNINDEXED,
    legal_name,
    iso_country_code,
    headquarters_unlocode,
    content='maritime_agencies',
    content_rowid='rowid',
    tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS trg_agencies_ai AFTER INSERT ON maritime_agencies BEGIN
    INSERT INTO maritime_agencies_fts(rowid, agency_id, legal_name, iso_country_code, headquarters_unlocode)
    VALUES (new.rowid, new.agency_id, new.legal_name, new.iso_country_code, new.headquarters_unlocode);
END;

CREATE TRIGGER IF NOT EXISTS trg_agencies_ad AFTER DELETE ON maritime_agencies BEGIN
    INSERT INTO maritime_agencies_fts(maritime_agencies_fts, rowid, agency_id, legal_name, iso_country_code, headquarters_unlocode)
    VALUES ('delete', old.rowid, old.agency_id, old.legal_name, old.iso_country_code, old.headquarters_unlocode);
END;

CREATE TRIGGER IF NOT EXISTS trg_agencies_au AFTER UPDATE ON maritime_agencies BEGIN
    INSERT INTO maritime_agencies_fts(maritime_agencies_fts, rowid, agency_id, legal_name, iso_country_code, headquarters_unlocode)
    VALUES ('delete', old.rowid, old.agency_id, old.legal_name, old.iso_country_code, old.headquarters_unlocode);
    INSERT INTO maritime_agencies_fts(rowid, agency_id, legal_name, iso_country_code, headquarters_unlocode)
    VALUES (new.rowid, new.agency_id, new.legal_name, new.iso_country_code, new.headquarters_unlocode);
END;
