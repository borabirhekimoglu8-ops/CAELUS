//! Canonical Global-First Maritime Ontology (`01_SYSTEM_ARCHITECTURE_RFC.md` §2).
//!
//! Enforces the typed hierarchy:
//! `Jurisdiction (ISO-3166-1 alpha-2) -> PortAuthority -> CoastalFacility (UN/LOCODE) -> Berth -> Vessel (IMO, MMSI, IACS) -> VoyageLeg`

use crate::units::{canonical_caelus_uid, validate_imo_number};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use uuid::Uuid;

/// Official IACS (International Association of Classification Societies) member codes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum IacsClassCode {
    ABS,
    BV,
    CCS,
    CRS,
    DNV,
    IRS,
    KR,
    LR,
    NK,
    PRS,
    RINA,
    TL,
}

impl IacsClassCode {
    pub fn parse_code(raw: &str) -> Result<Self, OntologyError> {
        match raw.trim().to_ascii_uppercase().as_str() {
            "ABS" => Ok(Self::ABS),
            "BV" => Ok(Self::BV),
            "CCS" => Ok(Self::CCS),
            "CRS" => Ok(Self::CRS),
            "DNV" => Ok(Self::DNV),
            "IRS" => Ok(Self::IRS),
            "KR" => Ok(Self::KR),
            "LR" => Ok(Self::LR),
            "NK" => Ok(Self::NK),
            "PRS" => Ok(Self::PRS),
            "RINA" => Ok(Self::RINA),
            "TL" => Ok(Self::TL),
            _ => Err(OntologyError::InvalidIacsClass),
        }
    }

    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::ABS => "ABS",
            Self::BV => "BV",
            Self::CCS => "CCS",
            Self::CRS => "CRS",
            Self::DNV => "DNV",
            Self::IRS => "IRS",
            Self::KR => "KR",
            Self::LR => "LR",
            Self::NK => "NK",
            Self::PRS => "PRS",
            Self::RINA => "RINA",
            Self::TL => "TL",
        }
    }
}

/// Machine-typed ontology validation error codes (zero raw English prose).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum OntologyError {
    InvalidIso3166Alpha2,
    InvalidUnLocode,
    InvalidImoCheckDigit(u32),
    InvalidMmsiMid(u32),
    InvalidIacsClass,
    InvalidDimensionBounds,
    InvalidVoyageWindow,
    InvalidManifestHash,
    MissingParentJurisdiction,
    MissingParentAuthority,
    MissingParentFacility,
    MissingParentBerthOrVessel,
}

/// Validates ISO-3166-1 alpha-2 country code (`^[A-Z]{2}$`).
pub fn validate_iso3166_alpha2(code: &str) -> Result<[u8; 2], OntologyError> {
    let b = code.as_bytes();
    if b.len() == 2 && b[0].is_ascii_uppercase() && b[1].is_ascii_uppercase() {
        Ok([b[0], b[1]])
    } else {
        Err(OntologyError::InvalidIso3166Alpha2)
    }
}

/// Validates UNECE Recommendation No. 16 UN/LOCODE (`^[A-Z]{2}[A-Z2-9]{3}$`).
pub fn validate_unlocode(code: &str) -> Result<[u8; 5], OntologyError> {
    let b = code.as_bytes();
    if b.len() != 5 {
        return Err(OntologyError::InvalidUnLocode);
    }
    let prefix_ok = b[0].is_ascii_uppercase() && b[1].is_ascii_uppercase();
    let loc_ok = b[2..5]
        .iter()
        .all(|&c| c.is_ascii_uppercase() || (b'2'..=b'9').contains(&c));
    if prefix_ok && loc_ok {
        Ok([b[0], b[1], b[2], b[3], b[4]])
    } else {
        Err(OntologyError::InvalidUnLocode)
    }
}

