-- CAELUS OS — Deterministic Maritime Ontology & Sanctions Graph (Kuzu)
-- Strict DAG Port Hierarchy + Polymorphic Ownership/Sanctions Edges

CREATE NODE TABLE Country (
    caelus_uid STRING,
    iso2 STRING,
    canonical_name STRING,
    PRIMARY KEY (caelus_uid)
);

CREATE NODE TABLE PortAuthority (
    caelus_uid STRING,
    un_locode STRING,
    canonical_name STRING,
    phonetic_key STRING,
    h3_res7 UINT64,
    PRIMARY KEY (caelus_uid)
);

CREATE NODE TABLE CoastalFacility (
    caelus_uid STRING,
    canonical_name STRING,
    phonetic_key STRING,
    facility_type STRING,
    h3_res9 UINT64,
    max_draft_m FLOAT,
    dem_elevation_m FLOAT,
    PRIMARY KEY (caelus_uid)
);

CREATE NODE TABLE BerthPier (
    caelus_uid STRING,
    berth_code STRING,
    length_m FLOAT,
    max_draft_m FLOAT,
    orientation_deg FLOAT,
    PRIMARY KEY (caelus_uid)
);

CREATE NODE TABLE Vessel (
    caelus_uid STRING,
    imo UINT32,
    PRIMARY KEY (caelus_uid)
);

CREATE NODE TABLE LegalEntity (
    caelus_uid STRING,
    entity_name STRING,
    normalized_name STRING,
    entity_type STRING, -- OWNER, OPERATOR, PI_CLUB, CLASS_SOCIETY, UBO
    sanction_tier UINT8,
    PRIMARY KEY (caelus_uid)
);

CREATE NODE TABLE RegulationRule (
    rule_id STRING,
    z3_invariant_key STRING,
    effective_from_ms INT64,
    effective_to_ms INT64,
    clause_ref STRING,
    PRIMARY KEY (rule_id)
);

-- Strict Acyclic Port Hierarchy Edges
CREATE REL TABLE HAS_PORT_AUTHORITY (FROM Country TO PortAuthority);
CREATE REL TABLE GOVERNS_FACILITY (FROM PortAuthority TO CoastalFacility);
CREATE REL TABLE HAS_BERTH (FROM CoastalFacility TO BerthPier);

-- Polymorphic Ownership & Sanctions Edges (Timestamped)
CREATE REL TABLE OWNED_BY (FROM Vessel TO LegalEntity, valid_from_ms INT64, valid_to_ms INT64);
CREATE REL TABLE OPERATED_BY (FROM Vessel TO LegalEntity, valid_from_ms INT64, valid_to_ms INT64);
CREATE REL TABLE INSURED_BY (FROM Vessel TO LegalEntity, valid_from_ms INT64, valid_to_ms INT64);
CREATE REL TABLE CLASSED_BY (FROM Vessel TO LegalEntity, valid_from_ms INT64, valid_to_ms INT64);
CREATE REL TABLE LINKED_UBO (FROM LegalEntity TO LegalEntity, confidence FLOAT, evidence_ref STRING);
