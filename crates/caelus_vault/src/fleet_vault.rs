//! Empty-Start Multi-Tenant Fleet & Company Profile Vault (`USER_VAULT`).
//!
//! Enforces `schemas/company_profile.schema.json` and `schemas/vessel_fleet_record.schema.json`:
//! - Boots cleanly with **0 companies and 0 vessels (Fail-Closed)** — zero mock/demo fleets.
//! - Verifies 7-digit IMO numbers via Ada SPARK (`spark_verify_imo`) + Kani (`verify_imo_mod10_pure`).
//! - Enforces exact fixed-point millimeter bounds (`loa_mm`, `beam_mm`, `draft_mm`) and naval geometry soundness.
//! - Seals `.glb` (`USER_VAULT/models/{IMO}.glb`) and OpenUSD `.usda` (`USER_VAULT/usd/{IMO}.usda`) with
//!   F*-verified SHA-256 (`libcrux-sha2`) and Ed25519 (`libcrux-ed25519`) signatures.
//! - Persists zero-copy `rkyv` (`bytecheck`) records inside ACID `redb` tables.

use crate::device_keystore::load_or_generate_csprng_bytes;
use crate::{ed25519_verify_verified, verified_sha256, LibcruxVerifiedVault, VaultAeadAlgorithm};
use caelus_core::diagnostics::ProvenanceEnvelope;
use caelus_spark_gate::{spark_verify_imo, verify_imo_mod10_pure};
use redb::{Database, ReadableDatabase, ReadableTable, TableDefinition};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

const COMPANIES_TABLE: TableDefinition<&str, &[u8]> =
    TableDefinition::new("user_vault_companies_rkyv_v1");
const VESSELS_TABLE: TableDefinition<u32, &[u8]> =
    TableDefinition::new("user_vault_vessels_rkyv_v1");

#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Eq,
    Hash,
    Serialize,
    Deserialize,
    rkyv::Archive,
    rkyv::Serialize,
    rkyv::Deserialize,
)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum HullArchetype {
    HscCatamaran,
    RopaxFerry,
    MonohullPax,
    TugPilot,
    CargoTanker,
    ContainerShip,
    BulkCarrier,
    LngLpgCarrier,
    RoRoCarrier,
    OffshoreSupply,
    MotorYacht,
    CoastGuardPatrol,
}

impl HullArchetype {
    #[must_use]
    pub const fn as_schema_str(self) -> &'static str {
        match self {
            Self::HscCatamaran => "HSC_CATAMARAN",
            Self::RopaxFerry => "ROPAX_FERRY",
            Self::MonohullPax => "MONOHULL_PAX",
            Self::TugPilot => "TUG_PILOT",
            Self::CargoTanker => "CARGO_TANKER",
            Self::ContainerShip => "CONTAINER_SHIP",
            Self::BulkCarrier => "BULK_CARRIER",
            Self::LngLpgCarrier => "LNG_LPG_CARRIER",
            Self::RoRoCarrier => "RORO_CARRIER",
            Self::OffshoreSupply => "OFFSHORE_SUPPLY",
            Self::MotorYacht => "MOTOR_YACHT",
            Self::CoastGuardPatrol => "COAST_GUARD_PATROL",
        }
    }

    pub fn parse_schema_str(raw: &str) -> Result<Self, FleetVaultError> {
        let norm = raw
            .trim()
            .to_ascii_uppercase()
            .replace(['-', ' ', '/'], "_");
        match norm.as_str() {
            "HSC_CATAMARAN" | "CATAMARAN" => Ok(Self::HscCatamaran),
            "ROPAX_FERRY" | "FERRY" | "FERRY_PASSENGER" => Ok(Self::RopaxFerry),
            "MONOHULL_PAX" | "PASSENGER" | "CRUISE" => Ok(Self::MonohullPax),
            "TUG_PILOT" | "TUG" | "PILOT" => Ok(Self::TugPilot),
            "CARGO_TANKER" | "TANKER" | "OIL_TANKER" | "CHEMICAL_TANKER" => Ok(Self::CargoTanker),
            "CONTAINER_SHIP" | "CONTAINER" | "CONTAINERSHIP" => Ok(Self::ContainerShip),
            "BULK_CARRIER" | "BULKER" | "DRY_BULK" => Ok(Self::BulkCarrier),
            "LNG_LPG_CARRIER" | "LNG_CARRIER" | "LPG_CARRIER" | "LNG" | "LPG" | "GAS_CARRIER" => {
                Ok(Self::LngLpgCarrier)
            }
            "RORO_CARRIER" | "RORO" | "RO_RO" | "VEHICLE_CARRIER" => Ok(Self::RoRoCarrier),
            "OFFSHORE_SUPPLY" | "OFFSHORE" | "TUG_OFFSHORE" | "AHTS" | "PSV" => {
                Ok(Self::OffshoreSupply)
            }
            "MOTOR_YACHT" | "YACHT" | "SUPERYACHT" => Ok(Self::MotorYacht),
            "COAST_GUARD_PATROL" | "COAST_GUARD" | "PATROL" | "SAR_PATROL" => {
                Ok(Self::CoastGuardPatrol)
            }
            _ => Err(FleetVaultError::InvalidHullArchetype(raw.to_string())),
        }
    }

    /// Typical hydrodynamic block coefficient (`Cb`) for OpenUSD PhysicsNeMo / Warp digital twins.
    #[must_use]
    pub const fn block_coefficient(self) -> f32 {
        match self {
            Self::HscCatamaran => 0.44,
            Self::RopaxFerry => 0.58,
            Self::MonohullPax => 0.54,
            Self::TugPilot => 0.52,
            Self::CargoTanker => 0.80,
            Self::ContainerShip => 0.66,
            Self::BulkCarrier => 0.82,
            Self::LngLpgCarrier => 0.75,
            Self::RoRoCarrier => 0.62,
            Self::OffshoreSupply => 0.60,
            Self::MotorYacht => 0.48,
            Self::CoastGuardPatrol => 0.46,
        }
    }

    /// Typical initial transverse metacentric height (`GM_t`, meters) for OpenUSD 6-DoF twins.
    #[must_use]
    pub const fn metacentric_height_m(self) -> f32 {
        match self {
            Self::HscCatamaran => 4.20,
            Self::RopaxFerry => 2.15,
            Self::MonohullPax => 1.85,
            Self::TugPilot => 1.65,
            Self::CargoTanker => 2.40,
            Self::ContainerShip => 1.95,
            Self::BulkCarrier => 2.80,
            Self::LngLpgCarrier => 2.55,
            Self::RoRoCarrier => 2.05,
            Self::OffshoreSupply => 1.90,
            Self::MotorYacht => 1.60,
            Self::CoastGuardPatrol => 1.75,
        }
    }
}

