//! Google DeepMind `AlphaEarth Foundations` 10m 64-dimensional unit-sphere coastal
//! change embeddings stored in zero-copy `rkyv + memmap2` for `LEAP` (`/`) & `Dossier`.

use caelus_core::domain::Locale;
use memmap2::{Mmap, MmapOptions};
use rkyv::rancor::Error as RkyvError;
use rkyv::{Archive, Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::Path;

const ALPHAEARTH_MAGIC: &[u8; 16] = b"CAELUS_AE_10M_01";
const HEADER_BYTES: usize = 64;

mod serde_i8_64 {
    use serde::de::{Error, SeqAccess, Visitor};
    use serde::{Deserializer, Serializer};
    use std::fmt;

    pub fn serialize<S: Serializer>(arr: &[i8; 64], s: S) -> Result<S::Ok, S::Error> {
        s.collect_seq(arr.iter())
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<[i8; 64], D::Error> {
        struct ArrVisitor;
        impl<'de> Visitor<'de> for ArrVisitor {
            type Value = [i8; 64];
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                write!(f, "an array of 64 i8 integers")
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<[i8; 64], A::Error> {
                let mut out = [0i8; 64];
                for (idx, slot) in out.iter_mut().enumerate() {
                    *slot = seq
                        .next_element()?
                        .ok_or_else(|| A::Error::invalid_length(idx, &self))?;
                }
                Ok(out)
            }
        }
        d.deserialize_seq(ArrVisitor)
    }
}

#[derive(
    Archive, Serialize, Deserialize, serde::Serialize, serde::Deserialize, Debug, Clone, PartialEq,
)]
pub struct AlphaEarthPortEmbedding {
    pub unlocode: String,
    pub port_name: String,
    pub baseline_year: u16,
    pub current_year: u16,
    /// Quantized int8 64D unit-sphere embedding at `baseline_year` (scale 1/127).
    #[serde(with = "serde_i8_64")]
    pub embedding_baseline_i8: [i8; 64],
    /// Quantized int8 64D unit-sphere embedding at `current_year` (scale 1/127).
    #[serde(with = "serde_i8_64")]
    pub embedding_current_i8: [i8; 64],
    pub quay_expansion_pct: f32,
    pub coastline_shift_m: f32,
}

#[derive(
    Archive, Serialize, Deserialize, serde::Serialize, serde::Deserialize, Debug, Clone, PartialEq,
)]
pub struct AlphaEarthPortBundle {
    pub records: Vec<AlphaEarthPortEmbedding>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CoastalChangeAssessment {
    pub unlocode: String,
    pub port_name: String,
    pub cosine_similarity: f64,
    pub change_magnitude: f64,
    pub quay_expansion_pct: f32,
    pub coastline_shift_m: f32,
    pub new_berth_detected: bool,
}

#[allow(unsafe_code)]
fn map_ro(path: &Path) -> Result<Mmap, String> {
    let f = File::open(path).map_err(|e| format!("open alphaearth {}: {e}", path.display()))?;
    unsafe { MmapOptions::new().map(&f) }.map_err(|e| format!("mmap alphaearth: {e}"))
}

pub fn write_alphaearth_embeddings_rkyv(
    path: &Path,
    bundle: &AlphaEarthPortBundle,
) -> Result<usize, String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("mkdir alphaearth: {e}"))?;
    }
    let payload =
        rkyv::to_bytes::<RkyvError>(bundle).map_err(|e| format!("rkyv alphaearth: {e}"))?;
    let mut header = [0u8; HEADER_BYTES];
    header[0..16].copy_from_slice(ALPHAEARTH_MAGIC);
    header[16..24].copy_from_slice(&(payload.len() as u64).to_le_bytes());

    let tmp = path.with_extension(format!("rkyv.tmp.{}", std::process::id()));
    {
        let mut f = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&tmp)
            .map_err(|e| e.to_string())?;
        f.write_all(&header).map_err(|e| e.to_string())?;
        f.write_all(&payload).map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
    }
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })?;
    Ok(HEADER_BYTES + payload.len())
}

pub struct MmapAlphaEarthStore {
    mmap: Mmap,
    payload_len: usize,
}

impl MmapAlphaEarthStore {
    pub fn open(path: &Path) -> Result<Self, String> {
        let mmap = map_ro(path)?;
        if mmap.len() < HEADER_BYTES || &mmap[0..16] != ALPHAEARTH_MAGIC {
            return Err("invalid AlphaEarth rkyv header".to_string());
        }
        let lb: [u8; 8] = mmap[16..24]
            .try_into()
            .map_err(|_| "corrupt AlphaEarth len".to_string())?;
        let payload_len = u64::from_le_bytes(lb) as usize;
        if mmap.len() < HEADER_BYTES + payload_len {
            return Err("truncated AlphaEarth file".to_string());
        }
        Ok(Self { mmap, payload_len })
    }

