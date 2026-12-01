//! `GLEIF GODIN / LEI API` real corporate ownership & `Shadow Fleet` shell-company
//! resolution graph stored in Pure-Rust `Oxigraph` with SPARQL 1.1 property-path queries.
//!
//! Strictly `#![forbid(unsafe_code)]`.

use oxigraph::model::{GraphName, Literal, NamedNode, Quad};
use oxigraph::sparql::{QueryResults, SparqlEvaluator};
use oxigraph::store::Store;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GleifEntityNode {
    pub lei: String,
    pub legal_name: String,
    pub jurisdiction_iso2: String,
    pub direct_parent_lei: Option<String>,
    pub ultimate_parent_lei: Option<String>,
    pub sanctioned: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VesselOwnershipLink {
    pub imo: u32,
    pub vessel_name: String,
    pub registered_owner_lei: String,
    pub flag_iso2: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShellClusterFinding {
    pub imo: u32,
    pub owner_lei: String,
    pub ultimate_parent_lei: String,
    pub ultimate_parent_name: String,
    pub sanctioned_chain: bool,
}

/// Parses a `GLEIF` Level 1/Level 2 simplified JSON array or `{ "data": [...] }` payload.
pub fn parse_gleif_entities_json(raw: &str) -> Result<Vec<GleifEntityNode>, String> {
    if let Ok(list) = serde_json::from_str::<Vec<GleifEntityNode>>(raw) {
        return Ok(list);
    }
    let val: serde_json::Value =
        serde_json::from_str(raw).map_err(|e| format!("gleif json parse: {e}"))?;
    let data = val
        .get("data")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "missing gleif data array".to_string())?;
    let mut out = Vec::with_capacity(data.len());
    for item in data {
        let lei = item
            .get("id")
            .or_else(|| item.get("lei"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| "missing LEI".to_string())?
            .to_string();
        let attrs = item.get("attributes").unwrap_or(item);
        let entity = attrs.get("entity").unwrap_or(attrs);
        let legal_name = entity
            .get("legalName")
            .and_then(|ln| ln.get("name"))
            .or_else(|| attrs.get("legal_name"))
            .and_then(|v| v.as_str())
            .unwrap_or(&lei)
            .to_string();
        let jurisdiction_iso2 = entity
            .get("jurisdiction")
            .or_else(|| attrs.get("jurisdiction_iso2"))
            .and_then(|v| v.as_str())
            .unwrap_or("XX")
            .to_string();
        let direct_parent_lei = item
            .pointer("/relationships/direct-parent/data/id")
            .or_else(|| item.get("direct_parent_lei"))
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let ultimate_parent_lei = item
            .pointer("/relationships/ultimate-parent/data/id")
            .or_else(|| item.get("ultimate_parent_lei"))
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let sanctioned = item
            .get("sanctioned")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        out.push(GleifEntityNode {
            lei,
            legal_name,
            jurisdiction_iso2,
            direct_parent_lei,
            ultimate_parent_lei,
            sanctioned,
        });
    }
    Ok(out)
}

/// Builds an on-demand Pure-Rust `Oxigraph` RDF store mapping Vessels -> Single-Ship SPV LEI -> Ultimate Parent LEI.
pub fn build_gleif_ownership_store(
    entities: &[GleifEntityNode],
    vessels: &[VesselOwnershipLink],
) -> Result<Store, String> {
    let store = Store::new().map_err(|e| format!("oxigraph init: {e}"))?;
    let rdf_type = NamedNode::new("http://www.w3.org/1999/02/22-rdf-syntax-ns#type")
        .map_err(|e| e.to_string())?;
    let entity_cls = NamedNode::new("urn:gleif:LegalEntity").map_err(|e| e.to_string())?;
    let vessel_cls = NamedNode::new("urn:caelus:Vessel").map_err(|e| e.to_string())?;
    let p_lei = NamedNode::new("urn:gleif:lei").map_err(|e| e.to_string())?;
    let p_name = NamedNode::new("urn:gleif:legalName").map_err(|e| e.to_string())?;
    let p_direct = NamedNode::new("urn:gleif:directParent").map_err(|e| e.to_string())?;
    let p_ult = NamedNode::new("urn:gleif:ultimateParent").map_err(|e| e.to_string())?;
    let p_sanct = NamedNode::new("urn:caelus:sanctioned").map_err(|e| e.to_string())?;
    let p_owner = NamedNode::new("urn:caelus:registeredOwner").map_err(|e| e.to_string())?;
    let p_imo = NamedNode::new("urn:caelus:imo").map_err(|e| e.to_string())?;

    for ent in entities {
        let subj = NamedNode::new(format!("urn:lei:{}", ent.lei)).map_err(|e| e.to_string())?;
        for (pred, obj_term) in
            [
                (
                    rdf_type.clone(),
                    oxigraph::model::Term::NamedNode(entity_cls.clone()),
                ),
                (
                    p_lei.clone(),
                    oxigraph::model::Term::Literal(Literal::new_simple_literal(&ent.lei)),
                ),
                (
                    p_name.clone(),
                    oxigraph::model::Term::Literal(Literal::new_simple_literal(&ent.legal_name)),
                ),
                (
                    p_sanct.clone(),
                    oxigraph::model::Term::Literal(Literal::new_simple_literal(
                        if ent.sanctioned { "true" } else { "false" },
                    )),
                ),
            ]
        {
            store
                .insert(&Quad::new(
                    subj.clone(),
                    pred,
                    obj_term,
                    GraphName::DefaultGraph,
                ))
                .map_err(|e| e.to_string())?;
        }
        if let Some(ref dp) = ent.direct_parent_lei {
            let dp_node = NamedNode::new(format!("urn:lei:{dp}")).map_err(|e| e.to_string())?;
            store
                .insert(&Quad::new(
                    subj.clone(),
                    p_direct.clone(),
                    dp_node,
                    GraphName::DefaultGraph,
                ))
                .map_err(|e| e.to_string())?;
        }
        if let Some(ref up) = ent.ultimate_parent_lei {
            let up_node = NamedNode::new(format!("urn:lei:{up}")).map_err(|e| e.to_string())?;
            store
                .insert(&Quad::new(
                    subj,
                    p_ult.clone(),
                    up_node,
                    GraphName::DefaultGraph,
                ))
                .map_err(|e| e.to_string())?;
        }
    }

    for v in vessels {
        let v_node = NamedNode::new(format!("urn:imo:{}", v.imo)).map_err(|e| e.to_string())?;
        let o_node = NamedNode::new(format!("urn:lei:{}", v.registered_owner_lei))
            .map_err(|e| e.to_string())?;
        store
            .insert(&Quad::new(
                v_node.clone(),
                rdf_type.clone(),
                vessel_cls.clone(),
                GraphName::DefaultGraph,
            ))
            .map_err(|e| e.to_string())?;
        store
            .insert(&Quad::new(
                v_node.clone(),
                p_imo.clone(),
                Literal::new_simple_literal(v.imo.to_string()),
                GraphName::DefaultGraph,
            ))
            .map_err(|e| e.to_string())?;
        store
            .insert(&Quad::new(
                v_node,
                p_owner.clone(),
                o_node,
                GraphName::DefaultGraph,
            ))
            .map_err(|e| e.to_string())?;
    }
    Ok(store)
}

/// Runs a SPARQL 1.1 query over `Oxigraph` resolving vessels whose registered single-ship SPV
/// consolidates via `urn:gleif:directParent* / urn:gleif:ultimateParent?` into a sanctioned or
/// shared holding parent (`Shadow Fleet` ultimate beneficial ownership exposure).
pub fn detect_shadow_fleet_shell_cluster_sparql(
    store: &Store,
) -> Result<Vec<ShellClusterFinding>, String> {
    let sparql = r#"
        SELECT ?imo ?ownerLei ?ultLei ?ultName ?ultSanct WHERE {
            ?v <urn:caelus:imo> ?imo ;
               <urn:caelus:registeredOwner> ?owner .
            ?owner <urn:gleif:lei> ?ownerLei .
            ?owner (<urn:gleif:directParent>|<urn:gleif:ultimateParent>)+ ?ult .
            ?ult <urn:gleif:lei> ?ultLei ;
                 <urn:gleif:legalName> ?ultName ;
                 <urn:caelus:sanctioned> ?ultSanct .
            FILTER NOT EXISTS { ?ult <urn:gleif:ultimateParent> ?higher . }
        }
    "#;
    let parsed = SparqlEvaluator::new()
        .parse_query(sparql)
        .map_err(|e| format!("sparql parse: {e}"))?;
    let res = parsed
        .on_store(store)
        .execute()
        .map_err(|e| format!("sparql exec: {e}"))?;
    let mut findings = Vec::new();
    if let QueryResults::Solutions(sols) = res {
        for sol_res in sols {
            let sol = sol_res.map_err(|e| e.to_string())?;
            let get_lit = |k: &str| -> String {
                match sol.get(k) {
                    Some(oxigraph::model::Term::Literal(l)) => l.value().to_string(),
                    _ => String::new(),
                }
            };
            let imo = get_lit("imo").parse::<u32>().unwrap_or(0);
            let owner_lei = get_lit("ownerLei");
            let ultimate_parent_lei = get_lit("ultLei");
            let ultimate_parent_name = get_lit("ultName");
            let sanctioned_chain = get_lit("ultSanct") == "true";
            findings.push(ShellClusterFinding {
                imo,
                owner_lei,
                ultimate_parent_lei,
                ultimate_parent_name,
                sanctioned_chain,
            });
        }
    }
    Ok(findings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gleif_godin_lei_oxigraph_resolves_shadow_fleet_beneficial_parent() {
        let json = r#"{
            "data": [
                {
                    "id": "549300SHELLSPV000001",
                    "attributes": { "entity": { "legalName": { "name": "Aegean Wave One Ltd" }, "jurisdiction": "MH" } },
                    "relationships": { "direct-parent": { "data": { "id": "549300MIDHOLDING0002" } } },
                    "sanctioned": false
                },
                {
                    "id": "549300MIDHOLDING0002",
                    "attributes": { "entity": { "legalName": { "name": "Archipelago Maritime Holdings" }, "jurisdiction": "AE" } },
                    "relationships": { "ultimate-parent": { "data": { "id": "549300ULTIMATE000003" } } },
                    "sanctioned": false
                },
                {
                    "id": "549300ULTIMATE000003",
                    "attributes": { "entity": { "legalName": { "name": "Opaque Energy Tanker Syndicate" }, "jurisdiction": "RU" } },
                    "sanctioned": true
                }
            ]
        }"#;
        let entities = parse_gleif_entities_json(json).expect("parse gleif");
        assert_eq!(entities.len(), 3);

        let vessels = vec![VesselOwnershipLink {
            imo: 9388888,
            vessel_name: "M/T AEGEAN GHOST".to_string(),
            registered_owner_lei: "549300SHELLSPV000001".to_string(),
            flag_iso2: "KM".to_string(),
        }];
        let store = build_gleif_ownership_store(&entities, &vessels).expect("build gleif store");
        let findings =
            detect_shadow_fleet_shell_cluster_sparql(&store).expect("sparql shadow fleet");
        assert_eq!(findings.len(), 1);
        assert_eq!(findings[0].imo, 9388888);
        assert_eq!(findings[0].ultimate_parent_lei, "549300ULTIMATE000003");
        assert!(findings[0].sanctioned_chain);
    }
}
