//! Multilingual (TR/EL/EN/FR) & Phonetic Normalization + OSINT/OpenSanctions Matching (Item 11, 47, 50).
//!
//! Primary matching uses exact validated IMO / MMSI numbers; secondary matching applies
//! Turkish/Greek/French/English diacritic & script folding, corporate legal-form stripping,
//! deterministic phonetic consonant keys, and Jaro-Winkler / token similarity recorded for
//! probabilistic-deterministic audit resolution.

use crate::units::validate_imo_number;
use serde::{Deserialize, Serialize};

const CORPORATE_SUFFIXES: &[&str] = &[
    "LIMITED",
    "LTD",
    "INCORPORATED",
    "INC",
    "CORP",
    "CORPORATION",
    "COMPANY",
    "CO",
    "SA",
    "AS",
    "ANONIM",
    "SIRKETI",
    "GMBH",
    "BV",
    "NV",
    "PLC",
    "LLC",
    "LLP",
    "SHIPPING",
    "MARITIME",
    "NAVIGATION",
    "LINES",
    "DENIZCILIK",
    "NAFTILIAKI",
];

/// Normalizes TR / EL / EN / FR text into canonical uppercase ASCII space-separated tokens (Item 50).
#[must_use]
pub fn normalize_multilingual_text(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            // Turkish explicit mappings
            'İ' | 'i' | 'ı' | 'I' | 'î' | 'Î' | 'ï' | 'Ï' | 'ì' | 'Ì' | 'í' | 'Í' => {
                out.push('I')
            }
            'Ş' | 'ş' => out.push('S'),
            'Ğ' | 'ğ' => out.push('G'),
            'Ü' | 'ü' | 'û' | 'Û' | 'ù' | 'Ù' | 'ú' | 'Ú' => out.push('U'),
            'Ö' | 'ö' | 'ô' | 'Ô' | 'ò' | 'Ò' | 'ó' | 'Ó' => out.push('O'),
            'Ç' | 'ç' => out.push('C'),
            // French / Latin ligatures & accents
            'é' | 'É' | 'è' | 'È' | 'ê' | 'Ê' | 'ë' | 'Ë' => out.push('E'),
            'à' | 'À' | 'â' | 'Â' | 'á' | 'Á' | 'ä' | 'Ä' | 'ã' | 'Ã' => out.push('A'),
            'ñ' | 'Ñ' => out.push('N'),
            'œ' | 'Œ' => out.push_str("OE"),
            'æ' | 'Æ' => out.push_str("AE"),
            'ß' => out.push_str("SS"),
            // Greek alphabet + monotonic accents (EL -> canonical maritime Latin)
            'Α' | 'α' | 'Ά' | 'ά' => out.push('A'),
            'Β' | 'β' => out.push('V'),
            'Γ' | 'γ' => out.push('G'),
            'Δ' | 'δ' => out.push('D'),
            'Ε' | 'ε' | 'Έ' | 'έ' => out.push('E'),
            'Ζ' | 'ζ' => out.push('Z'),
            'Η' | 'η' | 'Ή' | 'ή' | 'Ι' | 'ι' | 'Ί' | 'ί' | 'Ϊ' | 'ϊ' | 'ΐ' => {
                out.push('I')
            }
            'Θ' | 'θ' => out.push_str("TH"),
            'Κ' | 'κ' => out.push('K'),
            'Λ' | 'λ' => out.push('L'),
            'Μ' | 'μ' => out.push('M'),
            'Ν' | 'ν' => out.push('N'),
            'Ξ' | 'ξ' => out.push('X'),
            'Ο' | 'ο' | 'Ό' | 'ό' | 'Ω' | 'ω' | 'Ώ' | 'ώ' => out.push('O'),
            'Π' | 'π' => out.push('P'),
            'Ρ' | 'ρ' => out.push('R'),
            'Σ' | 'σ' | 'ς' => out.push('S'),
            'Τ' | 'τ' => out.push('T'),
            'Υ' | 'υ' | 'Ύ' | 'ύ' | 'Ϋ' | 'ϋ' | 'ΰ' => out.push('Y'),
            'Φ' | 'φ' => out.push_str("PH"),
            'Χ' | 'χ' => out.push_str("CH"),
            'Ψ' | 'ψ' => out.push_str("PS"),
            c if c.is_ascii_alphanumeric() => out.push(c.to_ascii_uppercase()),
            _ => out.push(' '),
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Normalizes legal entity / vessel names by stripping vessel prefixes (`M/V`, `M/T`, `MV`, `MT`)
/// and standard corporate suffixes for OSINT/OpenSanctions matching (Item 11).
#[must_use]
pub fn normalize_entity_name(raw: &str) -> String {
    let folded = normalize_multilingual_text(raw);
    let mut tokens: Vec<&str> = folded.split_whitespace().collect();
    if tokens.len() >= 2 && matches!(tokens[0], "MV" | "MT" | "MS" | "HSC" | "RV") {
        tokens.remove(0);
    } else if tokens.len() >= 3 && tokens[0] == "M" && matches!(tokens[1], "V" | "T" | "S") {
        tokens.drain(0..2);
    }
    let mut filtered: Vec<&str> = tokens
        .iter()
        .copied()
        .filter(|tok| !CORPORATE_SUFFIXES.contains(tok))
        .collect();
    // Collapse trailing dotted corporate abbreviations ("A.Ş." -> ["A", "S"], "S.A." -> ["S", "A"])
    while filtered.len() >= 3 {
        let n = filtered.len();
        if matches!((filtered[n - 2], filtered[n - 1]), ("A", "S") | ("S", "A")) {
            filtered.truncate(n - 2);
        } else {
            break;
        }
    }
    if filtered.is_empty() {
        tokens.join(" ")
    } else {
        filtered.join(" ")
    }
}

/// Computes a deterministic multilingual maritime phonetic key (TR/EL/EN/FR) for `phonetic_key`
/// columns in `PortAuthority` and `CoastalFacility` (`schemas/kuzu_ontology.cypher`).
#[must_use]
pub fn phonetic_key_maritime(raw: &str) -> String {
    let clean = normalize_entity_name(raw);
    if clean.is_empty() {
        return String::new();
    }
    let bytes = clean.as_bytes();
    let mut code = String::with_capacity(12);
    let mut prev_group = 0u8;

    let mut i = 0;
    while i < bytes.len() && code.len() < 12 {
        let b = bytes[i];
        if b == b' ' {
            prev_group = 0;
            i += 1;
            continue;
        }
        // Digraph canonicalization (PH -> F, TH -> T, CH -> K, SH -> S)
        let (mapped, step) = if i + 1 < bytes.len() {
            match (b, bytes[i + 1]) {
                (b'P', b'H') => (b'F', 2),
                (b'T', b'H') => (b'T', 2),
                (b'C', b'H') => (b'K', 2),
                (b'S', b'H') => (b'S', 2),
                _ => (b, 1),
            }
        } else {
            (b, 1)
        };

        let group = match mapped {
            b'A' | b'E' | b'I' | b'O' | b'U' | b'Y' => {
                if code.is_empty() {
                    b'A'
                } else {
                    0
                }
            }
            b'B' | b'P' => b'P',
            b'F' | b'V' | b'W' => b'F',
            b'C' | b'G' | b'J' | b'K' | b'Q' | b'X' => b'K',
            b'D' | b'T' => b'T',
            b'L' => b'L',
            b'M' | b'N' => b'N',
            b'R' => b'R',
            b'S' | b'Z' => b'S',
            b'0'..=b'9' => mapped,
            _ => 0,
        };

        if group != 0 && group != prev_group {
            code.push(group as char);
            prev_group = group;
        }
        i += step;
    }
    code
}

/// Deterministic Jaro-Winkler similarity `[0.0, 1.0]` over ASCII normalized strings.
#[must_use]
pub fn jaro_winkler_similarity(a: &str, b: &str) -> f32 {
    if a == b {
        return if a.is_empty() { 0.0 } else { 1.0 };
    }
    let s1 = a.as_bytes();
    let s2 = b.as_bytes();
    if s1.is_empty() || s2.is_empty() {
        return 0.0;
    }
    let match_dist = (s1.len().max(s2.len()) / 2).saturating_sub(1);
    let mut s1_matches = vec![false; s1.len()];
    let mut s2_matches = vec![false; s2.len()];
    let mut matches = 0usize;

    for i in 0..s1.len() {
        let start = i.saturating_sub(match_dist);
        let end = (i + match_dist + 1).min(s2.len());
        for j in start..end {
            if !s2_matches[j] && s1[i] == s2[j] {
                s1_matches[i] = true;
                s2_matches[j] = true;
                matches += 1;
                break;
            }
        }
    }
    if matches == 0 {
        return 0.0;
    }

    let mut transpositions = 0usize;
    let mut k = 0usize;
    for i in 0..s1.len() {
        if !s1_matches[i] {
            continue;
        }
        while k < s2.len() && !s2_matches[k] {
            k += 1;
        }
        if k < s2.len() && s1[i] != s2[k] {
            transpositions += 1;
        }
        k += 1;
    }

    let m = matches as f32;
    let jaro =
        ((m / s1.len() as f32) + (m / s2.len() as f32) + ((m - (transpositions as f32 / 2.0)) / m))
            / 3.0;
    let prefix = s1
        .iter()
        .zip(s2.iter())
        .take(4)
        .take_while(|(x, y)| x == y)
        .count() as f32;
    (jaro + prefix * 0.1 * (1.0 - jaro)).clamp(0.0, 1.0)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OsintMatchBasis {
    ExactImo,
    ExactMmsi,
    NormalizedExactName,
    PhoneticFuzzySecondary,
    NoMatch,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OsintCandidate {
    pub entity_id: String,
    pub imo: Option<u32>,
    pub mmsi: Option<u32>,
    pub raw_name: String,
    pub sanction_tier: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OsintResolutionOutcome {
    pub matched: bool,
    pub basis: OsintMatchBasis,
    pub confidence: f32,
    pub matched_entity_id: Option<String>,
    pub sanction_tier: u8,
    pub normalized_query: String,
    pub phonetic_key: String,
}

/// Evaluates deterministic OSINT/OpenSanctions resolution:
/// 1. Validated IMO exact match (`confidence = 1.0`)
/// 2. Validated MMSI exact match (`confidence = 0.98`)
/// 3. TR/EL/EN/FR accent-normalized exact name (`confidence = 0.93`)
/// 4. Phonetic + Jaro-Winkler >= 0.88 secondary fuzzy match (recorded in resolution ledger)
#[must_use]
pub fn match_osint_entity(
    query_imo: Option<u32>,
    query_mmsi: Option<u32>,
    query_name: &str,
    catalog: &[OsintCandidate],
) -> OsintResolutionOutcome {
    let norm_q = normalize_entity_name(query_name);
    let phon_q = phonetic_key_maritime(query_name);

    if let Some(imo) = query_imo.and_then(|n| validate_imo_number(n).ok()) {
        for cand in catalog {
            if cand.imo == Some(imo) {
                return OsintResolutionOutcome {
                    matched: true,
                    basis: OsintMatchBasis::ExactImo,
                    confidence: 1.0,
                    matched_entity_id: Some(cand.entity_id.clone()),
                    sanction_tier: cand.sanction_tier,
                    normalized_query: norm_q,
                    phonetic_key: phon_q,
                };
            }
        }
    }

    if let Some(mmsi) = query_mmsi.filter(|&m| (200_000_000..=799_999_999).contains(&m)) {
        for cand in catalog {
            if cand.mmsi == Some(mmsi) {
                return OsintResolutionOutcome {
                    matched: true,
                    basis: OsintMatchBasis::ExactMmsi,
                    confidence: 0.98,
                    matched_entity_id: Some(cand.entity_id.clone()),
                    sanction_tier: cand.sanction_tier,
                    normalized_query: norm_q,
                    phonetic_key: phon_q,
                };
            }
        }
    }

    if !norm_q.is_empty() {
        let mut best_fuzzy: Option<(&OsintCandidate, f32)> = None;
        for cand in catalog {
            let norm_c = normalize_entity_name(&cand.raw_name);
            if norm_c == norm_q {
                return OsintResolutionOutcome {
                    matched: true,
                    basis: OsintMatchBasis::NormalizedExactName,
                    confidence: 0.93,
                    matched_entity_id: Some(cand.entity_id.clone()),
                    sanction_tier: cand.sanction_tier,
                    normalized_query: norm_q,
                    phonetic_key: phon_q,
                };
            }
            let phon_c = phonetic_key_maritime(&cand.raw_name);
            let mut sim = jaro_winkler_similarity(&norm_q, &norm_c);
            if !phon_q.is_empty() && phon_q == phon_c {
                sim = (sim + 0.05).min(0.92);
            }
            if sim >= 0.88 {
                let replace = match best_fuzzy {
                    None => true,
                    Some((prev_c, prev_s)) => {
                        sim > prev_s
                            || ((sim - prev_s).abs() < 1e-6 && cand.entity_id < prev_c.entity_id)
                    }
                };
                if replace {
                    best_fuzzy = Some((cand, sim));
                }
            }
        }
        if let Some((cand, sim)) = best_fuzzy {
            return OsintResolutionOutcome {
                matched: true,
                basis: OsintMatchBasis::PhoneticFuzzySecondary,
                confidence: sim,
                matched_entity_id: Some(cand.entity_id.clone()),
                sanction_tier: cand.sanction_tier,
                normalized_query: norm_q,
                phonetic_key: phon_q,
            };
        }
    }

    OsintResolutionOutcome {
        matched: false,
        basis: OsintMatchBasis::NoMatch,
        confidence: 0.0,
        matched_entity_id: None,
        sanction_tier: 0,
        normalized_query: norm_q,
        phonetic_key: phon_q,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_tr_el_en_fr_and_matches_imo_primary_then_normalized_secondary() {
        assert_eq!(
            normalize_multilingual_text("İzmir Şehir Hatları A.Ş."),
            "IZMIR SEHIR HATLARI A S"
        );
        assert_eq!(normalize_multilingual_text("Πειραιάς"), "PEIRAIAS");
        assert_eq!(
            normalize_multilingual_text("Marseille Côte d'Azur"),
            "MARSEILLE COTE D AZUR"
        );

        let catalog = vec![OsintCandidate {
            entity_id: "OS-001".to_string(),
            imo: Some(9552070),
            mmsi: Some(255916067),
            raw_name: "M/V Çeşme Boğaziçi Denizcilik A.Ş.".to_string(),
            sanction_tier: 4,
        }];

        let by_imo =
            match_osint_entity(Some(9552070), None, "COMPLETELY DIFFERENT ALIAS", &catalog);
        assert_eq!(by_imo.basis, OsintMatchBasis::ExactImo);
        assert_eq!(by_imo.sanction_tier, 4);

        let by_tr_name = match_osint_entity(None, None, "Cesme Bogazici Ltd", &catalog);
        assert_eq!(by_tr_name.basis, OsintMatchBasis::NormalizedExactName);
        assert_eq!(by_tr_name.matched_entity_id.as_deref(), Some("OS-001"));
    }
}
