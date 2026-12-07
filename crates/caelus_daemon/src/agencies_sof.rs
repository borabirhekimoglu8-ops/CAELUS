//! Global Maritime Agencies, Transparent Scorecards, BIMCO Statement of Facts (SOF),
//! and Idempotent RFC 8785 (JCS) Ingestion Engine (`schemas/openapi-v1-agencies-sof.yaml`).

use crate::db::WorldDb;
use crate::jcs::{
    canonicalize_jcs, format_rfc4180_csv, is_valid_uuid, jcs_sha256_seal, uuid_v7_deterministic,
    uuid_v7_now,
};
use chrono::{DateTime, Utc};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::Write;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::Path;
use std::time::Duration;

pub const STRICT_AGENCIES_SOF_MIGRATION: &str =
    include_str!("../../../sql/001_global_agencies_sof_strict.sql");

pub const AUX_INGESTION_META_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS ingestion_etag_cache (
    feed_url            TEXT PRIMARY KEY CHECK (length(trim(feed_url)) > 0),
    etag                TEXT,
    last_modified       TEXT,
    last_checked_utc    TEXT NOT NULL,
    last_payload_sha256 TEXT
) STRICT;

CREATE TABLE IF NOT EXISTS ingestion_dead_letter (
    dlq_id              TEXT PRIMARY KEY,
    source_url          TEXT NOT NULL,
    error_code          TEXT NOT NULL,
    error_detail        TEXT NOT NULL,
    raw_sha256          TEXT NOT NULL CHECK (length(raw_sha256) = 64),
    logged_at_utc       TEXT NOT NULL
) STRICT;
"#;

// ─────────────────────────── Validation Helpers ───────────────────────────

pub fn is_valid_iso_alpha2(code: &str) -> bool {
    code.len() == 2 && code.chars().all(|c| c.is_ascii_uppercase())
}

pub fn is_valid_unlocode(code: &str) -> bool {
    if code.len() != 5 {
        return false;
    }
    let bytes = code.as_bytes();
    bytes[0].is_ascii_uppercase()
        && bytes[1].is_ascii_uppercase()
        && bytes[2..5]
            .iter()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}

pub fn is_valid_imo_7digit(imo: &str) -> bool {
    imo.len() == 7 && imo.chars().all(|c| c.is_ascii_digit())
}

pub fn is_valid_rfc3339(ts: &str) -> bool {
    ts.len() >= 20 && DateTime::parse_from_rfc3339(ts).is_ok()
}

pub fn is_valid_uri(uri: &str) -> bool {
    let t = uri.trim();
    t.starts_with("https://")
        || t.starts_with("http://")
        || t.starts_with("caelus://")
        || t.starts_with("urn:")
}

const DEFAULT_ALLOWED_HARVEST_HTTPS_HOSTS: &[&str] = &[
    "www.fonasba.com",
    "fonasba.com",
    "www.bimco.org",
    "bimco.org",
    "gisis.imo.org",
    "www.mpa.gov.sg",
    "mlit.go.jp",
    "www.emsa.europa.eu",
    "emsa.europa.eu",
];

/// Returns `true` if `ip` belongs to ANY forbidden SSRF range (RFC1918 private, loopback `127.0.0.0/8` / `::1`,
/// link-local / cloud metadata `169.254.0.0/16` / `169.254.169.254` / `fe80::/10`, CGNAT `100.64.0.0/10`,
/// IPv6 ULA `fc00::/7`, unspecified, multicast, broadcast, documentation/reserved, or IPv4-mapped IPv6).
#[must_use]
pub fn is_forbidden_ssrf_ip(ip: IpAddr) -> bool {
    let check_v4 = |v4: Ipv4Addr| -> bool {
        let oct = v4.octets();
        v4.is_loopback()
            || v4.is_private()
            || v4.is_link_local()
            || v4.is_unspecified()
            || v4.is_broadcast()
            || v4.is_multicast()
            || v4.is_documentation()
            || oct[0] == 0
            || (oct[0] == 100 && (oct[1] & 0xC0) == 64)
            || (oct[0] == 192 && oct[1] == 0 && oct[2] == 0)
            || (oct[0] == 198 && (oct[1] == 18 || oct[1] == 19))
            || oct[0] >= 240
    };

    match ip {
        IpAddr::V4(v4) => check_v4(v4),
        IpAddr::V6(v6) => {
            if let Some(mapped_v4) = v6.to_ipv4_mapped() {
                return check_v4(mapped_v4);
            }
            let seg0 = v6.segments()[0];
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (seg0 & 0xffc0) == 0xfe80
                || (seg0 & 0xfe00) == 0xfc00
                || (v6.segments()[0] == 0x2001 && v6.segments()[1] == 0x0db8)
        }
    }
}

fn is_host_in_harvest_allowlist(host_lower: &str) -> bool {
    if DEFAULT_ALLOWED_HARVEST_HTTPS_HOSTS.contains(&host_lower) {
        return true;
    }
    if let Ok(extra) = std::env::var("CAELUS_HARVEST_ALLOW_HOSTS") {
        for item in extra.split(',') {
            let clean = item.trim().to_ascii_lowercase();
            if !clean.is_empty() && clean == host_lower {
                return true;
            }
        }
    }
    false
}

/// Validates an outbound target URL against SSRF attacks:
/// - Production strictly requires `https://` on port `443` targeting an allowlisted maritime registry domain.
/// - Rejects all literal IPs, userinfo `@`, `localhost`/`.local`/`.internal`, RFC1918, loopback, link-local,
///   and cloud metadata addresses (`169.254.169.254`, `::1`, `127.0.0.0/8`, `10.0.0.0/8`).
/// - Resolves DNS and returns pinned `SocketAddr` so DNS rebinding is impossible.
/// - Supports exact parent-process `CAELUS_HARVEST_TEST_LOOPBACK_ORIGIN` (`http://127.0.0.1:<port>`) pin for local ETag tests.
pub async fn validate_outbound_https_url_ssrf_safe(
    raw_url: &str,
) -> Result<(String, Option<(String, SocketAddr)>), (u16, String)> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty()
        || trimmed.contains('\\')
        || trimmed.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err((
            400,
            "SSRF_INVALID_URL: malformed URL characters".to_string(),
        ));
    }

    if let Ok(pinned_origin) = std::env::var("CAELUS_HARVEST_TEST_LOOPBACK_ORIGIN") {
        let pin = pinned_origin.trim().trim_end_matches('/');
        if pin.starts_with("http://127.0.0.1:") {
            let prefix_slash = format!("{pin}/");
            if trimmed == pin || trimmed.starts_with(&prefix_slash) {
                return Ok((trimmed.to_string(), None));
            }
        }
    }

    let Some(rest) = trimmed.strip_prefix("https://") else {
        return Err((
            403,
            "SSRF_BLOCKED_SCHEME: only external https:// targets are permitted".to_string(),
        ));
    };

    let authority_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    if authority.is_empty() || authority.contains('@') {
        return Err((
            403,
            "SSRF_BLOCKED_AUTHORITY: empty host or userinfo '@' is forbidden".to_string(),
        ));
    }
    if authority.starts_with('[') || authority.contains(']') {
        return Err((
            403,
            "SSRF_BLOCKED_IPV6_LITERAL: IPv6 literal targets are prohibited".to_string(),
        ));
    }

    let (host_raw, port) = match authority.split_once(':') {
        Some((h, p_str)) => {
            let p: u16 = p_str
                .parse()
                .map_err(|_| (400, "SSRF_INVALID_PORT: invalid port".to_string()))?;
            if p != 443 {
                return Err((
                    403,
                    "SSRF_BLOCKED_PORT: only HTTPS port 443 is permitted".to_string(),
                ));
            }
            (h, p)
        }
        None => (authority, 443u16),
    };

    let host = host_raw.trim_end_matches('.').to_ascii_lowercase();
    if host.is_empty()
        || host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".internal")
        || host.parse::<IpAddr>().is_ok()
        || host.chars().all(|c| c.is_ascii_digit() || c == '.')
    {
        return Err((
            403,
            format!("SSRF_BLOCKED_HOST: loopback, internal, or literal IP '{host}' is forbidden"),
        ));
    }

    if !is_host_in_harvest_allowlist(&host) {
        return Err((
            403,
            format!("SSRF_HOST_NOT_ALLOWLISTED: '{host}' is not in the approved HTTPS registry allowlist"),
        ));
    }

    let resolved: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), port))
        .await
        .map_err(|e| (502, format!("SSRF_DNS_RESOLUTION_FAILED: {e}")))?
        .collect();
    if resolved.is_empty() {
        return Err((502, "SSRF_DNS_EMPTY: no DNS records returned".to_string()));
    }
    for addr in &resolved {
        if is_forbidden_ssrf_ip(addr.ip()) {
            return Err((
                403,
                format!(
                    "SSRF_BLOCKED_RESOLVED_IP: '{}' resolved to forbidden private/loopback/metadata IP {}",
                    host,
                    addr.ip()
                ),
            ));
        }
    }

    Ok((trimmed.to_string(), Some((host, resolved[0]))))
}