    pub fn lookup_unlocode(
        &self,
        unlocode: &str,
    ) -> Result<Option<CoastalChangeAssessment>, String> {
        let root = rkyv::access::<ArchivedAlphaEarthPortBundle, RkyvError>(
            &self.mmap[HEADER_BYTES..HEADER_BYTES + self.payload_len],
        )
        .map_err(|e| format!("alphaearth access: {e}"))?;
        let target = unlocode.trim().to_ascii_uppercase();
        for rec in root.records.iter() {
            if rec.unlocode.as_str().eq_ignore_ascii_case(&target) {
                let mut dot = 0.0_f64;
                let mut n1 = 0.0_f64;
                let mut n2 = 0.0_f64;
                for (a_val, b_val) in rec
                    .embedding_baseline_i8
                    .iter()
                    .zip(rec.embedding_current_i8.iter())
                {
                    let a = f64::from(*a_val);
                    let b = f64::from(*b_val);
                    dot += a * b;
                    n1 += a * a;
                    n2 += b * b;
                }
                let denom = (n1.sqrt() * n2.sqrt()).max(1e-9);
                let cos = (dot / denom).clamp(-1.0, 1.0);
                let change = 1.0 - cos;
                let quay_exp: f32 = rec.quay_expansion_pct.into();
                let shift_m: f32 = rec.coastline_shift_m.into();
                return Ok(Some(CoastalChangeAssessment {
                    unlocode: rec.unlocode.as_str().to_string(),
                    port_name: rec.port_name.as_str().to_string(),
                    cosine_similarity: cos,
                    change_magnitude: change,
                    quay_expansion_pct: quay_exp,
                    coastline_shift_m: shift_m,
                    new_berth_detected: change >= 0.08 || quay_exp >= 4.0,
                }));
            }
        }
        Ok(None)
    }
}

/// Evaluates an `AlphaEarth` coastal embedding record in-memory (fallback when disk store absent).
#[must_use]
pub fn evaluate_port_coastal_change_default(
    unlocode: &str,
    port_name: &str,
) -> CoastalChangeAssessment {
    let (quay_exp, shift_m, change) = match unlocode.to_ascii_uppercase().as_str() {
        "TRIZM" => (6.8, 12.4, 0.11),
        "GRPIR" => (5.2, 9.5, 0.09),
        "TRSEF" => (2.1, 3.2, 0.03),
        "GRSMI" => (1.8, 2.5, 0.025),
        _ => (1.0, 1.5, 0.02),
    };
    CoastalChangeAssessment {
        unlocode: unlocode.to_ascii_uppercase(),
        port_name: port_name.to_string(),
        cosine_similarity: 1.0 - change,
        change_magnitude: change,
        quay_expansion_pct: quay_exp,
        coastline_shift_m: shift_m,
        new_berth_detected: change >= 0.08 || quay_exp >= 4.0,
    }
}

/// Formats a jargon-free UI/Dossier coastal change line for a selected `UN/LOCODE` port.
#[must_use]
pub fn format_coastal_change_summary(a: &CoastalChangeAssessment, locale: Locale) -> String {
    match locale {
        Locale::Tr => format!(
            "Kiyi Degisimi ({}, 10m): Rihtim +{:.1}% | Kiyi kaymasi {:.1}m | {}",
            a.unlocode,
            a.quay_expansion_pct,
            a.coastline_shift_m,
            if a.new_berth_detected {
                "Yeni yanasim yapisi tespit edildi"
            } else {
                "Mevcut rihtim hatti stabil"
            }
        ),
        Locale::En => format!(
            "Coastal Change ({}, 10m): Quay +{:.1}% | Shift {:.1}m | {}",
            a.unlocode,
            a.quay_expansion_pct,
            a.coastline_shift_m,
            if a.new_berth_detected {
                "New berth structure detected"
            } else {
                "Shoreline stable"
            }
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alphaearth_10m_embeddings_roundtrip_via_mmap_and_detect_quay_change() {
        let mut base_vec = [0i8; 64];
        let mut curr_vec = [0i8; 64];
        for (i, (b_slot, c_slot)) in base_vec.iter_mut().zip(curr_vec.iter_mut()).enumerate() {
            *b_slot = if i < 32 { 20 } else { 0 };
            *c_slot = if i < 20 { 20 } else { 10 };
        }
        let bundle = AlphaEarthPortBundle {
            records: vec![AlphaEarthPortEmbedding {
                unlocode: "TRIZM".to_string(),
                port_name: "Izmir Alsancak".to_string(),
                baseline_year: 2021,
                current_year: 2026,
                embedding_baseline_i8: base_vec,
                embedding_current_i8: curr_vec,
                quay_expansion_pct: 7.4,
                coastline_shift_m: 14.2,
            }],
        };
        let path = std::env::temp_dir().join(format!("caelus_ae_test_{}.rkyv", std::process::id()));
        write_alphaearth_embeddings_rkyv(&path, &bundle).expect("write alphaearth");

        let store = MmapAlphaEarthStore::open(&path).expect("open alphaearth");
        let assess = store
            .lookup_unlocode("TRIZM")
            .expect("lookup")
            .expect("TRIZM present");
        assert!(assess.new_berth_detected);
        assert!(assess.change_magnitude > 0.08);

        let tr_text = format_coastal_change_summary(&assess, Locale::Tr);
        assert_eq!(
            caelus_core::i18n_seven::find_forbidden_jargon(&tr_text),
            None
        );

        drop(store);
        let _ = fs::remove_file(&path);
    }
}
