//! Real embedded property-graph database backend (opt-in `real-graph` feature).
//!
//! RyuGraph (MIT, maintained fork of the archived Kuzu) is compiled from source and linked
//! in-process. This module is additive: the pure-Rust ontology in `kuzu_ontology` stays untouched
//! and this backend is used to run the repository's own Cypher DDL on a real engine.

use crate::kuzu_ontology::{EXPECTED_NODE_TABLES, EXPECTED_REL_TABLES, KUZU_ONTOLOGY_CYPHER_DDL};
use ryugraph::{Connection, Database, SystemConfig};
use std::path::PathBuf;

pub const REAL_GRAPH_BACKEND_ID: &str = "RYUGRAPH_EMBEDDED_CPP";

/// Splits the repository DDL into executable statements (strips `--` comments, full-line or trailing).
#[must_use]
pub fn ddl_statements() -> Vec<String> {
    let cleaned: String = KUZU_ONTOLOGY_CYPHER_DDL
        .lines()
        .map(|l| l.split("--").next().unwrap_or(""))
        .collect::<Vec<_>>()
        .join("\n");
    cleaned
        .split(';')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("{s};"))
        .collect()
}

fn unique_db_path() -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    std::env::temp_dir().join(format!("caelus_ryu_{}_{nanos}.db", std::process::id()))
}

/// Opens a fresh on-disk RyuGraph database and installs the repository DDL.
///
/// # Errors
/// Returns the engine error text when the database cannot be opened or a DDL statement fails.
pub fn open_with_ontology_ddl() -> Result<(Database, PathBuf), String> {
    let path = unique_db_path();
    let db = Database::new(&path, SystemConfig::default()).map_err(|e| e.to_string())?;
    {
        let conn = Connection::new(&db).map_err(|e| e.to_string())?;
        for stmt in ddl_statements() {
            conn.query(&stmt)
                .map_err(|e| format!("DDL failed: {e}\n{stmt}"))?;
        }
    }
    Ok((db, path))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn real_graph_engine_installs_repo_ddl_and_roundtrips_a_node() -> Result<(), String> {
        let expected_tables = EXPECTED_NODE_TABLES.len() + EXPECTED_REL_TABLES.len();
        assert!(ddl_statements().len() >= expected_tables);

        let (db, path) = open_with_ontology_ddl()?;
        let conn = Connection::new(&db).map_err(|e| e.to_string())?;

        conn.query("CREATE (:Country {caelus_uid: 'u-gr', iso2: 'GR', canonical_name: 'Greece'});")
            .map_err(|e| e.to_string())?;
        let rows: Vec<_> = conn
            .query("MATCH (c:Country) RETURN c.iso2;")
            .map_err(|e| e.to_string())?
            .collect();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0][0].to_string(), "GR");

        let tables: Vec<_> = conn
            .query("CALL show_tables() RETURN *;")
            .map_err(|e| e.to_string())?
            .collect();
        assert_eq!(tables.len(), expected_tables);

        drop(conn);
        drop(db);
        let _ = std::fs::remove_file(&path);
        Ok(())
    }
}

/// Runs a Cypher query and returns every row as display strings.
///
/// # Errors
/// Returns the engine error text on failure.
pub fn query_rows(conn: &Connection, cypher: &str) -> Result<Vec<Vec<String>>, String> {
    let result = conn.query(cypher).map_err(|e| format!("{e}\n{cypher}"))?;
    Ok(result
        .map(|row| row.iter().map(ToString::to_string).collect())
        .collect())
}