fn clean_opt_str(opt: &Option<String>) -> Option<String> {
    opt.as_ref()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn sanitize_fts5_query(raw: &str) -> String {
    let tokens: Vec<String> = raw
        .split_whitespace()
        .map(|tok| {
            tok.chars()
                .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_')
                .collect::<String>()
        })
        .filter(|tok| !tok.is_empty())
        .map(|tok| format!("\"{}\"*", tok))
        .collect();
    tokens.join(" AND ")
}

// ─────────────────────────── Domain Data Transfer Types ───────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PortCoverageDto {
    pub unlocode: String,
    #[serde(default)]
    pub services: Vec<String>,
    #[serde(default)]
    pub is_branch_office: bool,
    #[serde(default)]
    pub local_ops_email: Option<String>,
    #[serde(default)]
    pub local_ops_phone_24_7: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgencyIngestInput {
    #[serde(default)]
    pub agency_id: Option<String>,
    pub legal_name: String,
    pub iso_country_code: String,
    #[serde(default)]
    pub headquarters_unlocode: Option<String>,
    #[serde(default)]
    pub imo_company_number: Option<String>,
    #[serde(default)]
    pub website_url: Option<String>,
    #[serde(default)]
    pub ops_email: Option<String>,
    #[serde(default)]
    pub ops_phone_24_7: Option<String>,
    #[serde(default)]
    pub accreditations: Vec<String>,
    pub source_url: String,
    #[serde(default)]
    pub verified_at_utc: Option<String>,
    #[serde(default)]
    pub port_coverage: Vec<PortCoverageDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgencyRecordDto {
    pub agency_id: String,
    pub legal_name: String,
    pub iso_country_code: String,
    pub headquarters_unlocode: Option<String>,
    pub imo_company_number: Option<String>,
    pub website_url: Option<String>,
    pub ops_email: Option<String>,
    pub ops_phone_24_7: Option<String>,
    pub accreditations: Vec<String>,
    pub port_coverage: Vec<PortCoverageDto>,
    pub source_url: String,
    pub verified_at_utc: String,
    pub sha256_provenance: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgencyListQuery {
    pub unlocode: Option<String>,
    pub country: Option<String>,
    pub service: Option<String>,
    pub accreditation: Option<String>,
    pub q: Option<String>,
    pub cursor: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgencyListResponse {
    pub items: Vec<AgencyRecordDto>,
    pub next_cursor: Option<String>,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgencyScorecardDto {
    pub scorecard_id: String,
    pub agency_id: String,
    pub unlocode: Option<String>,
    pub accreditation_score: Option<f64>,
    pub service_breadth_score: Option<f64>,
    pub port_network_score: Option<f64>,
    pub operational_reliability_score: Option<f64>,
    pub composite_score: Option<f64>,
    pub methodology_version: String,
    pub calculated_at_utc: String,
    pub source_provenance: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SofEventInput {
    #[serde(default)]
    pub event_id: Option<String>,
    pub event_code: String,
    pub timestamp_utc: String,
    #[serde(default)]
    pub duration_minutes: Option<i64>,
    #[serde(default)]
    pub is_deductible: bool,
    #[serde(default)]
    pub remarks_i18n_key: Option<String>,
    #[serde(default)]
    pub recorded_by: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateSofInput {
    #[serde(default)]
    pub sof_id: Option<String>,
    pub vessel_imo: String,
    pub unlocode: String,
    #[serde(default)]
    pub agency_id: Option<String>,
    #[serde(default)]
    pub voyage_number: Option<String>,
    #[serde(default)]
    pub berth_or_terminal: Option<String>,
    #[serde(default)]
    pub nor_tendered_utc: Option<String>,
    #[serde(default)]
    pub all_fast_utc: Option<String>,
    #[serde(default)]
    pub atd_utc: Option<String>,
    #[serde(default)]
    pub deductible_delay_minutes: Option<i64>,
    #[serde(default)]
    pub events: Vec<SofEventInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SofEventDto {
    pub event_id: String,
    pub sof_id: String,
    pub event_code: String,
    pub timestamp_utc: String,
    pub duration_minutes: Option<i64>,
    pub is_deductible: bool,
    pub remarks_i18n_key: Option<String>,
    pub recorded_by: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SofRecordDto {
    pub sof_id: String,
    pub vessel_imo: String,
    pub unlocode: String,
    pub agency_id: Option<String>,
    pub voyage_number: Option<String>,
    pub berth_or_terminal: Option<String>,
    pub nor_tendered_utc: Option<String>,
    pub all_fast_utc: Option<String>,
    pub atd_utc: Option<String>,
    pub total_turnaround_minutes: Option<i64>,
    pub deductible_delay_minutes: i64,
    pub net_laytime_minutes: Option<i64>,
    pub created_at_utc: String,
    pub sha256_seal: String,
    pub events: Vec<SofEventDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchIngestRequest {
    pub records: Vec<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchIngestReport {
    pub accepted_count: usize,
    pub rejected_count: usize,
    pub upserted_agency_ids: Vec<String>,
    pub dead_letter_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteDirectoryHarvestRequest {
    pub feed_url: String,
    #[serde(default)]
    pub max_retries: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CarbonInvariantsReport {
    pub ok: bool,
    pub integrity_check: String,
    pub foreign_key_violations: usize,
    pub invalid_provenance_count: i64,
    pub invalid_scorecard_count: i64,
}

// ─────────────────────────── Storage & Business Logic ───────────────────────────

impl WorldDb {
    fn record_dead_letter(
        &self,
        dlq_dir: &Path,
        source_url: &str,
        error_code: &str,
        error_detail: &str,
        raw_payload: &Value,
    ) -> String {
        let dlq_id = uuid_v7_now();
        let logged_at_utc = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        let raw_text = serde_json::to_string(raw_payload).unwrap_or_else(|_| "{}".to_string());
        let mut hasher = Sha256::new();
        hasher.update(raw_text.as_bytes());
        let raw_sha256 = hex::encode(hasher.finalize());

        if let Ok(conn) = self.lock_conn() {
            let _ = conn.execute(
                "INSERT INTO ingestion_dead_letter
                 (dlq_id, source_url, error_code, error_detail, raw_sha256, logged_at_utc)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    dlq_id,
                    if source_url.trim().is_empty() {
                        "urn:unknown"
                    } else {
                        source_url.trim()
                    },
                    error_code,
                    error_detail,
                    raw_sha256,
                    logged_at_utc
                ],
            );
        }

        if std::fs::create_dir_all(dlq_dir).is_ok() {
            let file_path = dlq_dir.join("agencies_ingest_dlq.jsonl");
            if let Ok(mut f) = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(file_path)
            {
                let entry = json!({
                    "dlq_id": dlq_id,
                    "source_url": source_url,
                    "error_code": error_code,
                    "error_detail": error_detail,
                    "raw_sha256": raw_sha256,
                    "logged_at_utc": logged_at_utc,
                });
                let _ = writeln!(f, "{}", entry);
            }
        }
        dlq_id
    }

    /// Idempotent RFC 8785 JCS-sealed upsert of a global maritime agency, port coverage, and scorecard.
    pub fn upsert_agency_strict(
        &self,
        input: AgencyIngestInput,
    ) -> Result<AgencyRecordDto, String> {
        let legal_name = input.legal_name.trim().to_string();
        if legal_name.is_empty() {
            return Err("SCHEMA_LEGAL_NAME_EMPTY: legal_name must be non-empty".to_string());
        }

        let iso_country_code = input.iso_country_code.trim().to_ascii_uppercase();
        if !is_valid_iso_alpha2(&iso_country_code) {
            return Err(format!(
                "SCHEMA_ISO_COUNTRY_INVALID: '{}' is not 2-char ISO 3166-1 alpha-2",
                input.iso_country_code
            ));
        }

        let hq_unlocode = match clean_opt_str(&input.headquarters_unlocode) {
            Some(code) => {
                let up = code.to_ascii_uppercase();
                if !is_valid_unlocode(&up) {
                    return Err(format!(
                        "SCHEMA_HQ_UNLOCODE_INVALID: '{}' must be 5-char UN/LOCODE",
                        code
                    ));
                }
                Some(up)
            }
            None => None,
        };

        let imo_company_number = match clean_opt_str(&input.imo_company_number) {
            Some(num) => {
                if !is_valid_imo_7digit(&num) {
                    return Err(format!(
                        "SCHEMA_IMO_COMPANY_INVALID: '{}' must be 7 digits",
                        num
                    ));
                }
                Some(num)
            }
            None => None,
        };

        let source_url = input.source_url.trim().to_string();
        if !is_valid_uri(&source_url) {
            return Err("SCHEMA_SOURCE_URL_INVALID: source_url must be a valid URI".to_string());
        }

        let verified_at_utc = match clean_opt_str(&input.verified_at_utc) {
            Some(ts) => {
                if !is_valid_rfc3339(&ts) {
                    return Err(format!(
                        "SCHEMA_TIMESTAMP_INVALID: '{}' is not valid RFC 3339 UTC",
                        ts
                    ));
                }
                ts
            }
            None => Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        };

        let parsed_ts_ms = DateTime::parse_from_rfc3339(&verified_at_utc)
            .map(|dt| dt.timestamp_millis().max(0) as u64)
            .unwrap_or(0);

        let agency_id = match clean_opt_str(&input.agency_id) {
            Some(id) => {
                let lower = id.to_ascii_lowercase();
                if !is_valid_uuid(&lower) {
                    return Err(format!("SCHEMA_UUID_INVALID: '{}' is not a valid UUID", id));
                }
                lower
            }
            None => {
                // Deterministic UUIDv7 keyed on (country, normalized legal_name, imo_or_hq) for idempotent re-ingestion
                let natural_key = format!(
                    "agency:{}:{}:{}",
                    iso_country_code,
                    legal_name.to_ascii_lowercase(),
                    imo_company_number
                        .as_deref()
                        .or(hq_unlocode.as_deref())
                        .unwrap_or("GLOBAL")
                );
                uuid_v7_deterministic(parsed_ts_ms, &natural_key)
            }
        };

        let mut accreditations: Vec<String> = input
            .accreditations
            .into_iter()
            .map(|a| a.trim().to_string())
            .filter(|a| !a.is_empty())
            .collect();
        accreditations.sort();
        accreditations.dedup();

        let mut clean_coverage: Vec<PortCoverageDto> =
            Vec::with_capacity(input.port_coverage.len());
        for cov in input.port_coverage {
            let loc = cov.unlocode.trim().to_ascii_uppercase();
            if !is_valid_unlocode(&loc) {
                return Err(format!(
                    "SCHEMA_COVERAGE_UNLOCODE_INVALID: '{}' must be 5-char UN/LOCODE",
                    cov.unlocode
                ));
            }
            let mut svcs: Vec<String> = cov
                .services
                .into_iter()
                .map(|s| s.trim().to_ascii_uppercase())
                .filter(|s| !s.is_empty())
                .collect();
            svcs.sort();
            svcs.dedup();
            clean_coverage.push(PortCoverageDto {
                unlocode: loc,
                services: svcs,
                is_branch_office: cov.is_branch_office,
                local_ops_email: clean_opt_str(&cov.local_ops_email),
                local_ops_phone_24_7: clean_opt_str(&cov.local_ops_phone_24_7),
            });
        }
        clean_coverage.sort_by(|a, b| a.unlocode.cmp(&b.unlocode));

        let website_url = clean_opt_str(&input.website_url);
        let ops_email = clean_opt_str(&input.ops_email);
        let ops_phone_24_7 = clean_opt_str(&input.ops_phone_24_7);

        // Seal canonical payload via RFC 8785 JCS (`schemas/jcs-provenance.schema.json`)
        let canonical_payload_obj = json!({
            "agency_id": agency_id,
            "legal_name": legal_name,
            "iso_country_code": iso_country_code,
            "headquarters_unlocode": hq_unlocode,
            "imo_company_number": imo_company_number,
            "website_url": website_url,
            "ops_email": ops_email,
            "ops_phone_24_7": ops_phone_24_7,
            "accreditations": accreditations,
            "port_coverage": clean_coverage,
            "source_url": source_url,
            "verified_at_utc": verified_at_utc,
        });
        let (_, sha256_provenance) = jcs_sha256_seal(&canonical_payload_obj)?;
        let accreditations_json = canonicalize_jcs(&json!(accreditations))?;

        {
            let mut conn = self.lock_conn()?;
            let tx = conn
                .transaction()
                .map_err(|e| format!("SQLite transaction start error: {e}"))?;

            tx.execute(
                "INSERT INTO maritime_agencies (
                    agency_id, legal_name, iso_country_code, headquarters_unlocode,
                    imo_company_number, website_url, ops_email, ops_phone_24_7,
                    accreditations_json, source_url, verified_at_utc, sha256_provenance
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
                 ON CONFLICT(agency_id) DO UPDATE SET
                    legal_name = excluded.legal_name,
                    iso_country_code = excluded.iso_country_code,
                    headquarters_unlocode = excluded.headquarters_unlocode,
                    imo_company_number = excluded.imo_company_number,
                    website_url = excluded.website_url,
                    ops_email = excluded.ops_email,
                    ops_phone_24_7 = excluded.ops_phone_24_7,
                    accreditations_json = excluded.accreditations_json,
                    source_url = excluded.source_url,
                    verified_at_utc = excluded.verified_at_utc,
                    sha256_provenance = excluded.sha256_provenance",
                params![
                    agency_id,
                    legal_name,
                    iso_country_code,
                    hq_unlocode,
                    imo_company_number,
                    website_url,
                    ops_email,
                    ops_phone_24_7,
                    accreditations_json,
                    source_url,
                    verified_at_utc,
                    sha256_provenance
                ],
            )
            .map_err(|e| format!("maritime_agencies upsert failed: {e}"))?;

            for cov in &clean_coverage {
                let services_json = canonicalize_jcs(&json!(cov.services))?;
                tx.execute(
                    "INSERT INTO agency_port_coverage (
                        agency_id, unlocode, services_json, is_branch_office,
                        local_ops_email, local_ops_phone_24_7
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                     ON CONFLICT(agency_id, unlocode) DO UPDATE SET
                        services_json = excluded.services_json,
                        is_branch_office = excluded.is_branch_office,
                        local_ops_email = excluded.local_ops_email,
                        local_ops_phone_24_7 = excluded.local_ops_phone_24_7",
                    params![
                        agency_id,
                        cov.unlocode,
                        services_json,
                        if cov.is_branch_office { 1i64 } else { 0i64 },
                        cov.local_ops_email,
                        cov.local_ops_phone_24_7
                    ],
                )
                .map_err(|e| format!("agency_port_coverage upsert failed: {e}"))?;
            }

            tx.commit()
                .map_err(|e| format!("SQLite commit failed: {e}"))?;
        }

        // Recompute global + per-port transparent scorecards (`NULL` for unverified axes)
        let _ = self.recompute_and_store_scorecard(&agency_id, None, &verified_at_utc)?;
        for cov in &clean_coverage {
            let _ = self.recompute_and_store_scorecard(
                &agency_id,
                Some(cov.unlocode.as_str()),
                &verified_at_utc,
            )?;
        }

        Ok(AgencyRecordDto {
            agency_id,
            legal_name,
            iso_country_code,
            headquarters_unlocode: hq_unlocode,
            imo_company_number,
            website_url,
            ops_email,
            ops_phone_24_7,
            accreditations,
            port_coverage: clean_coverage,
            source_url,
            verified_at_utc,
            sha256_provenance,
        })
    }

    pub fn ingest_agencies_batch(
        &self,
        raw_items: Vec<Value>,
        dlq_dir: &Path,
    ) -> BatchIngestReport {
        let mut accepted_count = 0usize;
        let mut rejected_count = 0usize;
        let mut upserted_agency_ids = Vec::new();
        let mut dead_letter_ids = Vec::new();

        for raw in raw_items {
            let source_hint = raw
                .get("source_url")
                .and_then(|v| v.as_str())
                .unwrap_or("urn:unverified-batch-item")
                .to_string();

            match serde_json::from_value::<AgencyIngestInput>(raw.clone()) {
                Ok(parsed) => match self.upsert_agency_strict(parsed) {
                    Ok(rec) => {
                        accepted_count += 1;
                        upserted_agency_ids.push(rec.agency_id);
                    }
                    Err(err_msg) => {
                        rejected_count += 1;
                        let dlq_id = self.record_dead_letter(
                            dlq_dir,
                            &source_hint,
                            "CONSTRAINT_OR_PROVENANCE_REJECTED",
                            &err_msg,
                            &raw,
                        );
                        dead_letter_ids.push(dlq_id);
                    }
                },
                Err(serde_err) => {
                    rejected_count += 1;
                    let dlq_id = self.record_dead_letter(
                        dlq_dir,
                        &source_hint,
                        "DESERIALIZATION_REJECTED",
                        &serde_err.to_string(),
                        &raw,
                    );
                    dead_letter_ids.push(dlq_id);
                }
            }
        }

        BatchIngestReport {
            accepted_count,
            rejected_count,
            upserted_agency_ids,
            dead_letter_ids,
        }
    }

    /// HTTP/2 conditional (`ETag` / `If-None-Match`) remote registry harvester with exponential backoff + jitter.
    pub async fn harvest_remote_directory(
        &self,
        req: RemoteDirectoryHarvestRequest,
        airgap_strict: bool,
        dlq_dir: &Path,
    ) -> Result<Value, (u16, String)> {
        if airgap_strict {
            return Err((
                403,
                "AIRGAP_STRICT_ACTIVE: External directory harvesting is blocked while CAELUS_AIRGAP_STRICT=1".to_string(),
            ));
        }

        let (feed_url, pinned_dns) = validate_outbound_https_url_ssrf_safe(&req.feed_url).await?;

        let cached_etag: Option<String> = {
            let conn = self.lock_conn().map_err(|e| (500, e))?;
            conn.query_row(
                "SELECT etag FROM ingestion_etag_cache WHERE feed_url = ?1",
                params![feed_url],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| (500, e.to_string()))?
            .flatten()
        };

        let mut client_builder = reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy();
        if let Some((ref host, verified_addr)) = pinned_dns {
            client_builder = client_builder.resolve(host, verified_addr);
        }
        let client = client_builder
            .build()
            .map_err(|e| (500, format!("HTTP client init error: {e}")))?;

        let max_retries = req.max_retries.unwrap_or(3).min(5);
        let mut last_err = String::new();

        for attempt in 0..=max_retries {
            if attempt > 0 {
                // Exponential backoff + deterministic bounded jitter
                let base_ms = 200u64 * (1u64 << attempt.min(4));
                let jitter_ms = ((feed_url.len() as u64 * 37 + attempt as u64 * 97) % 110) + 15;
                tokio::time::sleep(Duration::from_millis(base_ms + jitter_ms)).await;
            }

            let mut http_req = client.get(&feed_url).header("Accept", "application/json");
            if let Some(ref etag) = cached_etag {
                http_req = http_req.header("If-None-Match", etag);
            }

            match http_req.send().await {
                Ok(resp) => {
                    let status = resp.status();
                    let now_utc = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
                    if status == reqwest::StatusCode::NOT_MODIFIED {
                        if let Ok(conn) = self.lock_conn() {
                            let _ = conn.execute(
                                "UPDATE ingestion_etag_cache SET last_checked_utc = ?1 WHERE feed_url = ?2",
                                params![now_utc, feed_url],
                            );
                        }
                        return Ok(json!({
                            "status": "NOT_MODIFIED_304",
                            "feed_url": feed_url,
                            "accepted_count": 0,
                            "rejected_count": 0
                        }));
                    }

                    if !status.is_success() {
                        last_err = format!("Upstream HTTP {}", status.as_u16());
                        continue;
                    }

                    let new_etag = resp
                        .headers()
                        .get("etag")
                        .and_then(|v| v.to_str().ok())
                        .map(|s| s.to_string());
                    let last_mod = resp
                        .headers()
                        .get("last-modified")
                        .and_then(|v| v.to_str().ok())
                        .map(|s| s.to_string());

                    let bytes = resp
                        .bytes()
                        .await
                        .map_err(|e| (502, format!("Upstream read failed: {e}")))?;

                    let mut hasher = Sha256::new();
                    hasher.update(&bytes);
                    let raw_sha = hex::encode(hasher.finalize());

                    let parsed_json: Value = serde_json::from_slice(&bytes)
                        .map_err(|e| (422, format!("Upstream JSON invalid: {e}")))?;

                    let items: Vec<Value> = if let Some(arr) = parsed_json.as_array() {
                        arr.clone()
                    } else if let Some(arr) = parsed_json.get("agencies").and_then(|v| v.as_array())
                    {
                        arr.clone()
                    } else {
                        vec![parsed_json]
                    };

                    let report = self.ingest_agencies_batch(items, dlq_dir);

                    if let Ok(conn) = self.lock_conn() {
                        let _ = conn.execute(
                            "INSERT INTO ingestion_etag_cache
                             (feed_url, etag, last_modified, last_checked_utc, last_payload_sha256)
                             VALUES (?1, ?2, ?3, ?4, ?5)
                             ON CONFLICT(feed_url) DO UPDATE SET
                                etag = excluded.etag,
                                last_modified = excluded.last_modified,
                                last_checked_utc = excluded.last_checked_utc,
                                last_payload_sha256 = excluded.last_payload_sha256",
                            params![feed_url, new_etag, last_mod, now_utc, raw_sha],
                        );
                    }

                    return Ok(json!({
                        "status": "INGESTED",
                        "feed_url": feed_url,
                        "etag": new_etag,
                        "report": report
                    }));
                }
                Err(e) => {
                    last_err = e.to_string();
                }
            }
        }

        Err((502, format!("HARVEST_FAILED_AFTER_RETRIES: {last_err}")))
    }

    /// Computes transparent multi-axis scorecard; unverified axes strictly remain `None` (`NULL`).
    pub fn recompute_and_store_scorecard(
        &self,
        agency_id: &str,
        scoped_unlocode: Option<&str>,
        calculated_at_utc: &str,
    ) -> Result<AgencyScorecardDto, String> {
        let conn = self.lock_conn()?;

        let (accreditations_json, sha256_prov): (String, String) = conn
            .query_row(
                "SELECT accreditations_json, sha256_provenance FROM maritime_agencies WHERE agency_id = ?1",
                params![agency_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| format!("Agency lookup failed: {e}"))?
            .ok_or_else(|| format!("AGENCY_NOT_FOUND: {agency_id}"))?;

        let creds: Vec<String> = serde_json::from_str(&accreditations_json).unwrap_or_default();
        // Axis 1: Accreditation score (NULL if no verified accreditations exist)
        let accreditation_score: Option<f64> = if creds.is_empty() {
            None
        } else {
            let mut pts = 0.0f64;
            for c in &creds {
                let up = c.to_ascii_uppercase();
                if up.contains("FONASBA") {
                    pts += 40.0;
                } else if up.contains("BIMCO") {
                    pts += 35.0;
                } else if up.contains("ISO") {
                    pts += 25.0;
                } else {
                    pts += 20.0;
                }
            }
            Some(pts.clamp(0.0, 100.0))
        };

        // Fetch coverage rows (port-scoped or global)
        let mut cov_stmt = conn
            .prepare(
                "SELECT unlocode, services_json, is_branch_office
                 FROM agency_port_coverage
                 WHERE agency_id = ?1 AND (?2 IS NULL OR unlocode = ?2)",
            )
            .map_err(|e| format!("Coverage query failed: {e}"))?;

        let cov_rows = cov_stmt
            .query_map(params![agency_id, scoped_unlocode], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            })
            .map_err(|e| format!("Coverage map failed: {e}"))?;

        let mut unique_services = std::collections::BTreeSet::new();
        let mut total_ports = 0usize;
        let mut branch_ports = 0usize;
        for r in cov_rows.flatten() {
            total_ports += 1;
            if r.2 == 1 {
                branch_ports += 1;
            }
            if let Ok(svcs) = serde_json::from_str::<Vec<String>>(&r.1) {
                for s in svcs {
                    unique_services.insert(s);
                }
            }
        }

        // Total network count across all ports for network breadth
        let global_ports_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM agency_port_coverage WHERE agency_id = ?1",
                params![agency_id],
                |r| r.get(0),
            )
            .unwrap_or(0);

        // Axis 2: Service breadth score (NULL if 0 verified services)
        let service_breadth_score: Option<f64> = if unique_services.is_empty() {
            None
        } else {
            Some(((unique_services.len() as f64 / 8.0) * 100.0).clamp(0.0, 100.0))
        };

        // Axis 3: Port network score (NULL if 0 verified port coverage entries)
        let port_network_score: Option<f64> = if global_ports_count == 0 && total_ports == 0 {
            None
        } else {
            let base_net = ((global_ports_count as f64).ln_1p() / (25.0f64).ln_1p()) * 80.0;
            let branch_bonus = if branch_ports > 0 { 20.0 } else { 0.0 };
            Some((base_net + branch_bonus).clamp(0.0, 100.0))
        };

        // Axis 4: Operational reliability score — ONLY computed from real sealed SOF records; NULL if 0 SOFs!
        let sof_stats: (i64, Option<f64>, Option<f64>) = conn
            .query_row(
                "SELECT COUNT(*), SUM(total_turnaround_minutes), SUM(deductible_delay_minutes)
                 FROM port_call_sof
                 WHERE agency_id = ?1
                   AND total_turnaround_minutes IS NOT NULL
                   AND total_turnaround_minutes > 0
                   AND (?2 IS NULL OR unlocode = ?2)",
                params![agency_id, scoped_unlocode],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap_or((0, None, None));

        let operational_reliability_score: Option<f64> = if sof_stats.0 > 0 {
            let total_turn = sof_stats.1.unwrap_or(0.0).max(1.0);
            let deduct = sof_stats.2.unwrap_or(0.0).max(0.0);
            let ratio = (1.0 - (deduct / total_turn)).clamp(0.0, 1.0);
            Some(((ratio * 100.0) * 100.0).round() / 100.0)
        } else {
            None
        };

        // Weighted composite over ONLY verified (non-NULL) axes
        let weighted_axes: [(Option<f64>, f64); 4] = [
            (accreditation_score, 0.30),
            (service_breadth_score, 0.25),
            (port_network_score, 0.20),
            (operational_reliability_score, 0.25),
        ];
        let mut w_sum = 0.0f64;
        let mut val_sum = 0.0f64;
        for (opt_v, w) in weighted_axes {
            if let Some(v) = opt_v {
                w_sum += w;
                val_sum += v * w;
            }
        }
        let composite_score: Option<f64> = if w_sum > 0.0 {
            Some((((val_sum / w_sum) * 100.0).round() / 100.0).clamp(0.0, 100.0))
        } else {
            None
        };

        let scorecard_id = uuid_v7_deterministic(
            0,
            &format!(
                "scorecard:{}:{}",
                agency_id,
                scoped_unlocode.unwrap_or("GLOBAL")
            ),
        );
        let methodology_version = "caelus.scorecard.v1.0".to_string();
        let source_provenance = vec![sha256_prov];
        let source_provenance_json = canonicalize_jcs(&json!(source_provenance))?;

        conn.execute(
            "INSERT INTO agency_scorecards (
                scorecard_id, agency_id, unlocode,
                accreditation_score, service_breadth_score, port_network_score,
                operational_reliability_score, composite_score,
                methodology_version, calculated_at_utc, source_provenance_json
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(scorecard_id) DO UPDATE SET
                accreditation_score = excluded.accreditation_score,
                service_breadth_score = excluded.service_breadth_score,
                port_network_score = excluded.port_network_score,
                operational_reliability_score = excluded.operational_reliability_score,
                composite_score = excluded.composite_score,
                methodology_version = excluded.methodology_version,
                calculated_at_utc = excluded.calculated_at_utc,
                source_provenance_json = excluded.source_provenance_json",
            params![
                scorecard_id,
                agency_id,
                scoped_unlocode,
                accreditation_score,
                service_breadth_score,
                port_network_score,
                operational_reliability_score,
                composite_score,
                methodology_version,
                calculated_at_utc,
                source_provenance_json
            ],
        )
        .map_err(|e| format!("agency_scorecards upsert failed: {e}"))?;

        Ok(AgencyScorecardDto {
            scorecard_id,
            agency_id: agency_id.to_string(),
            unlocode: scoped_unlocode.map(|s| s.to_string()),
            accreditation_score,
            service_breadth_score,
            port_network_score,
            operational_reliability_score,
            composite_score,
            methodology_version,
            calculated_at_utc: calculated_at_utc.to_string(),
            source_provenance,
        })
    }

    pub fn get_agency_scorecard(
        &self,
        agency_id: &str,
        unlocode: Option<&str>,
    ) -> Result<Option<AgencyScorecardDto>, (u16, String)> {
        let lower_id = agency_id.trim().to_ascii_lowercase();
        if !is_valid_uuid(&lower_id) {
            return Err((
                400,
                "INVALID_AGENCY_UUID: agency_id must be a valid UUID".to_string(),
            ));
        }
        let clean_loc = match unlocode.map(|s| s.trim()).filter(|s| !s.is_empty()) {
            Some(loc) => {
                let up = loc.to_ascii_uppercase();
                if !is_valid_unlocode(&up) {
                    return Err((
                        400,
                        "INVALID_UNLOCODE: unlocode must be 5 characters".to_string(),
                    ));
                }
                Some(up)
            }
            None => None,
        };

        let exists: bool = {
            let conn = self.lock_conn().map_err(|e| (500, e))?;
            conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM maritime_agencies WHERE agency_id = ?1)",
                params![lower_id],
                |r| r.get(0),
            )
            .map_err(|e| (500, e.to_string()))?
        };
        if !exists {
            return Ok(None);
        }

        let now_utc = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        let card = self
            .recompute_and_store_scorecard(&lower_id, clean_loc.as_deref(), &now_utc)
            .map_err(|e| (500, e))?;
        Ok(Some(card))
    }

    /// Queries global verified agencies with cursor pagination, UN/LOCODE, ISO country, service, accreditation & FTS5.
    pub fn query_agencies(&self, q: AgencyListQuery) -> Result<AgencyListResponse, (u16, String)> {
        let limit = q.limit.unwrap_or(25);
        if !(1..=100).contains(&limit) {
            return Err((400, "INVALID_LIMIT: limit must be in [1, 100]".to_string()));
        }

        let unlocode = match clean_opt_str(&q.unlocode) {
            Some(loc) => {
                let up = loc.to_ascii_uppercase();
                if !is_valid_unlocode(&up) {
                    return Err((
                        400,
                        "INVALID_UNLOCODE: expected 5-char UN/LOCODE".to_string(),
                    ));
                }
                Some(up)
            }
            None => None,
        };

        let country = match clean_opt_str(&q.country) {
            Some(c) => {
                let up = c.to_ascii_uppercase();
                if !is_valid_iso_alpha2(&up) {
                    return Err((
                        400,
                        "INVALID_COUNTRY: expected 2-char ISO 3166-1 alpha-2".to_string(),
                    ));
                }
                Some(up)
            }
            None => None,
        };

        let service = clean_opt_str(&q.service).map(|s| s.to_ascii_uppercase());
        let accreditation = clean_opt_str(&q.accreditation);
        let cursor = clean_opt_str(&q.cursor);
        let fts_match = clean_opt_str(&q.q)
            .map(|raw| sanitize_fts5_query(&raw))
            .filter(|s| !s.is_empty());

        let conn = self.lock_conn().map_err(|e| (500, e))?;

        let sql = "
            SELECT a.agency_id, a.legal_name, a.iso_country_code, a.headquarters_unlocode,
                   a.imo_company_number, a.website_url, a.ops_email, a.ops_phone_24_7,
                   a.accreditations_json, a.source_url, a.verified_at_utc, a.sha256_provenance
            FROM maritime_agencies a
            WHERE (?1 IS NULL OR a.iso_country_code = ?1)
              AND (?2 IS NULL OR a.headquarters_unlocode = ?2 OR EXISTS (
                    SELECT 1 FROM agency_port_coverage c
                    WHERE c.agency_id = a.agency_id AND c.unlocode = ?2
                  ))
              AND (?3 IS NULL OR EXISTS (
                    SELECT 1 FROM agency_port_coverage cs, json_each(cs.services_json) je
                    WHERE cs.agency_id = a.agency_id AND UPPER(je.value) = ?3
                  ))
              AND (?4 IS NULL OR EXISTS (
                    SELECT 1 FROM json_each(a.accreditations_json) ja
                    WHERE LOWER(ja.value) = LOWER(?4)
                  ))
              AND (?5 IS NULL OR a.rowid IN (
                    SELECT rowid FROM maritime_agencies_fts WHERE maritime_agencies_fts MATCH ?5
                  ))
              AND (?6 IS NULL OR a.agency_id > ?6)
            ORDER BY a.agency_id ASC
            LIMIT ?7
        ";

        let mut stmt = conn
            .prepare(sql)
            .map_err(|e| (500, format!("Prepare failed: {e}")))?;
        let raw_rows = stmt
            .query_map(
                params![
                    country,
                    unlocode,
                    service,
                    accreditation,
                    fts_match,
                    cursor,
                    limit + 1
                ],
                |r| {
                    let creds_str: String = r.get(8)?;
                    let creds: Vec<String> = serde_json::from_str(&creds_str).unwrap_or_default();
                    Ok(AgencyRecordDto {
                        agency_id: r.get(0)?,
                        legal_name: r.get(1)?,
                        iso_country_code: r.get(2)?,
                        headquarters_unlocode: r.get(3)?,
                        imo_company_number: r.get(4)?,
                        website_url: r.get(5)?,
                        ops_email: r.get(6)?,
                        ops_phone_24_7: r.get(7)?,
                        accreditations: creds,
                        port_coverage: Vec::new(),
                        source_url: r.get(9)?,
                        verified_at_utc: r.get(10)?,
                        sha256_provenance: r.get(11)?,
                    })
                },
            )
            .map_err(|e| (500, format!("Query failed: {e}")))?;

        let mut items: Vec<AgencyRecordDto> = Vec::new();
        for row in raw_rows {
            items.push(row.map_err(|e| (500, e.to_string()))?);
        }

        let next_cursor = if items.len() as i64 > limit {
            items.pop();
            items.last().map(|last| last.agency_id.clone())
        } else {
            None
        };

        let mut cov_stmt = conn
            .prepare(
                "SELECT unlocode, services_json, is_branch_office, local_ops_email, local_ops_phone_24_7
                 FROM agency_port_coverage
                 WHERE agency_id = ?1
                 ORDER BY unlocode ASC",
            )
            .map_err(|e| (500, format!("Coverage prepare failed: {e}")))?;

        for item in &mut items {
            let cov_iter = cov_stmt
                .query_map(params![item.agency_id], |cr| {
                    let svcs_str: String = cr.get(1)?;
                    let svcs: Vec<String> = serde_json::from_str(&svcs_str).unwrap_or_default();
                    Ok(PortCoverageDto {
                        unlocode: cr.get(0)?,
                        services: svcs,
                        is_branch_office: cr.get::<_, i64>(2)? == 1,
                        local_ops_email: cr.get(3)?,
                        local_ops_phone_24_7: cr.get(4)?,
                    })
                })
                .map_err(|e| (500, e.to_string()))?;
            for c in cov_iter.flatten() {
                item.port_coverage.push(c);
            }
        }

        let count = items.len();
        Ok(AgencyListResponse {
            items,
            next_cursor,
            count,
        })
    }

    /// Creates, computes turnaround/laytime, and seals a BIMCO Statement of Facts (`POST /api/v1/sof`).
    pub fn create_and_seal_sof(
        &self,
        input: CreateSofInput,
    ) -> Result<SofRecordDto, (u16, String)> {
        let vessel_imo = input.vessel_imo.trim().to_string();
        if !is_valid_imo_7digit(&vessel_imo) {
            return Err((
                400,
                "INVALID_VESSEL_IMO: vessel_imo must match ^[0-9]{7}$".to_string(),
            ));
        }

        let unlocode = input.unlocode.trim().to_ascii_uppercase();
        if !is_valid_unlocode(&unlocode) {
            return Err((
                400,
                "INVALID_UNLOCODE: unlocode must be 5 characters".to_string(),
            ));
        }

        let sof_id = match clean_opt_str(&input.sof_id) {
            Some(id) => {
                let lower = id.to_ascii_lowercase();
                if !is_valid_uuid(&lower) {
                    return Err((
                        400,
                        "INVALID_SOF_UUID: sof_id must be a valid UUID".to_string(),
                    ));
                }
                lower
            }
            None => uuid_v7_now(),
        };

        let agency_id = match clean_opt_str(&input.agency_id) {
            Some(aid) => {
                let lower = aid.to_ascii_lowercase();
                if !is_valid_uuid(&lower) {
                    return Err((
                        400,
                        "INVALID_AGENCY_UUID: agency_id must be a valid UUID".to_string(),
                    ));
                }
                Some(lower)
            }
            None => None,
        };

        type ParsedOptTs = Option<(String, DateTime<Utc>)>;
        let parse_opt_ts =
            |field: &str, opt: &Option<String>| -> Result<ParsedOptTs, (u16, String)> {
                match clean_opt_str(opt) {
                    Some(s) => {
                        let dt = DateTime::parse_from_rfc3339(&s)
                            .map_err(|_| {
                                (
                                    400,
                                    format!("INVALID_TIMESTAMP: {field} must be RFC 3339 UTC"),
                                )
                            })?
                            .with_timezone(&Utc);
                        Ok(Some((s, dt)))
                    }
                    None => Ok(None),
                }
            };

        let nor_parsed = parse_opt_ts("nor_tendered_utc", &input.nor_tendered_utc)?;
        let all_fast_parsed = parse_opt_ts("all_fast_utc", &input.all_fast_utc)?;
        let atd_parsed = parse_opt_ts("atd_utc", &input.atd_utc)?;

        let mut built_events: Vec<SofEventDto> = Vec::with_capacity(input.events.len());
        let mut events_deductible_sum = 0i64;
        for ev in input.events {
            let code = ev.event_code.trim().to_ascii_uppercase();
            if code.is_empty() {
                return Err((
                    400,
                    "INVALID_EVENT_CODE: event_code cannot be empty".to_string(),
                ));
            }
            if !is_valid_rfc3339(ev.timestamp_utc.trim()) {
                return Err((
                    400,
                    "INVALID_EVENT_TIMESTAMP: event timestamp_utc must be RFC 3339".to_string(),
                ));
            }
            if let Some(dur) = ev.duration_minutes {
                if dur < 0 {
                    return Err((
                        400,
                        "INVALID_EVENT_DURATION: duration_minutes must be >= 0".to_string(),
                    ));
                }
                if ev.is_deductible {
                    events_deductible_sum += dur;
                }
            }
            let event_id = match clean_opt_str(&ev.event_id) {
                Some(eid) => {
                    let lower = eid.to_ascii_lowercase();
                    if !is_valid_uuid(&lower) {
                        return Err((
                            400,
                            "INVALID_EVENT_UUID: event_id must be a valid UUID".to_string(),
                        ));
                    }
                    lower
                }
                None => uuid_v7_now(),
            };
            built_events.push(SofEventDto {
                event_id,
                sof_id: sof_id.clone(),
                event_code: code,
                timestamp_utc: ev.timestamp_utc.trim().to_string(),
                duration_minutes: ev.duration_minutes,
                is_deductible: ev.is_deductible,
                remarks_i18n_key: clean_opt_str(&ev.remarks_i18n_key),
                recorded_by: clean_opt_str(&ev.recorded_by),
            });
        }

        built_events.sort_by(|a, b| {
            a.timestamp_utc
                .cmp(&b.timestamp_utc)
                .then(a.event_id.cmp(&b.event_id))
        });

        let deductible_delay_minutes = if !built_events.is_empty() && events_deductible_sum > 0 {
            events_deductible_sum
        } else {
            let manual = input.deductible_delay_minutes.unwrap_or(0);
            if manual < 0 {
                return Err((400, "INVALID_DEDUCTIBLE_DELAY: must be >= 0".to_string()));
            }
            manual
        };

        // Deterministic turnaround & net laytime calculation
        let start_anchor = nor_parsed.as_ref().or(all_fast_parsed.as_ref());
        let total_turnaround_minutes: Option<i64> = match (start_anchor, atd_parsed.as_ref()) {
            (Some((_, start_dt)), Some((_, end_dt))) => {
                let diff_secs = (*end_dt - *start_dt).num_seconds();
                if diff_secs < 0 {
                    return Err((
                        400,
                        "NEGATIVE_TURNAROUND: atd_utc cannot precede nor_tendered_utc / all_fast_utc".to_string(),
                    ));
                }
                Some(diff_secs / 60)
            }
            _ => None,
        };

        let net_laytime_minutes: Option<i64> =
            total_turnaround_minutes.map(|tot| (tot - deductible_delay_minutes).max(0));

        let voyage_number = clean_opt_str(&input.voyage_number);
        let berth_or_terminal = clean_opt_str(&input.berth_or_terminal);
        let nor_tendered_utc = nor_parsed.map(|p| p.0);
        let all_fast_utc = all_fast_parsed.map(|p| p.0);
        let atd_utc = atd_parsed.map(|p| p.0);
        let created_at_utc = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);

        let seal_payload = json!({
            "sof_id": sof_id,
            "vessel_imo": vessel_imo,
            "unlocode": unlocode,
            "agency_id": agency_id,
            "voyage_number": voyage_number,
            "berth_or_terminal": berth_or_terminal,
            "nor_tendered_utc": nor_tendered_utc,
            "all_fast_utc": all_fast_utc,
            "atd_utc": atd_utc,
            "total_turnaround_minutes": total_turnaround_minutes,
            "deductible_delay_minutes": deductible_delay_minutes,
            "net_laytime_minutes": net_laytime_minutes,
            "created_at_utc": created_at_utc,
            "events": built_events,
        });
        let (_, sha256_seal) = jcs_sha256_seal(&seal_payload).map_err(|e| (500, e))?;

        {
            let mut conn = self.lock_conn().map_err(|e| (500, e))?;
            if let Some(ref aid) = agency_id {
                let agency_exists: bool = conn
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM maritime_agencies WHERE agency_id = ?1)",
                        params![aid],
                        |r| r.get(0),
                    )
                    .map_err(|e| (500, e.to_string()))?;
                if !agency_exists {
                    return Err((
                        400,
                        format!("UNKNOWN_AGENCY_ID: agency_id '{aid}' does not exist"),
                    ));
                }
            }

            let tx = conn.transaction().map_err(|e| (500, e.to_string()))?;
            tx.execute(
                "INSERT INTO port_call_sof (
                    sof_id, vessel_imo, unlocode, agency_id, voyage_number,
                    berth_or_terminal, nor_tendered_utc, all_fast_utc, atd_utc,
                    total_turnaround_minutes, deductible_delay_minutes, net_laytime_minutes,
                    created_at_utc, sha256_seal
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
                params![
                    sof_id,
                    vessel_imo,
                    unlocode,
                    agency_id,
                    voyage_number,
                    berth_or_terminal,
                    nor_tendered_utc,
                    all_fast_utc,
                    atd_utc,
                    total_turnaround_minutes,
                    deductible_delay_minutes,
                    net_laytime_minutes,
                    created_at_utc,
                    sha256_seal
                ],
            )
            .map_err(|e| (409, format!("SOF insert failed: {e}")))?;

            for ev in &built_events {
                tx.execute(
                    "INSERT INTO port_call_sof_events (
                        event_id, sof_id, event_code, timestamp_utc,
                        duration_minutes, is_deductible, remarks_i18n_key, recorded_by
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![
                        ev.event_id,
                        ev.sof_id,
                        ev.event_code,
                        ev.timestamp_utc,
                        ev.duration_minutes,
                        if ev.is_deductible { 1i64 } else { 0i64 },
                        ev.remarks_i18n_key,
                        ev.recorded_by
                    ],
                )
                .map_err(|e| (409, format!("SOF event insert failed: {e}")))?;
            }

            tx.commit().map_err(|e| (500, e.to_string()))?;
        }

        // Update operational reliability scorecard if linked to a verified agency
        if let Some(ref aid) = agency_id {
            let _ = self.recompute_and_store_scorecard(aid, None, &created_at_utc);
            let _ = self.recompute_and_store_scorecard(aid, Some(&unlocode), &created_at_utc);
        }

        Ok(SofRecordDto {
            sof_id,
            vessel_imo,
            unlocode,
            agency_id,
            voyage_number,
            berth_or_terminal,
            nor_tendered_utc,
            all_fast_utc,
            atd_utc,
            total_turnaround_minutes,
            deductible_delay_minutes,
            net_laytime_minutes,
            created_at_utc,
            sha256_seal,
            events: built_events,
        })
    }

    pub fn list_sof_records(
        &self,
        vessel_imo: Option<&str>,
        unlocode: Option<&str>,
    ) -> Result<Vec<SofRecordDto>, (u16, String)> {
        let imo_filter = match vessel_imo.map(|s| s.trim()).filter(|s| !s.is_empty()) {
            Some(imo) => {
                if !is_valid_imo_7digit(imo) {
                    return Err((400, "INVALID_VESSEL_IMO: expected 7 digits".to_string()));
                }
                Some(imo.to_string())
            }
            None => None,
        };

        let loc_filter = match unlocode.map(|s| s.trim()).filter(|s| !s.is_empty()) {
            Some(loc) => {
                let up = loc.to_ascii_uppercase();
                if !is_valid_unlocode(&up) {
                    return Err((
                        400,
                        "INVALID_UNLOCODE: expected 5-char UN/LOCODE".to_string(),
                    ));
                }
                Some(up)
            }
            None => None,
        };

        let conn = self.lock_conn().map_err(|e| (500, e))?;
        let mut stmt = conn
            .prepare(
                "SELECT sof_id, vessel_imo, unlocode, agency_id, voyage_number,
                        berth_or_terminal, nor_tendered_utc, all_fast_utc, atd_utc,
                        total_turnaround_minutes, deductible_delay_minutes, net_laytime_minutes,
                        created_at_utc, sha256_seal
                 FROM port_call_sof
                 WHERE (?1 IS NULL OR vessel_imo = ?1)
                   AND (?2 IS NULL OR unlocode = ?2)
                 ORDER BY created_at_utc DESC, sof_id DESC
                 LIMIT 200",
            )
            .map_err(|e| (500, e.to_string()))?;

        let rows = stmt
            .query_map(params![imo_filter, loc_filter], |r| {
                Ok(SofRecordDto {
                    sof_id: r.get(0)?,
                    vessel_imo: r.get(1)?,
                    unlocode: r.get(2)?,
                    agency_id: r.get(3)?,
                    voyage_number: r.get(4)?,
                    berth_or_terminal: r.get(5)?,
                    nor_tendered_utc: r.get(6)?,
                    all_fast_utc: r.get(7)?,
                    atd_utc: r.get(8)?,
                    total_turnaround_minutes: r.get(9)?,
                    deductible_delay_minutes: r.get(10)?,
                    net_laytime_minutes: r.get(11)?,
                    created_at_utc: r.get(12)?,
                    sha256_seal: r.get(13)?,
                    events: Vec::new(),
                })
            })
            .map_err(|e| (500, e.to_string()))?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| (500, e.to_string()))?);
        }

        let mut ev_stmt = conn
            .prepare(
                "SELECT event_id, sof_id, event_code, timestamp_utc, duration_minutes,
                        is_deductible, remarks_i18n_key, recorded_by
                 FROM port_call_sof_events
                 WHERE sof_id = ?1
                 ORDER BY timestamp_utc ASC, event_id ASC",
            )
            .map_err(|e| (500, e.to_string()))?;

        for sof in &mut list {
            let ev_rows = ev_stmt
                .query_map(params![sof.sof_id], |er| {
                    Ok(SofEventDto {
                        event_id: er.get(0)?,
                        sof_id: er.get(1)?,
                        event_code: er.get(2)?,
                        timestamp_utc: er.get(3)?,
                        duration_minutes: er.get(4)?,
                        is_deductible: er.get::<_, i64>(5)? == 1,
                        remarks_i18n_key: er.get(6)?,
                        recorded_by: er.get(7)?,
                    })
                })
                .map_err(|e| (500, e.to_string()))?;
            for ev in ev_rows.flatten() {
                sof.events.push(ev);
            }
        }

        Ok(list)
    }

    pub fn export_sof_record(
        &self,
        sof_id: &str,
        format: &str,
    ) -> Result<Option<(String, String)>, (u16, String)> {
        let lower_id = sof_id.trim().to_ascii_lowercase();
        if !is_valid_uuid(&lower_id) {
            return Err((
                400,
                "INVALID_SOF_UUID: sof_id must be a valid UUID".to_string(),
            ));
        }
        let fmt = format.trim().to_ascii_lowercase();
        if fmt != "csv" && fmt != "json" {
            return Err((
                400,
                "INVALID_EXPORT_FORMAT: format must be 'csv' or 'json'".to_string(),
            ));
        }

        let sof_opt: Option<SofRecordDto> = {
            let conn = self.lock_conn().map_err(|e| (500, e))?;
            let mut sof: Option<SofRecordDto> = conn
                .query_row(
                    "SELECT sof_id, vessel_imo, unlocode, agency_id, voyage_number,
                            berth_or_terminal, nor_tendered_utc, all_fast_utc, atd_utc,
                            total_turnaround_minutes, deductible_delay_minutes, net_laytime_minutes,
                            created_at_utc, sha256_seal
                     FROM port_call_sof WHERE sof_id = ?1",
                    params![lower_id],
                    |r| {
                        Ok(SofRecordDto {
                            sof_id: r.get(0)?,
                            vessel_imo: r.get(1)?,
                            unlocode: r.get(2)?,
                            agency_id: r.get(3)?,
                            voyage_number: r.get(4)?,
                            berth_or_terminal: r.get(5)?,
                            nor_tendered_utc: r.get(6)?,
                            all_fast_utc: r.get(7)?,
                            atd_utc: r.get(8)?,
                            total_turnaround_minutes: r.get(9)?,
                            deductible_delay_minutes: r.get(10)?,
                            net_laytime_minutes: r.get(11)?,
                            created_at_utc: r.get(12)?,
                            sha256_seal: r.get(13)?,
                            events: Vec::new(),
                        })
                    },
                )
                .optional()
                .map_err(|e| (500, e.to_string()))?;

            if let Some(ref mut rec) = sof {
                let mut ev_stmt = conn
                    .prepare(
                        "SELECT event_id, sof_id, event_code, timestamp_utc, duration_minutes,
                                is_deductible, remarks_i18n_key, recorded_by
                         FROM port_call_sof_events
                         WHERE sof_id = ?1
                         ORDER BY timestamp_utc ASC, event_id ASC",
                    )
                    .map_err(|e| (500, e.to_string()))?;
                let ev_rows = ev_stmt
                    .query_map(params![rec.sof_id], |er| {
                        Ok(SofEventDto {
                            event_id: er.get(0)?,
                            sof_id: er.get(1)?,
                            event_code: er.get(2)?,
                            timestamp_utc: er.get(3)?,
                            duration_minutes: er.get(4)?,
                            is_deductible: er.get::<_, i64>(5)? == 1,
                            remarks_i18n_key: er.get(6)?,
                            recorded_by: er.get(7)?,
                        })
                    })
                    .map_err(|e| (500, e.to_string()))?;
                for ev in ev_rows.flatten() {
                    rec.events.push(ev);
                }
            }
            sof
        };

        let Some(sof) = sof_opt else {
            return Ok(None);
        };

        if fmt == "json" {
            let val = serde_json::to_value(&sof).map_err(|e| (500, e.to_string()))?;
            let jcs = canonicalize_jcs(&val).map_err(|e| (500, e))?;
            return Ok(Some(("application/json; charset=utf-8".to_string(), jcs)));
        }

        // RFC 4180 CSV export
        let headers = [
            "sof_id",
            "vessel_imo",
            "unlocode",
            "agency_id",
            "voyage_number",
            "berth_or_terminal",
            "nor_tendered_utc",
            "all_fast_utc",
            "atd_utc",
            "total_turnaround_minutes",
            "deductible_delay_minutes",
            "net_laytime_minutes",
            "sha256_seal",
            "event_id",
            "event_code",
            "event_timestamp_utc",
            "event_duration_minutes",
            "event_is_deductible",
            "event_remarks_i18n_key",
            "event_recorded_by",
        ];

        let mut rows: Vec<Vec<String>> = Vec::new();
        let base_cols = || {
            vec![
                sof.sof_id.clone(),
                sof.vessel_imo.clone(),
                sof.unlocode.clone(),
                sof.agency_id.clone().unwrap_or_default(),
                sof.voyage_number.clone().unwrap_or_default(),
                sof.berth_or_terminal.clone().unwrap_or_default(),
                sof.nor_tendered_utc.clone().unwrap_or_default(),
                sof.all_fast_utc.clone().unwrap_or_default(),
                sof.atd_utc.clone().unwrap_or_default(),
                sof.total_turnaround_minutes
                    .map(|v| v.to_string())
                    .unwrap_or_default(),
                sof.deductible_delay_minutes.to_string(),
                sof.net_laytime_minutes
                    .map(|v| v.to_string())
                    .unwrap_or_default(),
                sof.sha256_seal.clone(),
            ]
        };

        if sof.events.is_empty() {
            let mut r = base_cols();
            r.extend(std::iter::repeat_n(String::new(), 7));
            rows.push(r);
        } else {
            for ev in &sof.events {
                let mut r = base_cols();
                r.push(ev.event_id.clone());
                r.push(ev.event_code.clone());
                r.push(ev.timestamp_utc.clone());
                r.push(
                    ev.duration_minutes
                        .map(|d| d.to_string())
                        .unwrap_or_default(),
                );
                r.push(if ev.is_deductible { "1" } else { "0" }.to_string());
                r.push(ev.remarks_i18n_key.clone().unwrap_or_default());
                r.push(ev.recorded_by.clone().unwrap_or_default());
                rows.push(r);
            }
        }

        let csv_body = format_rfc4180_csv(&headers, &rows);
        Ok(Some(("text/csv; charset=utf-8".to_string(), csv_body)))
    }

    /// Executes `scripts/verify_carbon_invariants.sql` directly on the SQLite connection.
    pub fn verify_carbon_invariants(&self) -> Result<CarbonInvariantsReport, String> {
        let conn = self.lock_conn()?;

        let integrity_check: String = conn
            .query_row("PRAGMA integrity_check;", [], |r| r.get(0))
            .map_err(|e| format!("PRAGMA integrity_check failed: {e}"))?;

        let mut fk_stmt = conn
            .prepare("PRAGMA foreign_key_check;")
            .map_err(|e| format!("PRAGMA foreign_key_check prepare failed: {e}"))?;
        let fk_rows = fk_stmt
            .query_map([], |_r| Ok(()))
            .map_err(|e| format!("PRAGMA foreign_key_check exec failed: {e}"))?;
        let foreign_key_violations = fk_rows.count();

        let invalid_provenance_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM maritime_agencies
                 WHERE length(trim(source_url)) = 0 OR length(sha256_provenance) != 64",
                [],
                |r| r.get(0),
            )
            .map_err(|e| format!("Provenance invariant check failed: {e}"))?;

        let invalid_scorecard_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM agency_scorecards
                 WHERE (composite_score IS NOT NULL AND (composite_score < 0.0 OR composite_score > 100.0))",
                [],
                |r| r.get(0),
            )
            .map_err(|e| format!("Scorecard invariant check failed: {e}"))?;

        let ok = integrity_check == "ok"
            && foreign_key_violations == 0
            && invalid_provenance_count == 0
            && invalid_scorecard_count == 0;

        Ok(CarbonInvariantsReport {
            ok,
            integrity_check,
            foreign_key_violations,
            invalid_provenance_count,
            invalid_scorecard_count,
        })
    }
}