/// Validates 9-digit ITU-R M.585 vessel MMSI (`MID` in `201..=775`).
pub const fn validate_mmsi_mid(mmsi: u32) -> Result<u32, OntologyError> {
    if mmsi < 201_000_000 || mmsi > 775_999_999 {
        return Err(OntologyError::InvalidMmsiMid(mmsi));
    }
    Ok(mmsi)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct JurisdictionRecord {
    pub uid: Uuid,
    pub iso3166_alpha2: String,
    pub iana_timezone: String,
    pub public_holidays_iso: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PortAuthorityRecord {
    pub uid: Uuid,
    pub jurisdiction_uid: Uuid,
    pub authority_code: String,
    pub canonical_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CoastalFacilityRecord {
    pub uid: Uuid,
    pub authority_uid: Uuid,
    pub un_locode: String,
    pub vhf_channels: Vec<u8>,
    pub mrcc_ref: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BerthRecord {
    pub uid: Uuid,
    pub facility_uid: Uuid,
    pub berth_code: String,
    pub max_loa_m: f64,
    pub max_beam_m: f64,
    pub max_draft_m: f64,
    pub depth_m: f64,
    pub bollard_pull_t: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VesselMasterRecord {
    pub uid: Uuid,
    pub imo: u32,
    pub mmsi: u32,
    pub callsign: String,
    pub iacs_class: IacsClassCode,
    pub loa_m: f64,
    pub beam_m: f64,
    pub draft_m: f64,
    pub pax_capacity: u32,
    pub car_capacity: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VoyageLegRecord {
    pub uid: Uuid,
    pub vessel_uid: Uuid,
    pub origin_berth_uid: Uuid,
    pub dest_berth_uid: Uuid,
    pub origin_unlocode: String,
    pub dest_unlocode: String,
    pub etd_epoch_ms: i64,
    pub eta_epoch_ms: i64,
    pub effective_ukc_m: f64,
    pub manifest_sha256: String,
}

/// Strict Global-First Ontology Registry enforcing `Jurisdiction -> PortAuthority -> CoastalFacility -> Berth -> Vessel -> VoyageLeg`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct MaritimeOntologyRegistry {
    pub jurisdictions: BTreeMap<Uuid, JurisdictionRecord>,
    pub authorities: BTreeMap<Uuid, PortAuthorityRecord>,
    pub facilities: BTreeMap<Uuid, CoastalFacilityRecord>,
    pub berths: BTreeMap<Uuid, BerthRecord>,
    pub vessels: BTreeMap<Uuid, VesselMasterRecord>,
    pub voyage_legs: BTreeMap<Uuid, VoyageLegRecord>,
}

impl MaritimeOntologyRegistry {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register_jurisdiction(
        &mut self,
        iso3166_alpha2: &str,
        iana_timezone: impl Into<String>,
        public_holidays_iso: Vec<String>,
    ) -> Result<Uuid, OntologyError> {
        let _ = validate_iso3166_alpha2(iso3166_alpha2)?;
        let uid = canonical_caelus_uid("jurisdiction", iso3166_alpha2);
        let _ = self.jurisdictions.insert(
            uid,
            JurisdictionRecord {
                uid,
                iso3166_alpha2: iso3166_alpha2.to_string(),
                iana_timezone: iana_timezone.into(),
                public_holidays_iso,
            },
        );
        Ok(uid)
    }

    pub fn register_port_authority(
        &mut self,
        jurisdiction_uid: Uuid,
        authority_code: &str,
        canonical_name: impl Into<String>,
    ) -> Result<Uuid, OntologyError> {
        if !self.jurisdictions.contains_key(&jurisdiction_uid) {
            return Err(OntologyError::MissingParentJurisdiction);
        }
        let uid = canonical_caelus_uid("port_authority", authority_code);
        let _ = self.authorities.insert(
            uid,
            PortAuthorityRecord {
                uid,
                jurisdiction_uid,
                authority_code: authority_code.trim().to_ascii_uppercase(),
                canonical_name: canonical_name.into(),
            },
        );
        Ok(uid)
    }

    pub fn register_coastal_facility(
        &mut self,
        authority_uid: Uuid,
        un_locode: &str,
        vhf_channels: Vec<u8>,
        mrcc_ref: impl Into<String>,
    ) -> Result<Uuid, OntologyError> {
        if !self.authorities.contains_key(&authority_uid) {
            return Err(OntologyError::MissingParentAuthority);
        }
        let _ = validate_unlocode(un_locode)?;
        let uid = canonical_caelus_uid("coastal_facility", un_locode);
        let _ = self.facilities.insert(
            uid,
            CoastalFacilityRecord {
                uid,
                authority_uid,
                un_locode: un_locode.to_string(),
                vhf_channels,
                mrcc_ref: mrcc_ref.into(),
            },
        );
        Ok(uid)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn register_berth(
        &mut self,
        facility_uid: Uuid,
        berth_code: &str,
        max_loa_m: f64,
        max_beam_m: f64,
        max_draft_m: f64,
        depth_m: f64,
        bollard_pull_t: f64,
    ) -> Result<Uuid, OntologyError> {
        if !self.facilities.contains_key(&facility_uid) {
            return Err(OntologyError::MissingParentFacility);
        }
        let dims_valid = [max_loa_m, max_beam_m, max_draft_m, depth_m, bollard_pull_t]
            .iter()
            .all(|v| v.is_finite() && *v > 0.0)
            && max_draft_m <= depth_m;
        if !dims_valid {
            return Err(OntologyError::InvalidDimensionBounds);
        }
        let uid = canonical_caelus_uid("berth", &format!("{facility_uid}:{berth_code}"));
        let _ = self.berths.insert(
            uid,
            BerthRecord {
                uid,
                facility_uid,
                berth_code: berth_code.trim().to_ascii_uppercase(),
                max_loa_m,
                max_beam_m,
                max_draft_m,
                depth_m,
                bollard_pull_t,
            },
        );
        Ok(uid)
    }

    pub fn register_vessel(&mut self, record: VesselMasterRecord) -> Result<Uuid, OntologyError> {
        let _ = validate_imo_number(record.imo)
            .map_err(|_| OntologyError::InvalidImoCheckDigit(record.imo))?;
        let _ = validate_mmsi_mid(record.mmsi)?;
        let dims_ok = [record.loa_m, record.beam_m, record.draft_m]
            .iter()
            .all(|v| v.is_finite() && *v > 0.0);
        if !dims_ok {
            return Err(OntologyError::InvalidDimensionBounds);
        }
        let uid = record.uid;
        let _ = self.vessels.insert(uid, record);
        Ok(uid)
    }

    pub fn register_voyage_leg(&mut self, leg: VoyageLegRecord) -> Result<Uuid, OntologyError> {
        if !self.vessels.contains_key(&leg.vessel_uid)
            || !self.berths.contains_key(&leg.origin_berth_uid)
            || !self.berths.contains_key(&leg.dest_berth_uid)
        {
            return Err(OntologyError::MissingParentBerthOrVessel);
        }
        let _ = validate_unlocode(&leg.origin_unlocode)?;
        let _ = validate_unlocode(&leg.dest_unlocode)?;
        if leg.eta_epoch_ms <= leg.etd_epoch_ms || !leg.effective_ukc_m.is_finite() {
            return Err(OntologyError::InvalidVoyageWindow);
        }
        let valid_sha = leg.manifest_sha256.len() == 64
            && leg
                .manifest_sha256
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
        if !valid_sha {
            return Err(OntologyError::InvalidManifestHash);
        }
        let uid = leg.uid;
        let _ = self.voyage_legs.insert(uid, leg);
        Ok(uid)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strict_ontology_hierarchy_and_code_validators_enforce_maritime_rules(
    ) -> Result<(), OntologyError> {
        assert!(validate_unlocode("TRIZM").is_ok());
        assert!(validate_unlocode("GRPIR").is_ok());
        assert!(validate_unlocode("tr123").is_err());
        assert!(validate_unlocode("TR001").is_err()); // '0' and '1' disallowed in UN/LOCODE suffix

        let mut reg = MaritimeOntologyRegistry::new();
        let j_tr = reg.register_jurisdiction("TR", "Europe/Istanbul", vec![])?;
        let pa_izm = reg.register_port_authority(j_tr, "TR-IZM-PA", "Izmir Port Authority")?;
        let fac_izm =
            reg.register_coastal_facility(pa_izm, "TRIZM", vec![12, 16], "MRCC-ANKARA")?;
        let b1 = reg.register_berth(fac_izm, "PIER-A1", 240.0, 36.0, 10.5, 12.0, 80.0)?;
        let b2 = reg.register_berth(fac_izm, "PIER-A2", 240.0, 36.0, 10.5, 12.0, 80.0)?;

        let v_uid = canonical_caelus_uid("vessel", "IMO:9552070");
        let _ = reg.register_vessel(VesselMasterRecord {
            uid: v_uid,
            imo: 9552070,
            mmsi: 271000500,
            callsign: "TCA1234".to_string(),
            iacs_class: IacsClassCode::parse_code("DNV")?,
            loa_m: 185.0,
            beam_m: 28.0,
            draft_m: 6.4,
            pax_capacity: 600,
            car_capacity: 140,
        })?;

        let leg_uid = canonical_caelus_uid("voyage_leg", "LEG-001");
        let _ = reg.register_voyage_leg(VoyageLegRecord {
            uid: leg_uid,
            vessel_uid: v_uid,
            origin_berth_uid: b1,
            dest_berth_uid: b2,
            origin_unlocode: "TRIZM".to_string(),
            dest_unlocode: "TRIZM".to_string(),
            etd_epoch_ms: 1_796_000_000_000,
            eta_epoch_ms: 1_796_014_400_000,
            effective_ukc_m: 4.8,
            manifest_sha256: "a".repeat(64),
        })?;

        assert_eq!(reg.voyage_legs.len(), 1);
        Ok(())
    }
}