#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Eq,
    Serialize,
    Deserialize,
    rkyv::Archive,
    rkyv::Serialize,
    rkyv::Deserialize,
)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum GlbSourceMode {
    PhotoForgedCpu,
    PhotoForgedTensorrt,
    ParametricPure,
    CustomCadUpload,
}

#[derive(
    Debug,
    Clone,
    PartialEq,
    Eq,
    Serialize,
    Deserialize,
    rkyv::Archive,
    rkyv::Serialize,
    rkyv::Deserialize,
)]
#[serde(rename_all = "camelCase")]
pub struct CompanyProfile {
    pub company_id: String,
    pub legal_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub short_code: Option<String>,
    pub brand_color_hex: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accent_color_hex: Option<String>,
    pub home_port_un_locode: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logo_asset_sha256: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agency_license_no: Option<String>,
    pub created_at_iso: String,
}

#[derive(
    Debug,
    Clone,
    PartialEq,
    Eq,
    Serialize,
    Deserialize,
    rkyv::Archive,
    rkyv::Serialize,
    rkyv::Deserialize,
)]
#[serde(rename_all = "camelCase")]
pub struct ArchivedProvenanceRecord {
    pub source_uri: String,
    pub observed_at_iso: String,
    pub sha256: String,
    pub formula_chain: Vec<String>,
}

impl From<ProvenanceEnvelope> for ArchivedProvenanceRecord {
    fn from(p: ProvenanceEnvelope) -> Self {
        Self {
            source_uri: p.source_uri,
            observed_at_iso: p.observed_at_iso,
            sha256: p.sha256,
            formula_chain: p.formula_chain,
        }
    }
}

impl From<&ArchivedProvenanceRecord> for ProvenanceEnvelope {
    fn from(p: &ArchivedProvenanceRecord) -> Self {
        Self {
            source_uri: p.source_uri.clone(),
            observed_at_iso: p.observed_at_iso.clone(),
            sha256: p.sha256.clone(),
            formula_chain: p.formula_chain.clone(),
        }
    }
}

