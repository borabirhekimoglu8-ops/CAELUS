//! In-Memory Cypher-Schema Maritime Property-Graph & Sanctions Engine (`schemas/kuzu_ontology.cypher`).
//!
//! Architecture Note: Pure-Rust in-memory typed property graph validated 1:1 against the
//! `schemas/kuzu_ontology.cypher` DDL and persisted atomically as deterministic JSON snapshots
//! (zero external C++ `libkuzu` native runtime dependency).
//!
//! Enforces:
//! - Exact schema DDL conformance against `schemas/kuzu_ontology.cypher` (7 Node tables, 8 Rel tables).
//! - Canonical `caelus_uid` (`UUID`) binding with DuckDB (Item 31).
//! - Strict Acyclic Port Hierarchy DAG (`Country -> PortAuthority -> CoastalFacility -> BerthPier`)
//!   with zero orphans and unique facility governance (`INV_PORT_DAG`, Items 9, 33, 61).
//! - Polymorphic Timestamped Ownership & Sanctions Graph (`OWNED_BY`, `OPERATED_BY`, `INSURED_BY`,
//!   `CLASSED_BY`, multi-hop `LINKED_UBO`, Items 34, 63).
//! - SCD Type 2 Regulations & Tariffs (`effective_from_ms` / `effective_to_ms`, Items 12, 49).
//! - Citation-Bound Data Lineage FK validation (`node_uid` + `snapshot_version`, Item 52).

use caelus_core::normalization::{
    normalize_entity_name, normalize_multilingual_text, phonetic_key_maritime,
};
use caelus_core::units::EffectiveWindow;
use caelus_core::z3_formal::FacilityGovernanceFact;
use rustc_hash::{FxHashMap, FxHashSet};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use uuid::Uuid;

pub const KUZU_ONTOLOGY_CYPHER_DDL: &str = include_str!("../../../schemas/kuzu_ontology.cypher");
pub const ONTOLOGY_BACKEND_ID: &str = "PURE_RUST_IN_MEMORY_CYPHER_DDL_JSON_SNAPSHOT";

pub const EXPECTED_NODE_TABLES: &[&str] = &[
    "Country",
    "PortAuthority",
    "CoastalFacility",
    "BerthPier",
    "Vessel",
    "LegalEntity",
    "RegulationRule",
];

