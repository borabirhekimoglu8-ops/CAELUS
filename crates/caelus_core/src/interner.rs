//! Compact String Interning & Dictionary Encoding for Maritime Identifiers (Item 8 & Item 44).
//!
//! Interns repeated UN/LOCODE, IMO, ISO-3166 flag, and classification society strings into
//! compact `u32` (`InternSymbol`) and 1-2 byte dictionary enums (`FlagIso2Code`, `ClassDictCode`,
//! `VesselClassDictId`) backed by `rustc_hash::FxHashMap` (Item 21) with deterministic ordering.

use rustc_hash::FxHashMap;
use serde::{Deserialize, Serialize};

/// Compact 32-bit interned string symbol (4 bytes instead of 24-byte `String` + heap allocation).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[repr(transparent)]
pub struct InternSymbol(u32);

impl InternSymbol {
    #[must_use]
    pub const fn raw(self) -> u32 {
        self.0
    }

    #[must_use]
    pub const fn from_raw(raw: u32) -> Self {
        Self(raw)
    }
}

/// Deterministic, zero-duplicate string interner for UN/LOCODE, IMO, flag, and class tokens.
#[derive(Debug, Clone, Default)]
pub struct MaritimeInterner {
    lookup: FxHashMap<Box<str>, InternSymbol>,
    entries: Vec<Box<str>>,
}

impl MaritimeInterner {
    #[must_use]
    pub fn with_capacity(cap: usize) -> Self {
        let mut lookup = FxHashMap::default();
        lookup.reserve(cap);
        Self {
            lookup,
            entries: Vec::with_capacity(cap),
        }
    }

    /// Interns `token` without duplicating already-seen strings.
    pub fn intern(&mut self, token: &str) -> Result<InternSymbol, &'static str> {
        if let Some(&sym) = self.lookup.get(token) {
            return Ok(sym);
        }
        let idx = u32::try_from(self.entries.len()).map_err(|_| "interner capacity overflow")?;
        let sym = InternSymbol(idx);
        let boxed: Box<str> = token.into();
        self.entries.push(boxed.clone());
        self.lookup.insert(boxed, sym);
        Ok(sym)
    }

    /// Resolves a symbol back to `&str` in O(1) slice indexing.
    #[must_use]
    pub fn resolve(&self, sym: InternSymbol) -> Option<&str> {
        self.entries.get(sym.0 as usize).map(AsRef::as_ref)
    }

    /// Looks up an existing interned token without mutating the arena.
    #[must_use]
    pub fn get(&self, token: &str) -> Option<InternSymbol> {
        self.lookup.get(token).copied()
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// Total heap bytes occupied by unique interned strings.
    #[must_use]
    pub fn string_bytes(&self) -> usize {
        self.entries.iter().map(|s| s.len()).sum()
    }
}

/// 2-byte bijective dictionary encoding for ISO-3166-1 alpha-2 flag codes (`USMALLINT` in DuckDB).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[repr(transparent)]
pub struct FlagIso2DictId(pub u16);

impl FlagIso2DictId {
    /// Packs two ASCII uppercase letters (`"TR"`, `"GR"`, `"MT"`, etc.) into a 16-bit integer.
    pub fn encode(iso2: &str) -> Result<Self, &'static str> {
        let bytes = iso2.trim().as_bytes();
        if bytes.len() != 2 || !bytes[0].is_ascii_alphabetic() || !bytes[1].is_ascii_alphabetic() {
            return Err("invalid ISO-3166 alpha-2 code");
        }
        let hi = u16::from(bytes[0].to_ascii_uppercase() - b'A');
        let lo = u16::from(bytes[1].to_ascii_uppercase() - b'A');
        Ok(Self(hi * 26 + lo + 1))
    }

    /// Decodes back into exact 2-byte uppercase ASCII `[u8; 2]`.
    #[must_use]
    pub const fn decode(self) -> Option<[u8; 2]> {
        if self.0 == 0 || self.0 > 26 * 26 {
            return None;
        }
        let v = self.0 - 1;
        let hi = (v / 26) as u8 + b'A';
        let lo = (v % 26) as u8 + b'A';
        Some([hi, lo])
    }
}

/// 1-byte bit-packed / dictionary code for IACS & non-IACS classification societies (Item 44).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[repr(u8)]
pub enum ClassDictCode {
    Unknown = 0,
    Abs = 1,
    Bv = 2,
    Ccs = 3,
    Crs = 4,
    Dnv = 5,
    Irs = 6,
    Kr = 7,
    Lr = 8,
    Nk = 9,
    Prs = 10,
    Rina = 11,
    Tl = 12,
    NonIacs = 13,
}