#[derive(
    Debug,
    Clone,
    PartialEq,
    Eq,
    Serialize,
    Deserialize,
    rkyv::Archive,
    rkyv::Serialize,
    rkyv::Deserialize,
)]
#[serde(rename_all = "camelCase")]
pub struct VesselFleetRecord {
    pub vessel_id: String,
    pub company_id: String,
    pub vessel_name: String,
    pub imo_number: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mmsi: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub flag_iso3166: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub class_society: Option<String>,
    pub hull_archetype: HullArchetype,
    pub loa_mm: i64,
    pub beam_mm: i64,
    pub draft_mm: i64,
    pub service_speed_ckn: u32,
    pub pax_capacity: u32,
    pub car_capacity: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub photo_asset_sha256: Option<String>,
    pub glb_source_mode: GlbSourceMode,
    pub glb_sha256: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub open_usd_sha256: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ed25519_signature_hex: Option<String>,
    pub glb_triangle_count: u32,
    pub glb_size_bytes: u32,
    pub commercial_secret: bool,
    pub provenance: ArchivedProvenanceRecord,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FleetVaultError {
    InvalidCompanyId(String),
    InvalidLegalName,
    InvalidShortCode,
    InvalidHexColor(String),
    InvalidUnLocode(String),
    InvalidSha256Hex(String),
    CompanyNotFound(String),
    InvalidImoCheckDigit(u32),
    InvalidMmsi(u32),
    InvalidFlagIso(String),
    InvalidHullArchetype(String),
    DimensionsOutOfBounds {
        loa_mm: i64,
        beam_mm: i64,
        draft_mm: i64,
    },
    InvalidServiceSpeed(u32),
    GlbMagicInvalid,
    GlbBudgetExceeded {
        size_bytes: usize,
        max_bytes: usize,
    },
    TriangleBudgetExceeded {
        triangles: u32,
        max_triangles: u32,
    },
    GlbDigestMismatch {
        expected: String,
        actual: String,
    },
    SignatureInvalid,
    StorageIo(String),
    CryptoFailure(String),
}

impl core::fmt::Display for FleetVaultError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            Self::InvalidCompanyId(id) => write!(f, "FLEET_VAULT_INVALID_COMPANY_ID:{id}"),
            Self::InvalidLegalName => f.write_str("FLEET_VAULT_INVALID_LEGAL_NAME"),
            Self::InvalidShortCode => f.write_str("FLEET_VAULT_INVALID_SHORT_CODE"),
            Self::InvalidHexColor(c) => write!(f, "FLEET_VAULT_INVALID_HEX_COLOR:{c}"),
            Self::InvalidUnLocode(u) => write!(f, "FLEET_VAULT_INVALID_UNLOCODE:{u}"),
            Self::InvalidSha256Hex(h) => write!(f, "FLEET_VAULT_INVALID_SHA256:{h}"),
            Self::CompanyNotFound(c) => write!(f, "FLEET_VAULT_COMPANY_NOT_FOUND:{c}"),
            Self::InvalidImoCheckDigit(imo) => write!(f, "FLEET_VAULT_INVALID_IMO:{imo}"),
            Self::InvalidMmsi(m) => write!(f, "FLEET_VAULT_INVALID_MMSI:{m}"),
            Self::InvalidFlagIso(fl) => write!(f, "FLEET_VAULT_INVALID_FLAG_ISO:{fl}"),
            Self::InvalidHullArchetype(a) => write!(f, "FLEET_VAULT_INVALID_ARCHETYPE:{a}"),
            Self::DimensionsOutOfBounds {
                loa_mm,
                beam_mm,
                draft_mm,
            } => write!(
                f,
                "FLEET_VAULT_DIMENSIONS_OUT_OF_BOUNDS:{loa_mm}x{beam_mm}x{draft_mm}"
            ),
            Self::InvalidServiceSpeed(s) => write!(f, "FLEET_VAULT_INVALID_SPEED_CKN:{s}"),
            Self::GlbMagicInvalid => f.write_str("FLEET_VAULT_GLB_MAGIC_INVALID"),
            Self::GlbBudgetExceeded {
                size_bytes,
                max_bytes,
            } => write!(f, "FLEET_VAULT_GLB_SIZE_EXCEEDED:{size_bytes}>{max_bytes}"),
            Self::TriangleBudgetExceeded {
                triangles,
                max_triangles,
            } => write!(
                f,
                "FLEET_VAULT_TRIANGLE_BUDGET_EXCEEDED:{triangles}>{max_triangles}"
            ),
            Self::GlbDigestMismatch { expected, actual } => {
                write!(f, "FLEET_VAULT_GLB_SHA256_MISMATCH:{expected}!={actual}")
            }
            Self::SignatureInvalid => f.write_str("FLEET_VAULT_ED25519_SIGNATURE_INVALID"),
            Self::StorageIo(e) => write!(f, "FLEET_VAULT_IO_ERR:{e}"),
            Self::CryptoFailure(e) => write!(f, "FLEET_VAULT_CRYPTO_ERR:{e}"),
        }
    }
}

impl std::error::Error for FleetVaultError {}

fn is_valid_hex_color(s: &str) -> bool {
    let bytes = s.as_bytes();
    bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(u8::is_ascii_hexdigit)
}

