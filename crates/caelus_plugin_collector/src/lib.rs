//! CAELUS Universal WASM Collector Plugin (Component Model / WIT 0.4.0)
//! Zero hardcoded regions, zero synthetic fallback data, strict fail-closed air-gap guard.

wit_bindgen::generate!({
    path: "../../wit/caelus-collector.wit",
    world: "collector-plugin",
});

use caelus::collector::host_policy;
use caelus::collector::types::{
    AirgapState, CollectorError, CollectorRecord, CollectorRequest, PluginManifest,
    ProvenanceEnvelope, SourceTier,
};
use exports::caelus::collector::plugin::Guest;
use serde::Deserialize;

struct UniversalMaritimeCollector;

#[derive(Debug, Deserialize)]
struct DynamicFeedParams {
    source_uri: String,
    entity_type: String,
    #[serde(default = "default_ttl")]
    ttl_seconds: u64,
    #[serde(default = "default_schema")]
    schema_version: String,
}

fn default_ttl() -> u64 {
    21_600
}

fn default_schema() -> String {
    "caelus.record.v4".to_string()
}

fn is_valid_global_key(key: &str) -> bool {
    let trimmed = key.trim();
    !trimmed.is_empty()
        && trimmed.len() <= 64
        && trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | ':' | '.'))
}

impl Guest for UniversalMaritimeCollector {
    fn manifest() -> PluginManifest {
        PluginManifest {
            plugin_id: "caelus.universal.http_json_collector".to_string(),
            version: "0.4.0".to_string(),
            supported_channels: vec![
                "ports".to_string(),
                "vessels".to_string(),
                "regulations".to_string(),
                "hinterland".to_string(),
                "authorities".to_string(),
                "sanctions".to_string(),
                "fares".to_string(),
            ],
            requires_network: true,
            max_memory_mib: 64,
            default_ttl_seconds: 21_600,
        }
    }

    fn collect(req: CollectorRequest) -> Result<Vec<CollectorRecord>, CollectorError> {
        if matches!(host_policy::get_airgap_state(), AirgapState::AirgapStrict) {
            return Err(CollectorError::AirgapBlocked(
                "Strict air-gap mode active; external collection refused by plugin.".to_string(),
            ));
        }

        if !is_valid_global_key(&req.entity_key) {
            return Err(CollectorError::InvalidEntityKey(format!(
                "Rejected malformed global entity key: '{}'",
                req.entity_key
            )));
        }

        let params: DynamicFeedParams = serde_json::from_str(&req.params_json).map_err(|e| {
            CollectorError::SchemaMismatch(format!(
                "params_json must supply dynamic source_uri and entity_type: {}",
                e
            ))
        })?;

        if !params.source_uri.starts_with("https://") {
            return Err(CollectorError::SchemaMismatch(
                "Only HTTPS dynamic source_uri endpoints are permitted.".to_string(),
            ));
        }

        host_policy::acquire_rate_token(&params.source_uri)?;

        let raw_bytes = host_policy::proxied_get(&params.source_uri, "application/json")?;
        if raw_bytes.is_empty() {
            return Err(CollectorError::ZeroFakeViolation(
                "Upstream returned empty payload; synthetic fallback is forbidden.".to_string(),
            ));
        }
        if raw_bytes.len() as u64 > req.max_bytes {
            return Err(CollectorError::UpstreamFailure(format!(
                "Payload size {} exceeds max_bytes {}",
                raw_bytes.len(),
                req.max_bytes
            )));
        }

        let parsed: serde_json::Value = serde_json::from_slice(&raw_bytes).map_err(|e| {
            CollectorError::SchemaMismatch(format!("Upstream payload is not valid JSON: {}", e))
        })?;

        let canonical_json = serde_json::to_string(&parsed).map_err(|e| {
            CollectorError::SchemaMismatch(format!("Failed to canonicalize JSON: {}", e))
        })?;

        let digest = host_policy::sha256_hex(canonical_json.as_bytes());
        let observed_at = host_policy::utc_now_iso();

        let record = CollectorRecord {
            entity_id: req.entity_key,
            entity_type: params.entity_type,
            payload_json: canonical_json,
            provenance: ProvenanceEnvelope {
                source_uri: params.source_uri,
                source_tier: SourceTier::OfficialRegistry,
                observed_at_iso: observed_at,
                ttl_seconds: params.ttl_seconds,
                sha256_hex: digest,
                schema_version: params.schema_version,
            },
        };

        Self::validate_record(record.clone())?;
        Ok(vec![record])
    }

    fn validate_record(rec: CollectorRecord) -> Result<bool, CollectorError> {
        if rec.entity_id.trim().is_empty() || rec.provenance.sha256_hex.len() != 64 {
            return Err(CollectorError::ZeroFakeViolation(
                "Record missing valid entity_id or 64-char SHA-256 provenance digest.".to_string(),
            ));
        }
        if rec.provenance.ttl_seconds == 0 {
            return Err(CollectorError::ZeroFakeViolation(
                "TTL must be strictly positive for deterministic staleness tracking.".to_string(),
            ));
        }
        if serde_json::from_str::<serde_json::Value>(&rec.payload_json).is_err() {
            return Err(CollectorError::SchemaMismatch(
                "payload_json failed JSON integrity check.".to_string(),
            ));
        }
        Ok(true)
    }
}

export!(UniversalMaritimeCollector);