impl ClassDictCode {
    #[must_use]
    pub fn from_token(raw: &str) -> Self {
        match raw.trim().to_ascii_uppercase().as_str() {
            "ABS" => Self::Abs,
            "BV" | "BUREAU VERITAS" => Self::Bv,
            "CCS" => Self::Ccs,
            "CRS" => Self::Crs,
            "DNV" => Self::Dnv,
            "IRS" => Self::Irs,
            "KR" => Self::Kr,
            "LR" | "LLOYD'S REGISTER" => Self::Lr,
            "NK" | "CLASSNK" => Self::Nk,
            "PRS" => Self::Prs,
            "RINA" => Self::Rina,
            "TL" | "TURK LOYDU" => Self::Tl,
            "" => Self::Unknown,
            _ => Self::NonIacs,
        }
    }

    #[must_use]
    pub const fn as_u8(self) -> u8 {
        self as u8
    }

    #[must_use]
    pub const fn is_iacs(self) -> bool {
        matches!(self as u8, 1..=12)
    }
}

/// 2-byte dictionary ID for vessel classes (`vessel_class_id USMALLINT` in DuckDB & Arrow IPC).
/// Also carries canonical significant wave height limits (`INV_WEATHER_LIMIT`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[repr(u16)]
pub enum VesselClassDictId {
    Unspecified = 0,
    HighSpeedCraftSolasX = 1,
    RoPaxFerry = 2,
    PassengerCruise = 3,
    ContainerFeeder = 4,
    ContainerOcean = 5,
    DryBulkCarrier = 6,
    ProductChemicalTanker = 7,
    CrudeOilTanker = 8,
    LiquefiedGasCarrier = 9,
    HarborTugPilot = 10,
    GeneralCargo = 11,
}

impl VesselClassDictId {
    #[must_use]
    pub const fn from_u16(id: u16) -> Self {
        match id {
            1 => Self::HighSpeedCraftSolasX,
            2 => Self::RoPaxFerry,
            3 => Self::PassengerCruise,
            4 => Self::ContainerFeeder,
            5 => Self::ContainerOcean,
            6 => Self::DryBulkCarrier,
            7 => Self::ProductChemicalTanker,
            8 => Self::CrudeOilTanker,
            9 => Self::LiquefiedGasCarrier,
            10 => Self::HarborTugPilot,
            11 => Self::GeneralCargo,
            _ => Self::Unspecified,
        }
    }

    /// Maximum operational significant wave height (`Hs` in meters) for `INV_WEATHER_LIMIT`.
    #[must_use]
    pub const fn max_sig_wave_m(self) -> f32 {
        match self {
            Self::HighSpeedCraftSolasX => 2.5,
            Self::RoPaxFerry => 4.0,
            Self::PassengerCruise => 5.5,
            Self::ContainerFeeder => 5.0,
            Self::ContainerOcean => 8.0,
            Self::DryBulkCarrier => 7.5,
            Self::ProductChemicalTanker => 6.5,
            Self::CrudeOilTanker => 8.0,
            Self::LiquefiedGasCarrier => 7.0,
            Self::HarborTugPilot => 3.0,
            Self::GeneralCargo => 5.5,
            Self::Unspecified => 3.5,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interns_maritime_strings_deduplicated_and_encodes_compact_dicts() -> Result<(), &'static str>
    {
        let mut interner = MaritimeInterner::with_capacity(16);
        let a = interner.intern("TRIZM")?;
        let b = interner.intern("TRIZM")?;
        let c = interner.intern("GRPIR")?;
        assert_eq!(a, b);
        assert_ne!(a, c);
        assert_eq!(interner.len(), 2);
        assert_eq!(interner.resolve(a), Some("TRIZM"));
        assert_eq!(interner.resolve(c), Some("GRPIR"));

        let tr = FlagIso2DictId::encode("tr")?;
        assert_eq!(tr.decode(), Some(*b"TR"));
        assert!(FlagIso2DictId::encode("USA").is_err());

        assert!(ClassDictCode::from_token("DNV").is_iacs());
        assert!(!ClassDictCode::from_token("RMRS").is_iacs());
        assert!((VesselClassDictId::HighSpeedCraftSolasX.max_sig_wave_m() - 2.5).abs() < 1e-6);
        Ok(())
    }
}