pub const EXPECTED_REL_TABLES: &[(&str, &str, &str)] = &[
    ("HAS_PORT_AUTHORITY", "Country", "PortAuthority"),
    ("GOVERNS_FACILITY", "PortAuthority", "CoastalFacility"),
    ("HAS_BERTH", "CoastalFacility", "BerthPier"),
    ("OWNED_BY", "Vessel", "LegalEntity"),
    ("OPERATED_BY", "Vessel", "LegalEntity"),
    ("INSURED_BY", "Vessel", "LegalEntity"),
    ("CLASSED_BY", "Vessel", "LegalEntity"),
    ("LINKED_UBO", "LegalEntity", "LegalEntity"),
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CountryNode {
    pub caelus_uid: Uuid,
    pub iso2: String,
    pub canonical_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PortAuthorityNode {
    pub caelus_uid: Uuid,
    pub un_locode: String,
    pub canonical_name: String,
    pub phonetic_key: String,
    pub h3_res7: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CoastalFacilityNode {
    pub caelus_uid: Uuid,
    pub canonical_name: String,
    pub phonetic_key: String,
    pub facility_type: String,
    pub h3_res9: u64,
    pub max_draft_m: f32,
    pub dem_elevation_m: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BerthPierNode {
    pub caelus_uid: Uuid,
    pub berth_code: String,
    pub length_m: f32,
    pub max_draft_m: f32,
    pub orientation_deg: f32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VesselOntologyNode {
    pub caelus_uid: Uuid,
    pub imo: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LegalEntityNode {
    pub caelus_uid: Uuid,
    pub entity_name: String,
    pub normalized_name: String,
    /// `OWNER | OPERATOR | PI_CLUB | CLASS_SOCIETY | UBO`
    pub entity_type: String,
    pub sanction_tier: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RegulationRuleNode {
    pub rule_id: String,
    pub z3_invariant_key: String,
    pub effective_from_ms: i64,
    pub effective_to_ms: i64,
    pub clause_ref: String,
}

impl RegulationRuleNode {
    #[must_use]
    pub const fn is_effective_at(&self, epoch_ms: i64) -> bool {
        let end = if self.effective_to_ms <= 0 || self.effective_to_ms == i64::MAX {
            None
        } else {
            Some(self.effective_to_ms)
        };
        EffectiveWindow {
            effective_from_ms: self.effective_from_ms,
            effective_to_ms: end,
        }
        .is_active_at(epoch_ms)
    }
}

/// SCD Type 2 Port Tariff schedule bound to a `PortAuthority` or `CoastalFacility` (Item 49).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TariffScheduleScd2 {
    pub tariff_id: String,
    pub target_node_uid: Uuid,
    pub currency: String,
    pub base_dues_per_gt_eur: f64,
    pub passenger_fee_eur: f64,
    pub effective_from_ms: i64,
    pub effective_to_ms: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum VesselCorporateEdgeKind {
    OwnedBy,
    OperatedBy,
    InsuredBy,
    ClassedBy,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TimestampedVesselEntityRel {
    pub kind: VesselCorporateEdgeKind,
    pub vessel_uid: Uuid,
    pub entity_uid: Uuid,
    pub valid_from_ms: i64,
    pub valid_to_ms: i64,
}

impl TimestampedVesselEntityRel {
    #[must_use]
    pub const fn is_active_at(&self, epoch_ms: i64) -> bool {
        let end = if self.valid_to_ms <= 0 || self.valid_to_ms == i64::MAX {
            None
        } else {
            Some(self.valid_to_ms)
        };
        EffectiveWindow {
            effective_from_ms: self.valid_from_ms,
            effective_to_ms: end,
        }
        .is_active_at(epoch_ms)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LinkedUboRel {
    pub from_entity_uid: Uuid,
    pub to_ubo_uid: Uuid,
    pub confidence: f32,
    pub evidence_ref: String,
}

/// Citation-Bound Data Lineage record enforcing FK existence on exact `caelus_uid` & snapshot version (Item 52).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CitationLineageBinding {
    pub claim_id: Uuid,
    pub cited_node_uid: Uuid,
    pub snapshot_version: String,
    pub source_clause: String,
}

/// Flattened matrix row returned by `query_port_hierarchy_matrix` (Item 61).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PortHierarchyMatrixRow {
    pub country_uid: Uuid,
    pub country_iso2: String,
    pub authority_uid: Uuid,
    pub un_locode: String,
    pub authority_name: String,
    pub facility_uid: Uuid,
    pub facility_name: String,
    pub facility_type: String,
    pub facility_max_draft_m: f32,
    pub berth_uid: Option<Uuid>,
    pub berth_code: Option<String>,
    pub berth_length_m: Option<f32>,
    pub berth_max_draft_m: Option<f32>,
}

/// Multi-hop UBO sanctions exposure path resolved from `Vessel -> LegalEntity -> LINKED_UBO*` (Item 34 & 63).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SanctionsUboChainFinding {
    pub vessel_uid: Uuid,
    pub imo: u32,
    pub edge_kind: VesselCorporateEdgeKind,
    pub intermediary_entity_uid: Uuid,
    pub terminal_ubo_uid: Uuid,
    pub terminal_ubo_name: String,
    pub max_sanction_tier: u8,
    pub hop_count: usize,
    pub path_confidence: f32,
    pub evidence_refs: Vec<String>,
}

/// Parses `schemas/kuzu_ontology.cypher` and asserts all 7 Node tables & 8 Rel tables match the CARBON spec.
pub fn validate_kuzu_cypher_ddl(cypher_text: &str) -> Result<(), String> {
    let mut found_nodes = FxHashSet::default();
    let mut found_rels: Vec<(String, String, String)> = Vec::new();

    for raw_line in cypher_text.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with("--") {
            continue;
        }
        let upper = line.to_ascii_uppercase();
        if upper.starts_with("CREATE NODE TABLE ") {
            let rest = line["CREATE NODE TABLE ".len()..].trim();
            let table_name = rest
                .split(|c: char| c.is_whitespace() || c == '(')
                .next()
                .unwrap_or("");
            if !table_name.is_empty() {
                let _ = found_nodes.insert(table_name.to_string());
            }
        } else if upper.starts_with("CREATE REL TABLE ") {
            let rest = line["CREATE REL TABLE ".len()..].trim();
            let rel_name = rest
                .split(|c: char| c.is_whitespace() || c == '(')
                .next()
                .unwrap_or("")
                .to_string();
            if let Some(paren_start) = rest.find('(') {
                let inner = &rest[paren_start + 1..];
                let tokens: Vec<&str> = inner
                    .split(|c: char| c.is_whitespace() || c == ',' || c == ')')
                    .filter(|s| !s.is_empty())
                    .collect();
                if tokens.len() >= 4
                    && tokens[0].eq_ignore_ascii_case("FROM")
                    && tokens[2].eq_ignore_ascii_case("TO")
                {
                    found_rels.push((rel_name, tokens[1].to_string(), tokens[3].to_string()));
                }
            }
        }
    }

    for &expected in EXPECTED_NODE_TABLES {
        if !found_nodes.contains(expected) {
            return Err(format!(
                "missing Kuzu node table '{expected}' in kuzu_ontology.cypher"
            ));
        }
    }

    for &(rel, src, dst) in EXPECTED_REL_TABLES {
        let matched = found_rels
            .iter()
            .any(|(r, s, d)| r == rel && s == src && d == dst);
        if !matched {
            return Err(format!(
                "missing Kuzu relationship '{rel} (FROM {src} TO {dst})' in kuzu_ontology.cypher"
            ));
        }
    }

    Ok(())
}

/// Deterministic Pure-Rust In-Memory Cypher-DDL Ontology & Sanctions Property Graph Store
/// (validated 1:1 against `schemas/kuzu_ontology.cypher` and persisted atomically as JSON snapshots).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct KuzuOntologyGraph {
    pub countries: BTreeMap<Uuid, CountryNode>,
    pub port_authorities: BTreeMap<Uuid, PortAuthorityNode>,
    pub coastal_facilities: BTreeMap<Uuid, CoastalFacilityNode>,
    pub berths: BTreeMap<Uuid, BerthPierNode>,
    pub vessels: BTreeMap<Uuid, VesselOntologyNode>,
    pub legal_entities: BTreeMap<Uuid, LegalEntityNode>,
    pub regulation_rules: BTreeMap<String, RegulationRuleNode>,
    pub tariff_schedules: BTreeMap<String, TariffScheduleScd2>,

    // Strict DAG edges (child -> single parent + parent -> sorted children)
    pub authority_to_country: BTreeMap<Uuid, Uuid>,
    pub facility_to_authority: BTreeMap<Uuid, Uuid>,
    pub berth_to_facility: BTreeMap<Uuid, Uuid>,

    // Polymorphic timestamped corporate & UBO edges
    pub vessel_corporate_edges: Vec<TimestampedVesselEntityRel>,
    pub ubo_edges: Vec<LinkedUboRel>,

    // Citation-bound lineage registry
    pub lineage_bindings: Vec<CitationLineageBinding>,
}

impl KuzuOntologyGraph {
    /// Initializes a schema-verified ontology graph after validating `schemas/kuzu_ontology.cypher`.
    pub fn new_verified() -> Result<Self, String> {
        validate_kuzu_cypher_ddl(KUZU_ONTOLOGY_CYPHER_DDL)?;
        Ok(Self::default())
    }

    #[must_use]
    pub fn contains_uid(&self, uid: &Uuid) -> bool {
        self.countries.contains_key(uid)
            || self.port_authorities.contains_key(uid)
            || self.coastal_facilities.contains_key(uid)
            || self.berths.contains_key(uid)
            || self.vessels.contains_key(uid)
            || self.legal_entities.contains_key(uid)
    }

    #[must_use]
    pub fn snapshot_version_sha256(&self) -> String {
        let encoded = serde_json::to_vec(self).unwrap_or_default();
        hex::encode(Sha256::digest(&encoded))
    }

    pub fn upsert_country(&mut self, mut node: CountryNode) -> Result<(), String> {
        if node.iso2.trim().len() != 2 {
            return Err("Country.iso2 must be 2-character ISO code".to_string());
        }
        node.iso2 = node.iso2.trim().to_ascii_uppercase();
        let _ = self.countries.insert(node.caelus_uid, node);
        Ok(())
    }

    pub fn upsert_port_authority(
        &mut self,
        country_uid: Uuid,
        mut node: PortAuthorityNode,
    ) -> Result<(), String> {
        if !self.countries.contains_key(&country_uid) {
            return Err(format!(
                "PortAuthority {} references missing Country {country_uid}",
                node.un_locode
            ));
        }
        if node.caelus_uid == country_uid {
            return Err("cycle rejected: PortAuthority UID equals Country UID".to_string());
        }
        if node.phonetic_key.is_empty() {
            node.phonetic_key = phonetic_key_maritime(&node.canonical_name);
        }
        let _ = self
            .authority_to_country
            .insert(node.caelus_uid, country_uid);
        let _ = self.port_authorities.insert(node.caelus_uid, node);
        Ok(())
    }

    /// Inserts a `CoastalFacility` enforcing strict unique `PortAuthority` governance (`INV_PORT_DAG`).
    pub fn upsert_coastal_facility(
        &mut self,
        authority_uid: Uuid,
        mut node: CoastalFacilityNode,
    ) -> Result<(), String> {
        if !self.port_authorities.contains_key(&authority_uid) {
            return Err(format!(
                "orphan CoastalFacility rejected: PortAuthority {authority_uid} not found"
            ));
        }
        if let Some(&existing_auth) = self.facility_to_authority.get(&node.caelus_uid) {
            if existing_auth != authority_uid {
                return Err(format!(
                    "INV_PORT_DAG violation: CoastalFacility {} already governed by PortAuthority {existing_auth}",
                    node.caelus_uid
                ));
            }
        }
        if node.phonetic_key.is_empty() {
            node.phonetic_key = phonetic_key_maritime(&node.canonical_name);
        }
        let _ = self
            .facility_to_authority
            .insert(node.caelus_uid, authority_uid);
        let _ = self.coastal_facilities.insert(node.caelus_uid, node);
        Ok(())
    }

    pub fn upsert_berth_pier(
        &mut self,
        facility_uid: Uuid,
        node: BerthPierNode,
    ) -> Result<(), String> {
        if !self.coastal_facilities.contains_key(&facility_uid) {
            return Err(format!(
                "orphan BerthPier rejected: CoastalFacility {facility_uid} not found"
            ));
        }
        if let Some(&existing_fac) = self.berth_to_facility.get(&node.caelus_uid) {
            if existing_fac != facility_uid {
                return Err(
                    "Strict Port DAG violation: BerthPier cannot belong to two facilities"
                        .to_string(),
                );
            }
        }
        let _ = self.berth_to_facility.insert(node.caelus_uid, facility_uid);
        let _ = self.berths.insert(node.caelus_uid, node);
        Ok(())
    }

    pub fn upsert_vessel(&mut self, node: VesselOntologyNode) {
        let _ = self.vessels.insert(node.caelus_uid, node);
    }

    pub fn upsert_legal_entity(&mut self, mut node: LegalEntityNode) {
        if node.normalized_name.is_empty() {
            node.normalized_name = normalize_entity_name(&node.entity_name);
        }
        let _ = self.legal_entities.insert(node.caelus_uid, node);
    }

    pub fn upsert_regulation_rule(&mut self, rule: RegulationRuleNode) {
        let _ = self.regulation_rules.insert(rule.rule_id.clone(), rule);
    }

    pub fn upsert_tariff_schedule(&mut self, schedule: TariffScheduleScd2) -> Result<(), String> {
        if !self
            .port_authorities
            .contains_key(&schedule.target_node_uid)
            && !self
                .coastal_facilities
                .contains_key(&schedule.target_node_uid)
        {
            return Err("tariff target_node_uid must reference an existing PortAuthority or CoastalFacility".to_string());
        }
        let _ = self
            .tariff_schedules
            .insert(schedule.tariff_id.clone(), schedule);
        Ok(())
    }

    pub fn add_vessel_corporate_edge(
        &mut self,
        edge: TimestampedVesselEntityRel,
    ) -> Result<(), String> {
        if !self.vessels.contains_key(&edge.vessel_uid) {
            return Err("vessel_uid missing in Kuzu Vessel table".to_string());
        }
        if !self.legal_entities.contains_key(&edge.entity_uid) {
            return Err("entity_uid missing in Kuzu LegalEntity table".to_string());
        }
        self.vessel_corporate_edges.push(edge);
        Ok(())
    }

    pub fn add_linked_ubo_edge(&mut self, edge: LinkedUboRel) -> Result<(), String> {
        if !self.legal_entities.contains_key(&edge.from_entity_uid)
            || !self.legal_entities.contains_key(&edge.to_ubo_uid)
        {
            return Err("LINKED_UBO requires existing LegalEntity endpoints".to_string());
        }
        if edge.from_entity_uid == edge.to_ubo_uid {
            return Err("self-loop LINKED_UBO rejected".to_string());
        }
        if !(0.0..=1.0).contains(&edge.confidence) {
            return Err("LINKED_UBO confidence must be in [0.0, 1.0]".to_string());
        }
        self.ubo_edges.push(edge);
        Ok(())
    }

    /// Registers a Citation-Bound Data Lineage claim after verifying exact node FK existence (Item 52).
    pub fn record_citation_lineage(
        &mut self,
        binding: CitationLineageBinding,
    ) -> Result<(), String> {
        if !self.contains_uid(&binding.cited_node_uid) {
            return Err(format!(
                "Citation FK violation: cited_node_uid {} does not exist in ontology",
                binding.cited_node_uid
            ));
        }
        if binding.snapshot_version.trim().is_empty() {
            return Err("Citation lineage requires non-empty snapshot_version".to_string());
        }
        self.lineage_bindings.push(binding);
        Ok(())
    }

    /// Verifies complete Port Hierarchy DAG acyclicity and zero-orphan governance, producing Z3 facts (`INV_PORT_DAG`).
    pub fn verify_port_dag_facts(&self) -> Result<Vec<FacilityGovernanceFact>, String> {
        // Verify disjoint tier UIDs (strict 4-layer DAG -> impossible to form cycles if tiers are disjoint + parent exists)
        let mut all_tier_uids = FxHashMap::default();
        for &uid in self.countries.keys() {
            let _ = all_tier_uids.insert(uid, 0u8);
        }
        for &uid in self.port_authorities.keys() {
            if all_tier_uids.insert(uid, 1u8).is_some() {
                return Err(
                    "DAG cycle/collision: PortAuthority UID collides with Country".to_string(),
                );
            }
            let Some(c_uid) = self.authority_to_country.get(&uid) else {
                return Err(format!("orphan PortAuthority {uid}"));
            };
            if !self.countries.contains_key(c_uid) {
                return Err(format!(
                    "PortAuthority {uid} points to missing Country {c_uid}"
                ));
            }
        }
        let mut facts = Vec::with_capacity(self.coastal_facilities.len());
        for &f_uid in self.coastal_facilities.keys() {
            if all_tier_uids.insert(f_uid, 2u8).is_some() {
                return Err(
                    "DAG cycle/collision: CoastalFacility UID collides with upper tier".to_string(),
                );
            }
            let gov_count = usize::from(
                self.facility_to_authority
                    .get(&f_uid)
                    .is_some_and(|p| self.port_authorities.contains_key(p)),
            );
            if gov_count != 1 {
                return Err(format!("INV_PORT_DAG orphan/invalid facility {f_uid}"));
            }
            facts.push(FacilityGovernanceFact {
                facility_uid: f_uid,
                governing_authority_count: gov_count,
                acyclic_verified: true,
            });
        }
        for &b_uid in self.berths.keys() {
            if all_tier_uids.insert(b_uid, 3u8).is_some() {
                return Err(
                    "DAG cycle/collision: BerthPier UID collides with upper tier".to_string(),
                );
            }
            let Some(f_uid) = self.berth_to_facility.get(&b_uid) else {
                return Err(format!("orphan BerthPier {b_uid}"));
            };
            if !self.coastal_facilities.contains_key(f_uid) {
                return Err(format!(
                    "BerthPier {b_uid} points to missing CoastalFacility {f_uid}"
                ));
            }
        }
        Ok(facts)
    }

    /// Executes deterministic Port & Facility Hierarchy Matrix Query filtered by optional country/locode/draft (Item 61).
    #[must_use]
    pub fn query_port_hierarchy_matrix(
        &self,
        country_iso2: Option<&str>,
        un_locode_filter: Option<&str>,
        min_draft_m: Option<f32>,
    ) -> Vec<PortHierarchyMatrixRow> {
        let mut rows = Vec::new();
        for (&f_uid, fac) in &self.coastal_facilities {
            let Some(&auth_uid) = self.facility_to_authority.get(&f_uid) else {
                continue;
            };
            let Some(auth) = self.port_authorities.get(&auth_uid) else {
                continue;
            };
            let Some(&country_uid) = self.authority_to_country.get(&auth_uid) else {
                continue;
            };
            let Some(country) = self.countries.get(&country_uid) else {
                continue;
            };

            if let Some(c_filter) = country_iso2 {
                if !country.iso2.eq_ignore_ascii_case(c_filter.trim()) {
                    continue;
                }
            }
            if let Some(loc_filter) = un_locode_filter {
                if !auth.un_locode.eq_ignore_ascii_case(loc_filter.trim()) {
                    continue;
                }
            }

            let matching_berths: Vec<(&Uuid, &BerthPierNode)> = self
                .berths
                .iter()
                .filter(|(b_uid, _)| self.berth_to_facility.get(*b_uid) == Some(&f_uid))
                .collect();

            if matching_berths.is_empty() {
                if min_draft_m.is_some_and(|req| fac.max_draft_m < req) {
                    continue;
                }
                rows.push(PortHierarchyMatrixRow {
                    country_uid,
                    country_iso2: country.iso2.clone(),
                    authority_uid: auth_uid,
                    un_locode: auth.un_locode.clone(),
                    authority_name: auth.canonical_name.clone(),
                    facility_uid: f_uid,
                    facility_name: fac.canonical_name.clone(),
                    facility_type: fac.facility_type.clone(),
                    facility_max_draft_m: fac.max_draft_m,
                    berth_uid: None,
                    berth_code: None,
                    berth_length_m: None,
                    berth_max_draft_m: None,
                });
            } else {
                for (&b_uid, berth) in matching_berths {
                    if min_draft_m.is_some_and(|req| berth.max_draft_m < req) {
                        continue;
                    }
                    rows.push(PortHierarchyMatrixRow {
                        country_uid,
                        country_iso2: country.iso2.clone(),
                        authority_uid: auth_uid,
                        un_locode: auth.un_locode.clone(),
                        authority_name: auth.canonical_name.clone(),
                        facility_uid: f_uid,
                        facility_name: fac.canonical_name.clone(),
                        facility_type: fac.facility_type.clone(),
                        facility_max_draft_m: fac.max_draft_m,
                        berth_uid: Some(b_uid),
                        berth_code: Some(berth.berth_code.clone()),
                        berth_length_m: Some(berth.length_m),
                        berth_max_draft_m: Some(berth.max_draft_m),
                    });
                }
            }
        }
        rows.sort_by(|a, b| {
            a.country_iso2
                .cmp(&b.country_iso2)
                .then_with(|| a.un_locode.cmp(&b.un_locode))
                .then_with(|| a.facility_name.cmp(&b.facility_name))
                .then_with(|| a.berth_code.cmp(&b.berth_code))
        });
        rows
    }

    /// Multilingual & phonetic search across `PortAuthority` and `CoastalFacility` (Item 50).
    #[must_use]
    pub fn search_ports_multilingual(&self, query: &str) -> Vec<Uuid> {
        let norm_q = normalize_multilingual_text(query);
        let phon_q = phonetic_key_maritime(query);
        if norm_q.is_empty() {
            return Vec::new();
        }
        let mut hits = Vec::new();
        for (&uid, auth) in &self.port_authorities {
            let norm_name = normalize_multilingual_text(&auth.canonical_name);
            if auth.un_locode.eq_ignore_ascii_case(query.trim())
                || norm_name.contains(&norm_q)
                || (!phon_q.is_empty() && auth.phonetic_key == phon_q)
            {
                hits.push(uid);
            }
        }
        for (&uid, fac) in &self.coastal_facilities {
            let norm_name = normalize_multilingual_text(&fac.canonical_name);
            if norm_name.contains(&norm_q) || (!phon_q.is_empty() && fac.phonetic_key == phon_q) {
                hits.push(uid);
            }
        }
        hits.sort();
        hits.dedup();
        hits
    }

    /// Resolves multi-hop timestamped corporate & UBO sanctions exposure (`max_hops <= 6`) at `query_time_ms` (Items 34 & 63).
    #[must_use]
    pub fn trace_vessel_sanctions_ubo_chains(
        &self,
        vessel_uid: Uuid,
        query_time_ms: i64,
        max_hops: usize,
    ) -> Vec<SanctionsUboChainFinding> {
        let Some(vessel) = self.vessels.get(&vessel_uid) else {
            return Vec::new();
        };
        let hop_cap = max_hops.clamp(1, 8);
        let mut findings = Vec::new();

        for rel in &self.vessel_corporate_edges {
            if rel.vessel_uid != vessel_uid || !rel.is_active_at(query_time_ms) {
                continue;
            }
            let Some(start_ent) = self.legal_entities.get(&rel.entity_uid) else {
                continue;
            };

            // BFS over LINKED_UBO edges with cycle prevention
            type UboSearchState = (Uuid, u8, usize, f32, Vec<String>, FxHashSet<Uuid>);
            let mut stack: Vec<UboSearchState> = Vec::new();
            let mut init_visited = FxHashSet::default();
            let _ = init_visited.insert(start_ent.caelus_uid);
            stack.push((
                start_ent.caelus_uid,
                start_ent.sanction_tier,
                1,
                1.0,
                Vec::new(),
                init_visited,
            ));

            while let Some((curr_uid, max_tier_so_far, hops, conf, refs, visited)) = stack.pop() {
                let outgoing: Vec<&LinkedUboRel> = self
                    .ubo_edges
                    .iter()
                    .filter(|e| e.from_entity_uid == curr_uid)
                    .collect();

                if outgoing.is_empty() || hops >= hop_cap {
                    if let Some(term_ent) = self.legal_entities.get(&curr_uid) {
                        let final_tier = max_tier_so_far.max(term_ent.sanction_tier);
                        findings.push(SanctionsUboChainFinding {
                            vessel_uid,
                            imo: vessel.imo,
                            edge_kind: rel.kind,
                            intermediary_entity_uid: rel.entity_uid,
                            terminal_ubo_uid: curr_uid,
                            terminal_ubo_name: term_ent.entity_name.clone(),
                            max_sanction_tier: final_tier,
                            hop_count: hops,
                            path_confidence: conf,
                            evidence_refs: refs,
                        });
                    }
                    continue;
                }

                for ubo_edge in outgoing {
                    if visited.contains(&ubo_edge.to_ubo_uid) {
                        continue;
                    }
                    let Some(next_ent) = self.legal_entities.get(&ubo_edge.to_ubo_uid) else {
                        continue;
                    };
                    let mut next_vis = visited.clone();
                    let _ = next_vis.insert(next_ent.caelus_uid);
                    let mut next_refs = refs.clone();
                    next_refs.push(ubo_edge.evidence_ref.clone());
                    stack.push((
                        next_ent.caelus_uid,
                        max_tier_so_far.max(next_ent.sanction_tier),
                        hops + 1,
                        conf * ubo_edge.confidence,
                        next_refs,
                        next_vis,
                    ));
                }
            }
        }

        findings.sort_by(|a, b| {
            b.max_sanction_tier
                .cmp(&a.max_sanction_tier)
                .then_with(|| a.edge_kind.cmp(&b.edge_kind))
                .then_with(|| a.terminal_ubo_uid.cmp(&b.terminal_ubo_uid))
        });
        findings
    }

    /// Returns effective `RegulationRuleNode`s active at `query_time_ms` (Item 12 & 49).
    #[must_use]
    pub fn active_regulations_at(&self, query_time_ms: i64) -> Vec<&RegulationRuleNode> {
        let mut active: Vec<&RegulationRuleNode> = self
            .regulation_rules
            .values()
            .filter(|r| r.is_effective_at(query_time_ms))
            .collect();
        active.sort_by(|a, b| a.rule_id.cmp(&b.rule_id));
        active
    }

    pub fn save_atomic(&self, path: &Path) -> Result<String, String> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent).map_err(|e| format!("kuzu dir create failed: {e}"))?;
            }
        }
        let bytes = serde_json::to_vec(self).map_err(|e| format!("kuzu serialize failed: {e}"))?;
        let sha = hex::encode(Sha256::digest(&bytes));
        let tmp = path.with_extension("kuzu.tmp");
        fs::write(&tmp, &bytes).map_err(|e| format!("kuzu tmp write failed: {e}"))?;
        fs::rename(&tmp, path).map_err(|e| format!("kuzu atomic rename failed: {e}"))?;
        Ok(sha)
    }

    pub fn load_verified(path: &Path) -> Result<Self, String> {
        validate_kuzu_cypher_ddl(KUZU_ONTOLOGY_CYPHER_DDL)?;
        let bytes = fs::read(path).map_err(|e| format!("kuzu read failed: {e}"))?;
        let graph: Self =
            serde_json::from_slice(&bytes).map_err(|e| format!("kuzu parse failed: {e}"))?;
        let _ = graph.verify_port_dag_facts()?;
        Ok(graph)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use caelus_core::units::canonical_caelus_uid;

    #[test]
    fn validates_cypher_ddl_enforces_strict_port_dag_and_traces_multi_hop_ubo() -> Result<(), String>
    {
        let mut g = KuzuOntologyGraph::new_verified()?;

        let c_tr = canonical_caelus_uid("country", "TR");
        g.upsert_country(CountryNode {
            caelus_uid: c_tr,
            iso2: "TR".to_string(),
            canonical_name: "Turkiye".to_string(),
        })?;

        let pa_izm = canonical_caelus_uid("port_authority", "TRIZM");
        let pa_ist = canonical_caelus_uid("port_authority", "TRIST");
        g.upsert_port_authority(
            c_tr,
            PortAuthorityNode {
                caelus_uid: pa_izm,
                un_locode: "TRIZM".to_string(),
                canonical_name: "İzmir Liman Başkanlığı".to_string(),
                phonetic_key: String::new(),
                h3_res7: 0x871e341bfffffff,
            },
        )?;
        g.upsert_port_authority(
            c_tr,
            PortAuthorityNode {
                caelus_uid: pa_ist,
                un_locode: "TRIST".to_string(),
                canonical_name: "İstanbul Liman Başkanlığı".to_string(),
                phonetic_key: String::new(),
                h3_res7: 0x871e309bfffffff,
            },
        )?;

        let fac_als = canonical_caelus_uid("facility", "TRIZM-ALSANCAK");
        g.upsert_coastal_facility(
            pa_izm,
            CoastalFacilityNode {
                caelus_uid: fac_als,
                canonical_name: "Alsancak Yolcu Terminali".to_string(),
                phonetic_key: String::new(),
                facility_type: "PASSENGER_ROPAX".to_string(),
                h3_res9: 0x891e341b003ffff,
                max_draft_m: 11.5,
                dem_elevation_m: 2.8,
            },
        )?;

        // Attempting to attach the same facility to a second PortAuthority MUST fail (`INV_PORT_DAG`)!
        let dup = g.upsert_coastal_facility(
            pa_ist,
            CoastalFacilityNode {
                caelus_uid: fac_als,
                canonical_name: "Alsancak Yolcu Terminali".to_string(),
                phonetic_key: String::new(),
                facility_type: "PASSENGER_ROPAX".to_string(),
                h3_res9: 0x891e341b003ffff,
                max_draft_m: 11.5,
                dem_elevation_m: 2.8,
            },
        );
        assert!(dup.is_err());

        let berth_1 = canonical_caelus_uid("berth", "TRIZM-ALS-B01");
        g.upsert_berth_pier(
            fac_als,
            BerthPierNode {
                caelus_uid: berth_1,
                berth_code: "B01".to_string(),
                length_m: 240.0,
                max_draft_m: 10.5,
                orientation_deg: 90.0,
            },
        )?;

        let dag_facts = g.verify_port_dag_facts()?;
        assert_eq!(dag_facts.len(), 1);
        assert_eq!(dag_facts[0].governing_authority_count, 1);

        // Multilingual search ("Izmir" matches "İzmir Liman Başkanlığı")
        let search_hits = g.search_ports_multilingual("Izmir");
        assert!(search_hits.contains(&pa_izm));

        // Polymorphic UBO sanctions chain
        let v_uid = canonical_caelus_uid("vessel", "IMO:9552070");
        g.upsert_vessel(VesselOntologyNode {
            caelus_uid: v_uid,
            imo: 9552070,
        });
        let spv_uid = canonical_caelus_uid("entity", "LEI:SPV001");
        let hold_uid = canonical_caelus_uid("entity", "LEI:HOLD002");
        let ubo_uid = canonical_caelus_uid("entity", "LEI:UBO003");
        g.upsert_legal_entity(LegalEntityNode {
            caelus_uid: spv_uid,
            entity_name: "Single Ship Alpha Corp".to_string(),
            normalized_name: String::new(),
            entity_type: "OWNER".to_string(),
            sanction_tier: 0,
        });
        g.upsert_legal_entity(LegalEntityNode {
            caelus_uid: hold_uid,
            entity_name: "Midway Maritime Holding SA".to_string(),
            normalized_name: String::new(),
            entity_type: "UBO".to_string(),
            sanction_tier: 1,
        });
        g.upsert_legal_entity(LegalEntityNode {
            caelus_uid: ubo_uid,
            entity_name: "Sanctioned Syndicate Principal".to_string(),
            normalized_name: String::new(),
            entity_type: "UBO".to_string(),
            sanction_tier: 4,
        });

        g.add_vessel_corporate_edge(TimestampedVesselEntityRel {
            kind: VesselCorporateEdgeKind::OwnedBy,
            vessel_uid: v_uid,
            entity_uid: spv_uid,
            valid_from_ms: 1_700_000_000_000,
            valid_to_ms: i64::MAX,
        })?;
        g.add_linked_ubo_edge(LinkedUboRel {
            from_entity_uid: spv_uid,
            to_ubo_uid: hold_uid,
            confidence: 0.95,
            evidence_ref: "GLEIF-L2-001".to_string(),
        })?;
        g.add_linked_ubo_edge(LinkedUboRel {
            from_entity_uid: hold_uid,
            to_ubo_uid: ubo_uid,
            confidence: 0.90,
            evidence_ref: "OPENSANCTIONS-UBO-77".to_string(),
        })?;

        let ubo_chains = g.trace_vessel_sanctions_ubo_chains(v_uid, 1_796_000_000_000, 5);
        assert_eq!(ubo_chains.len(), 1);
        assert_eq!(ubo_chains[0].max_sanction_tier, 4);
        assert_eq!(ubo_chains[0].hop_count, 3);

        // Citation lineage FK check
        let snap_ver = g.snapshot_version_sha256();
        g.record_citation_lineage(CitationLineageBinding {
            claim_id: Uuid::from_u128(999),
            cited_node_uid: berth_1,
            snapshot_version: snap_ver,
            source_clause: "S-131 Berth B01".to_string(),
        })?;
        assert!(g
            .record_citation_lineage(CitationLineageBinding {
                claim_id: Uuid::from_u128(1000),
                cited_node_uid: Uuid::from_u128(0xDEAD),
                snapshot_version: "v1".to_string(),
                source_clause: "Nonexistent".to_string(),
            })
            .is_err());

        Ok(())
    }
}