/// Real-engine multi-hop UBO exposure for one corporate-edge table (`OWNED_BY`, `OPERATED_BY`,
/// `INSURED_BY`, `CLASSED_BY`) at `query_time_ms`.
///
/// The variable-length traversal `LINKED_UBO*1..6` is resolved by the graph engine itself.
/// Returns `(terminal_ubo_uids, max_sanction_tier)` where a terminal UBO is a reachable entity
/// with no outgoing `LINKED_UBO` edge.
///
/// # Errors
/// Returns the engine error text on failure.
pub fn real_ubo_exposure(
    conn: &Connection,
    vessel_uid: &str,
    edge_table: &str,
    query_time_ms: i64,
    max_hops: usize,
) -> Result<(std::collections::BTreeSet<String>, u8), String> {
    let active = format!(
        "r.valid_from_ms <= {query_time_ms} AND (r.valid_to_ms <= 0 OR r.valid_to_ms > {query_time_ms})"
    );
    let mut reachable: std::collections::BTreeMap<String, u8> = std::collections::BTreeMap::new();

    // Start entities (hop 0) reached through an active corporate edge.
    let starts = query_rows(
        conn,
        &format!(
            "MATCH (v:Vessel {{caelus_uid: '{vessel_uid}'}})-[r:{edge_table}]->(s:LegalEntity) \
             WHERE {active} RETURN s.caelus_uid, s.sanction_tier;"
        ),
    )?;
    // Everything reachable from those entities through 1..max_hops LINKED_UBO edges.
    let downstream = query_rows(
        conn,
        &format!(
            "MATCH (v:Vessel {{caelus_uid: '{vessel_uid}'}})-[r:{edge_table}]->(s:LegalEntity) \
             WHERE {active} \
             MATCH (s)-[:LINKED_UBO*1..{max_hops}]->(t:LegalEntity) \
             RETURN DISTINCT t.caelus_uid, t.sanction_tier;"
        ),
    )?;
    for row in starts.into_iter().chain(downstream) {
        let tier: u8 = row[1].parse().map_err(|e| format!("tier parse: {e}"))?;
        reachable.insert(row[0].clone(), tier);
    }

    let mut terminals = std::collections::BTreeSet::new();
    for uid in reachable.keys() {
        let outgoing = query_rows(
            conn,
            &format!(
                "MATCH (a:LegalEntity {{caelus_uid: '{uid}'}})-[:LINKED_UBO]->(b:LegalEntity) \
                 RETURN count(*);"
            ),
        )?;
        if outgoing[0][0] == "0" {
            terminals.insert(uid.clone());
        }
    }
    let max_tier = reachable.values().copied().max().unwrap_or(0);
    Ok((terminals, max_tier))
}

#[cfg(test)]
mod ubo_cross_check {
    use super::*;
    use crate::kuzu_ontology::{
        KuzuOntologyGraph, LegalEntityNode, LinkedUboRel, TimestampedVesselEntityRel,
        VesselCorporateEdgeKind, VesselOntologyNode,
    };
    use std::collections::BTreeSet;
    use uuid::Uuid;

    const QUERY_T: i64 = 3_000;

    fn ent(n: u128) -> Uuid {
        Uuid::from_u128(100 + n)
    }

    /// (entity number, sanction tier)
    const ENTITIES: &[(u128, u8)] = &[(1, 0), (2, 1), (3, 4), (4, 2), (5, 0), (6, 5), (7, 1)];
    /// LINKED_UBO edges: diamond E1->E2->E3 and E1->E4->E3, E3 (tier 4) is the shared leaf.
    const UBO_LINKS: &[(u128, u128)] = &[(1, 2), (1, 4), (2, 3), (4, 3)];
    /// (kind, entity, valid_from_ms, valid_to_ms)
    const CORPORATE_EDGES: &[(VesselCorporateEdgeKind, u128, i64, i64)] = &[
        (VesselCorporateEdgeKind::OwnedBy, 1, 1_000, 5_000),
        (VesselCorporateEdgeKind::OperatedBy, 5, 1_000, 5_000), // isolated entity, no UBO links
        (VesselCorporateEdgeKind::InsuredBy, 6, 100, 2_000),    // expired before QUERY_T
        (VesselCorporateEdgeKind::ClassedBy, 7, 500, 0),        // open-ended
    ];