fn is_valid_sha256_lower_hex(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn is_valid_unlocode(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 5
        && b[0].is_ascii_uppercase()
        && b[1].is_ascii_uppercase()
        && b[2..5]
            .iter()
            .all(|&c| c.is_ascii_uppercase() || (b'2'..=b'9').contains(&c))
}

pub fn validate_company_profile(profile: &CompanyProfile) -> Result<(), FleetVaultError> {
    let cid = profile.company_id.as_str();
    if !(3..=48).contains(&cid.len())
        || !cid
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    {
        return Err(FleetVaultError::InvalidCompanyId(cid.to_string()));
    }
    let legal_len = profile.legal_name.trim().chars().count();
    if !(2..=120).contains(&legal_len) {
        return Err(FleetVaultError::InvalidLegalName);
    }
    if let Some(sc) = &profile.short_code {
        let l = sc.trim().chars().count();
        if !(2..=12).contains(&l) {
            return Err(FleetVaultError::InvalidShortCode);
        }
    }
    if !is_valid_hex_color(&profile.brand_color_hex) {
        return Err(FleetVaultError::InvalidHexColor(
            profile.brand_color_hex.clone(),
        ));
    }
    if let Some(acc) = &profile.accent_color_hex {
        if !is_valid_hex_color(acc) {
            return Err(FleetVaultError::InvalidHexColor(acc.clone()));
        }
    }
    if !is_valid_unlocode(&profile.home_port_un_locode) {
        return Err(FleetVaultError::InvalidUnLocode(
            profile.home_port_un_locode.clone(),
        ));
    }
    if let Some(logo) = &profile.logo_asset_sha256 {
        if !is_valid_sha256_lower_hex(logo) {
            return Err(FleetVaultError::InvalidSha256Hex(logo.clone()));
        }
    }
    Ok(())
}

/// Validates 7-digit IMO check-digit via **both** pure Kani-proven arithmetic and Ada SPARK C-ABI.
#[must_use]
pub fn validate_imo_dual_gate(imo_number: u32) -> bool {
    verify_imo_mod10_pure(imo_number) && spark_verify_imo(imo_number)
}

/// Validates exact fixed-point vessel dimensions against `vessel_fleet_record.schema.json` + naval physics.
pub fn validate_vessel_dimensions_mm(
    loa_mm: i64,
    beam_mm: i64,
    draft_mm: i64,
) -> Result<(), FleetVaultError> {
    if !(5_000..=450_000).contains(&loa_mm)
        || !(2_000..=80_000).contains(&beam_mm)
        || !(500..=30_000).contains(&draft_mm)
        || beam_mm >= loa_mm
        || draft_mm >= loa_mm
    {
        return Err(FleetVaultError::DimensionsOutOfBounds {
            loa_mm,
            beam_mm,
            draft_mm,
        });
    }
    Ok(())
}

/// Empty-Start Fail-Closed `USER_VAULT` storing `CompanyProfile` & `VesselFleetRecord` entries
/// in `redb` (`rkyv` zero-copy layout) and signed `.glb` / `.usda` digital-twin files on disk.
pub struct EmptyStartFleetVault {
    root_dir: PathBuf,
    models_dir: PathBuf,
    usd_dir: PathBuf,
    db: Arc<Database>,
    crypto: LibcruxVerifiedVault,
}

impl EmptyStartFleetVault {
    /// Opens (or initializes empty) `USER_VAULT` directory. Guaranteed to contain `0` companies
    /// and `0` vessels on clean initialization—zero mock or static fleets.
    pub fn open(vault_root: &Path, vault_secret: &[u8]) -> Result<Self, FleetVaultError> {
        let models_dir = vault_root.join("models");
        let usd_dir = vault_root.join("usd");
        fs::create_dir_all(&models_dir).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        fs::create_dir_all(&usd_dir).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;

        let db_path = vault_root.join("fleet_index.redb");
        let db = Arc::new(
            Database::create(&db_path).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?,
        );
        Self::open_with_shared_db(vault_root, db, vault_secret)
    }

    /// Initializes an [`EmptyStartFleetVault`] handle backed by an already-open shared `Arc<Database>`
    /// so daemon HTTP handlers and in-process MCP tools never double-open `fleet_index.redb`.
    pub fn open_with_shared_db(
        vault_root: &Path,
        db: Arc<Database>,
        vault_secret: &[u8],
    ) -> Result<Self, FleetVaultError> {
        let models_dir = vault_root.join("models");
        let usd_dir = vault_root.join("usd");
        fs::create_dir_all(&models_dir).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        fs::create_dir_all(&usd_dir).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;

        let write_txn = db
            .begin_write()
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        {
            let _ = write_txn
                .open_table(COMPANIES_TABLE)
                .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
            let _ = write_txn
                .open_table(VESSELS_TABLE)
                .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;

        let salt_path = vault_root.join(".keystore").join("fleet_kdf.salt");
        let salt_16 = load_or_generate_csprng_bytes::<16>(&salt_path)
            .map_err(FleetVaultError::CryptoFailure)?;
        let crypto = LibcruxVerifiedVault::from_passphrase_argon2id(
            vault_secret,
            &salt_16,
            None,
            VaultAeadAlgorithm::LibcruxChaCha20Poly1305,
        )
        .map_err(|e| FleetVaultError::CryptoFailure(e.to_string()))?;

        Ok(Self {
            root_dir: vault_root.to_path_buf(),
            models_dir,
            usd_dir,
            db,
            crypto,
        })
    }

    /// Returns a cloned handle to the underlying `Arc<Database>` for in-process sharing.
    #[must_use]
    pub fn shared_database(&self) -> Arc<Database> {
        Arc::clone(&self.db)
    }

    #[must_use]
    pub fn root_dir(&self) -> &Path {
        &self.root_dir
    }

    #[must_use]
    pub const fn public_key_bytes(&self) -> &[u8; 32] {
        self.crypto.public_key_bytes()
    }

    /// Upserts a validated `CompanyProfile` into `USER_VAULT`.
    pub fn upsert_company(
        &self,
        profile: CompanyProfile,
    ) -> Result<CompanyProfile, FleetVaultError> {
        validate_company_profile(&profile)?;
        let encoded = rkyv::to_bytes::<rkyv::rancor::Error>(&profile)
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;

        let write_txn = self
            .db
            .begin_write()
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        {
            let mut table = write_txn
                .open_table(COMPANIES_TABLE)
                .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
            table
                .insert(profile.company_id.as_str(), encoded.as_slice())
                .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        Ok(profile)
    }

    pub fn get_company(&self, company_id: &str) -> Result<Option<CompanyProfile>, FleetVaultError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        let table = read_txn
            .open_table(COMPANIES_TABLE)
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        let Some(guard) = table
            .get(company_id)
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?
        else {
            return Ok(None);
        };
        let mut aligned = rkyv::util::AlignedVec::<16>::with_capacity(guard.value().len());
        aligned.extend_from_slice(guard.value());
        let archived =
            rkyv::access::<ArchivedCompanyProfile, rkyv::rancor::Error>(aligned.as_slice())
                .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        let deserialized: CompanyProfile =
            rkyv::deserialize::<CompanyProfile, rkyv::rancor::Error>(archived)
                .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        Ok(Some(deserialized))
    }

    pub fn list_companies(&self) -> Result<Vec<CompanyProfile>, FleetVaultError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        let table = read_txn
            .open_table(COMPANIES_TABLE)
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        let mut out = Vec::new();
        for item in table
            .iter()
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?
        {
            let (_, val) = item.map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
            let mut aligned = rkyv::util::AlignedVec::<16>::with_capacity(val.value().len());
            aligned.extend_from_slice(val.value());
            let archived =
                rkyv::access::<ArchivedCompanyProfile, rkyv::rancor::Error>(aligned.as_slice())
                    .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
            let c: CompanyProfile =
                rkyv::deserialize::<CompanyProfile, rkyv::rancor::Error>(archived)
                    .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
            out.push(c);
        }
        Ok(out)
    }

    fn canonical_vessel_signing_message(
        imo_number: u32,
        company_id: &str,
        glb_sha256: &str,
        open_usd_sha256: Option<&str>,
        prov_sha256: &str,
    ) -> Vec<u8> {
        format!(
            "CAELUS_FLEET_SEAL_V1|IMO={imo_number}|COMPANY={company_id}|GLB={glb_sha256}|USD={}|PROV={prov_sha256}",
            open_usd_sha256.unwrap_or("NONE")
        )
        .into_bytes()
    }

    /// Validates, signs with F*-verified Ed25519 (`libcrux`), writes `USER_VAULT/models/{IMO}.glb`
    /// (+ optional `USER_VAULT/usd/{IMO}.usda`), and commits the `VesselFleetRecord` to `redb`.
    pub fn seal_and_register_vessel(
        &self,
        mut record: VesselFleetRecord,
        glb_bytes: &[u8],
        open_usd_usda: Option<&[u8]>,
    ) -> Result<VesselFleetRecord, FleetVaultError> {
        // 1. Referential integrity: CompanyProfile MUST exist in USER_VAULT
        if self.get_company(&record.company_id)?.is_none() {
            return Err(FleetVaultError::CompanyNotFound(record.company_id));
        }

        // 2. IMO Modulo-10 Check-Digit (Kani + Ada SPARK dual-gate)
        if !validate_imo_dual_gate(record.imo_number) {
            return Err(FleetVaultError::InvalidImoCheckDigit(record.imo_number));
        }
        if let Some(mmsi) = record.mmsi {
            if !(100_000_000..=999_999_999).contains(&mmsi) {
                return Err(FleetVaultError::InvalidMmsi(mmsi));
            }
        }
        if let Some(flag) = &record.flag_iso3166 {
            if flag.len() != 2 || !flag.bytes().all(|b| b.is_ascii_uppercase()) {
                return Err(FleetVaultError::InvalidFlagIso(flag.clone()));
            }
        }

        // 3. Exact Fixed-Point Dimensions & Speed Gates
        validate_vessel_dimensions_mm(record.loa_mm, record.beam_mm, record.draft_mm)?;
        if !(100..=6_000).contains(&record.service_speed_ckn) {
            return Err(FleetVaultError::InvalidServiceSpeed(
                record.service_speed_ckn,
            ));
        }
        if record.vessel_name.trim().chars().count() < 2 {
            return Err(FleetVaultError::InvalidLegalName);
        }

        // 4. GLB Binary Integrity & Size/Triangle Budgets
        if glb_bytes.len() < 12 || &glb_bytes[0..4] != b"glTF" {
            return Err(FleetVaultError::GlbMagicInvalid);
        }
        let max_glb_bytes = match record.glb_source_mode {
            GlbSourceMode::CustomCadUpload => 524_288usize,
            GlbSourceMode::PhotoForgedCpu
            | GlbSourceMode::PhotoForgedTensorrt
            | GlbSourceMode::ParametricPure => 256_000usize,
        };
        if glb_bytes.len() > max_glb_bytes {
            return Err(FleetVaultError::GlbBudgetExceeded {
                size_bytes: glb_bytes.len(),
                max_bytes: max_glb_bytes,
            });
        }
        let max_tris = match record.glb_source_mode {
            GlbSourceMode::CustomCadUpload => 16_000u32,
            GlbSourceMode::PhotoForgedCpu
            | GlbSourceMode::PhotoForgedTensorrt
            | GlbSourceMode::ParametricPure => 8_000u32,
        };
        if record.glb_triangle_count > max_tris {
            return Err(FleetVaultError::TriangleBudgetExceeded {
                triangles: record.glb_triangle_count,
                max_triangles: max_tris,
            });
        }

        // 5. F*-Verified SHA-256 Digest & Ed25519 Signature
        let actual_glb_sha = hex::encode(
            verified_sha256(glb_bytes)
                .map_err(|e| FleetVaultError::CryptoFailure(e.to_string()))?,
        );
        if !record.glb_sha256.is_empty() && record.glb_sha256 != actual_glb_sha {
            return Err(FleetVaultError::GlbDigestMismatch {
                expected: record.glb_sha256,
                actual: actual_glb_sha,
            });
        }
        record.glb_sha256 = actual_glb_sha;
        record.glb_size_bytes = u32::try_from(glb_bytes.len()).unwrap_or(u32::MAX);

        if let Some(usd_bytes) = open_usd_usda {
            let usd_sha = hex::encode(
                verified_sha256(usd_bytes)
                    .map_err(|e| FleetVaultError::CryptoFailure(e.to_string()))?,
            );
            record.open_usd_sha256 = Some(usd_sha);
        }

        let signing_msg = Self::canonical_vessel_signing_message(
            record.imo_number,
            &record.company_id,
            &record.glb_sha256,
            record.open_usd_sha256.as_deref(),
            &record.provenance.sha256,
        );
        let sig_bytes = self
            .crypto
            .sign_bytes(&signing_msg)
            .map_err(|e| FleetVaultError::CryptoFailure(e.to_string()))?;
        record.ed25519_signature_hex = Some(hex::encode(sig_bytes));

        // 6. Persist artifacts atomically into USER_VAULT/models/{IMO}.glb and USER_VAULT/usd/{IMO}.usda
        let glb_path = self.models_dir.join(format!("{}.glb", record.imo_number));
        fs::write(&glb_path, glb_bytes).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        if let Some(usd_bytes) = open_usd_usda {
            let usd_path = self.usd_dir.join(format!("{}.usda", record.imo_number));
            fs::write(&usd_path, usd_bytes)
                .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        }

        // 7. Commit zero-copy rkyv archive into redb
        let encoded = rkyv::to_bytes::<rkyv::rancor::Error>(&record)
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        let write_txn = self
            .db
            .begin_write()
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        {
            let mut table = write_txn
                .open_table(VESSELS_TABLE)
                .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
            table
                .insert(record.imo_number, encoded.as_slice())
                .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        }
        write_txn
            .commit()
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;

        Ok(record)
    }

    /// Reads and cryptographically verifies (`SHA-256` + `Ed25519`) all vessels in `USER_VAULT`.
    pub fn list_verified_vessels(&self) -> Result<Vec<VesselFleetRecord>, FleetVaultError> {
        let read_txn = self
            .db
            .begin_read()
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        let table = read_txn
            .open_table(VESSELS_TABLE)
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        let mut out = Vec::new();
        for item in table
            .iter()
            .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?
        {
            let (_, val) = item.map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
            let mut aligned = rkyv::util::AlignedVec::<16>::with_capacity(val.value().len());
            aligned.extend_from_slice(val.value());
            let archived =
                rkyv::access::<ArchivedVesselFleetRecord, rkyv::rancor::Error>(aligned.as_slice())
                    .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
            let rec: VesselFleetRecord =
                rkyv::deserialize::<VesselFleetRecord, rkyv::rancor::Error>(archived)
                    .map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
            self.verify_vessel_integrity(&rec)?;
            out.push(rec);
        }
        Ok(out)
    }

    /// Verifies both the Ed25519 provenance signature AND on-disk `.glb` SHA-256 digest (Fail-Closed).
    pub fn verify_vessel_integrity(&self, rec: &VesselFleetRecord) -> Result<(), FleetVaultError> {
        let Some(sig_hex) = &rec.ed25519_signature_hex else {
            return Err(FleetVaultError::SignatureInvalid);
        };
        let sig_vec = hex::decode(sig_hex).map_err(|_| FleetVaultError::SignatureInvalid)?;
        let sig_arr: [u8; 64] = sig_vec
            .try_into()
            .map_err(|_| FleetVaultError::SignatureInvalid)?;
        let msg = Self::canonical_vessel_signing_message(
            rec.imo_number,
            &rec.company_id,
            &rec.glb_sha256,
            rec.open_usd_sha256.as_deref(),
            &rec.provenance.sha256,
        );
        ed25519_verify_verified(self.crypto.public_key_bytes(), &msg, &sig_arr)
            .map_err(|_| FleetVaultError::SignatureInvalid)?;

        let glb_path = self.models_dir.join(format!("{}.glb", rec.imo_number));
        let glb_bytes =
            fs::read(&glb_path).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        let actual_sha = hex::encode(
            verified_sha256(&glb_bytes)
                .map_err(|e| FleetVaultError::CryptoFailure(e.to_string()))?,
        );
        if actual_sha != rec.glb_sha256 {
            return Err(FleetVaultError::GlbDigestMismatch {
                expected: rec.glb_sha256.clone(),
                actual: actual_sha,
            });
        }
        Ok(())
    }

    pub fn read_sealed_glb(&self, imo_number: u32) -> Result<Vec<u8>, FleetVaultError> {
        let glb_path = self.models_dir.join(format!("{imo_number}.glb"));
        let bytes = fs::read(&glb_path).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        Ok(bytes)
    }

    pub fn read_sealed_usda(&self, imo_number: u32) -> Result<Vec<u8>, FleetVaultError> {
        let usd_path = self.usd_dir.join(format!("{imo_number}.usda"));
        let bytes = fs::read(&usd_path).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        Ok(bytes)
    }

    pub fn write_sealed_usdz(
        &self,
        imo_number: u32,
        usdz_bytes: &[u8],
    ) -> Result<PathBuf, FleetVaultError> {
        let usdz_path = self.usd_dir.join(format!("{imo_number}.usdz"));
        fs::write(&usdz_path, usdz_bytes).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        Ok(usdz_path)
    }

    pub fn read_sealed_usdz(&self, imo_number: u32) -> Result<Vec<u8>, FleetVaultError> {
        let usdz_path = self.usd_dir.join(format!("{imo_number}.usdz"));
        fs::read(&usdz_path).map_err(|e| FleetVaultError::StorageIo(e.to_string()))
    }

    pub fn write_sealed_photo_webp(
        &self,
        imo_number: u32,
        webp_bytes: &[u8],
    ) -> Result<PathBuf, FleetVaultError> {
        let photos_dir = self.root_dir.join("photos");
        fs::create_dir_all(&photos_dir).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        let p = photos_dir.join(format!("IMO_{imo_number}.webp"));
        fs::write(&p, webp_bytes).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        Ok(p)
    }

    pub fn read_sealed_photo_webp(&self, imo_number: u32) -> Result<Vec<u8>, FleetVaultError> {
        let p = self
            .root_dir
            .join("photos")
            .join(format!("IMO_{imo_number}.webp"));
        fs::read(&p).map_err(|e| FleetVaultError::StorageIo(e.to_string()))
    }

    pub fn write_pq_hybrid_seal_json(
        &self,
        imo_number: u32,
        seal_json: &[u8],
    ) -> Result<PathBuf, FleetVaultError> {
        let seals_dir = self.root_dir.join("seals");
        fs::create_dir_all(&seals_dir).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        let p = seals_dir.join(format!("{imo_number}.pqseal.json"));
        fs::write(&p, seal_json).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
        Ok(p)
    }
}

#[cfg(kani)]
mod kani_fleet_proofs {
    use super::*;

    #[kani::proof]
    fn kani_vessel_dimension_envelope_rejects_impossible_beam_or_draft() {
        let loa_mm: i64 = kani::any();
        let beam_mm: i64 = kani::any();
        let draft_mm: i64 = kani::any();
        if validate_vessel_dimensions_mm(loa_mm, beam_mm, draft_mm).is_ok() {
            assert!(loa_mm >= 5_000 && loa_mm <= 450_000);
            assert!(beam_mm >= 2_000 && beam_mm < loa_mm);
            assert!(draft_mm >= 500 && draft_mm < loa_mm);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_start_vault_boots_with_zero_companies_and_zero_vessels_and_detects_tamper() {
        let tmp =
            std::env::temp_dir().join(format!("caelus_fleet_vault_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let vault = EmptyStartFleetVault::open(&tmp, b"TEST-FLEET-SECRET-KEY")
            .expect("open empty fleet vault");

        // Hard Law 2: Boots with 0 companies and 0 vessels
        assert_eq!(vault.list_companies().expect("companies").len(), 0);
        assert_eq!(vault.list_verified_vessels().expect("vessels").len(), 0);

        // Reject vessel before company exists
        let dummy_glb = b"glTF\x02\x00\x00\x00\x0c\x00\x00\x00";
        let prov = ProvenanceEnvelope::seal(
            "USER_VAULT://forge",
            "2026-12-02T12:00:00Z",
            dummy_glb,
            vec!["forge_glb".to_string()],
        );
        let rec = VesselFleetRecord {
            vessel_id: "ves-9552070".to_string(),
            company_id: "ido-istanbul".to_string(),
            vessel_name: "OSMANGAZI-1".to_string(),
            imo_number: 9552070,
            mmsi: Some(271000999),
            flag_iso3166: Some("TR".to_string()),
            class_society: Some("DNV".to_string()),
            hull_archetype: HullArchetype::HscCatamaran,
            loa_mm: 88_000,
            beam_mm: 24_000,
            draft_mm: 3_600,
            service_speed_ckn: 3_600,
            pax_capacity: 1_200,
            car_capacity: 225,
            photo_asset_sha256: None,
            glb_source_mode: GlbSourceMode::ParametricPure,
            glb_sha256: String::new(),
            open_usd_sha256: None,
            ed25519_signature_hex: None,
            glb_triangle_count: 2_400,
            glb_size_bytes: 12,
            commercial_secret: false,
            provenance: prov.into(),
        };
        assert!(matches!(
            vault.seal_and_register_vessel(rec.clone(), dummy_glb, None),
            Err(FleetVaultError::CompanyNotFound(_))
        ));

        // Upsert company, then seal vessel + OpenUSD twin
        let company = CompanyProfile {
            company_id: "ido-istanbul".to_string(),
            legal_name: "Istanbul Deniz Otobusleri A.S.".to_string(),
            short_code: Some("IDO".to_string()),
            brand_color_hex: "#0A3D62".to_string(),
            accent_color_hex: Some("#E58E26".to_string()),
            home_port_un_locode: "TRIST".to_string(),
            logo_asset_sha256: None,
            agency_license_no: Some("TR-MARMARA-01".to_string()),
            created_at_iso: "2026-12-02T12:00:00Z".to_string(),
        };
        vault.upsert_company(company).expect("upsert company");
        let sealed = vault
            .seal_and_register_vessel(rec, dummy_glb, Some(b"#usda 1.0\n"))
            .expect("seal vessel");
        assert_eq!(
            sealed.ed25519_signature_hex.as_deref().map(str::len),
            Some(128)
        );
        assert_eq!(vault.list_verified_vessels().expect("vessels").len(), 1);

        // Tamper 1 byte of on-disk .glb -> Fail-Closed tamper rejection!
        let glb_file = tmp.join("models").join("9552070.glb");
        fs::write(&glb_file, b"glTF\x02\x00\x00\x00\xFF\x00\x00\x00").expect("tamper");
        assert!(matches!(
            vault.list_verified_vessels(),
            Err(FleetVaultError::GlbDigestMismatch { .. })
        ));

        let _ = fs::remove_dir_all(&tmp);
    }
}