    fn table(kind: VesselCorporateEdgeKind) -> &'static str {
        match kind {
            VesselCorporateEdgeKind::OwnedBy => "OWNED_BY",
            VesselCorporateEdgeKind::OperatedBy => "OPERATED_BY",
            VesselCorporateEdgeKind::InsuredBy => "INSURED_BY",
            VesselCorporateEdgeKind::ClassedBy => "CLASSED_BY",
        }
    }

    #[test]
    fn real_graph_multi_hop_ubo_exposure_matches_pure_rust_ontology() -> Result<(), String> {
        let vessel = Uuid::from_u128(1);
        let imo = 9_217_254_u32;

        // Reference: pure-Rust ontology.
        let mut reference = KuzuOntologyGraph::new_verified()?;
        reference.upsert_vessel(VesselOntologyNode {
            caelus_uid: vessel,
            imo,
        });
        for &(n, tier) in ENTITIES {
            reference.upsert_legal_entity(LegalEntityNode {
                caelus_uid: ent(n),
                entity_name: format!("Entity {n}"),
                normalized_name: String::new(),
                entity_type: "OWNER".to_string(),
                sanction_tier: tier,
            });
        }
        for &(a, b) in UBO_LINKS {
            reference.add_linked_ubo_edge(LinkedUboRel {
                from_entity_uid: ent(a),
                to_ubo_uid: ent(b),
                confidence: 0.9,
                evidence_ref: format!("ev-{a}-{b}"),
            })?;
        }
        for &(kind, n, from, to) in CORPORATE_EDGES {
            reference.add_vessel_corporate_edge(TimestampedVesselEntityRel {
                kind,
                vessel_uid: vessel,
                entity_uid: ent(n),
                valid_from_ms: from,
                valid_to_ms: to,
            })?;
        }

        // Real engine: same data through Cypher.
        let (db, path) = open_with_ontology_ddl()?;
        let conn = Connection::new(&db).map_err(|e| e.to_string())?;
        query_rows(
            &conn,
            &format!("CREATE (:Vessel {{caelus_uid: '{vessel}', imo: {imo}}});"),
        )?;
        for &(n, tier) in ENTITIES {
            query_rows(
                &conn,
                &format!(
                    "CREATE (:LegalEntity {{caelus_uid: '{}', entity_name: 'Entity {n}', \
                     normalized_name: 'entity {n}', entity_type: 'OWNER', sanction_tier: {tier}}});",
                    ent(n)
                ),
            )?;
        }
        for &(a, b) in UBO_LINKS {
            query_rows(
                &conn,
                &format!(
                    "MATCH (x:LegalEntity {{caelus_uid: '{}'}}), (y:LegalEntity {{caelus_uid: '{}'}}) \
                     CREATE (x)-[:LINKED_UBO {{confidence: 0.9, evidence_ref: 'ev-{a}-{b}'}}]->(y);",
                    ent(a),
                    ent(b)
                ),
            )?;
        }
        for &(kind, n, from, to) in CORPORATE_EDGES {
            query_rows(
                &conn,
                &format!(
                    "MATCH (v:Vessel {{caelus_uid: '{vessel}'}}), (e:LegalEntity {{caelus_uid: '{}'}}) \
                     CREATE (v)-[:{} {{valid_from_ms: {from}, valid_to_ms: {to}}}]->(e);",
                    ent(n),
                    table(kind)
                ),
            )?;
        }

        // Compare per corporate-edge kind.
        let findings = reference.trace_vessel_sanctions_ubo_chains(vessel, QUERY_T, 6);
        for kind in [
            VesselCorporateEdgeKind::OwnedBy,
            VesselCorporateEdgeKind::OperatedBy,
            VesselCorporateEdgeKind::InsuredBy,
            VesselCorporateEdgeKind::ClassedBy,
        ] {
            let of_kind: Vec<_> = findings.iter().filter(|f| f.edge_kind == kind).collect();
            let want_terminals: BTreeSet<String> = of_kind
                .iter()
                .map(|f| f.terminal_ubo_uid.to_string())
                .collect();
            let want_max_tier = of_kind
                .iter()
                .map(|f| f.max_sanction_tier)
                .max()
                .unwrap_or(0);

            let (got_terminals, got_max_tier) =
                real_ubo_exposure(&conn, &vessel.to_string(), table(kind), QUERY_T, 6)?;
            assert_eq!(
                got_terminals, want_terminals,
                "{kind:?}: terminal UBO sets differ"
            );
            assert_eq!(
                got_max_tier, want_max_tier,
                "{kind:?}: max sanction tier differs"
            );
        }

        // Sanity: the fixture really exercises the interesting cases.
        let owned: Vec<_> = findings
            .iter()
            .filter(|f| f.edge_kind == VesselCorporateEdgeKind::OwnedBy)
            .collect();
        assert!(owned
            .iter()
            .all(|f| f.terminal_ubo_uid == ent(3) && f.max_sanction_tier == 4));
        assert!(findings
            .iter()
            .all(|f| f.edge_kind != VesselCorporateEdgeKind::InsuredBy));

        drop(conn);
        drop(db);
        let _ = std::fs::remove_file(&path);
        Ok(())
    }
}
