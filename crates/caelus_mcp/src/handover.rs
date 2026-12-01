//! `Proof-to-Prose` 60-Second Shift Handover & `DNV / EMSA` Audit Bundle Generator.
//!
//! Strictly enforces Axiom A-2 (stringified `i64` in JSON) and zero em-dash prose.

use crate::z3_gate::{evaluate_mutation_gate, Z3GateVerdict};
#[cfg(test)]
use caelus_core::i18n_seven::find_forbidden_jargon;
use caelus_core::i18n_seven::{phrase, GlassWallStage, Locale7, UiPhrase};
use caelus_core::maritime_security::sha512;
use caelus_core::worker::CoreSnapshot;
use caelus_graph::xtdb_bitemporal::i64_str;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShiftHandoverBrief {
    pub locale_code: String,
    #[serde(with = "i64_str")]
    pub generation: i64,
    pub corridor_code: String,
    pub headline: String,
    pub prose_60s: String,
    pub z3_verdict: Z3GateVerdict,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DnvEmsaAuditBundle {
    pub standard: String,
    #[serde(with = "i64_str")]
    pub generation: i64,
    #[serde(with = "i64_str")]
    pub delay_minutes: i64,
    #[serde(with = "i64_str")]
    pub ukc_margin_cm: i64,
    #[serde(with = "i64_str")]
    pub pinned_dossiers: i64,
    pub active_kernels_count: String,
    pub raim_spoofed: bool,
    pub cbf_clamped: bool,
    pub sentinel_code: String,
    pub handover_prose: String,
    pub sha512_hex: String,
}

fn format_sha512_hex(digest: &[u8; 64]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(128);
    for &b in digest {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

/// Generates a deterministic 60-second operator handover brief (no em-dash characters).
#[must_use]
pub fn generate_proof_to_prose_60s(
    snap: &CoreSnapshot,
    locale: Locale7,
    pinned_count: usize,
    human_signed: bool,
    stage: GlassWallStage,
) -> ShiftHandoverBrief {
    let gate = evaluate_mutation_gate(
        false,
        stage,
        human_signed,
        snap.cbf_clamped,
        snap.raim_spoofed,
    );
    let action_word = if snap.cbf_clamped {
        "Koruma Limiti"
    } else {
        "Normal Seyir"
    };
    let pier_label = if snap.params.backup_pier_b {
        "Pier B Acik"
    } else {
        "Pier A Bekleme"
    };
    let status_word = if snap.first_out.dark_cockpit_calm {
        "Sakin Kokpit"
    } else {
        "Dikkat"
    };
    let headline = format!(
        "{} | {} | {} | Vardiya #{} | {}",
        phrase(UiPhrase::AppHeader, locale),
        phrase(UiPhrase::HandoverSummary, locale),
        snap.feasibility.corridor_code,
        snap.generation,
        status_word
    );
    let root_cause = snap.first_out.first_out_root.map_or_else(
        || match locale {
            Locale7::Tr => "Anormal durum yok",
            Locale7::En => "No active incident",
            _ => "OK",
        },
        |r| r.plain_title(locale),
    );
    let gate_label = if gate.allowed { "Onayli" } else { "Kilitli" };
    let prose_60s = format!(
        "Koridor {} ({}): Gecikme {} dk, UKC {} cm, Dalga {} cm. \
         Durum: {} [{}], {}. Klas {} / P&I {} (Kart {}/4, 20 Subat: {}g). \
         Konum {}, Dosya {}, Islem Kapisi {}.",
        snap.feasibility.corridor_code,
        pier_label,
        snap.hub_eval.delay_minutes,
        snap.hub_eval.ukc_margin_cm,
        snap.hub_eval.wave_exposure_cm,
        status_word,
        action_word,
        root_cause,
        snap.compliance.iacs.short_code(),
        snap.compliance.ig_pi.label(),
        snap.compliance.blue_cards.valid_count(),
        snap.compliance.days_to_feb20,
        if snap.raim_spoofed {
            "Sapma Uyarisi"
        } else {
            "Temiz"
        },
        pinned_count,
        gate_label
    )
    .replace('\u{2014}', "-");

    ShiftHandoverBrief {
        locale_code: locale.code().to_string(),
        generation: snap.generation as i64,
        corridor_code: snap.feasibility.corridor_code.to_string(),
        headline,
        prose_60s,
        z3_verdict: gate,
    }
}

/// Produces a deterministic DNV/EMSA verification bundle sealed with FIPS 180-4 SHA-512.
#[must_use]
pub fn build_dnv_emsa_audit_bundle(
    snap: &CoreSnapshot,
    locale: Locale7,
    pinned_count: usize,
    human_signed: bool,
    stage: GlassWallStage,
) -> DnvEmsaAuditBundle {
    let brief = generate_proof_to_prose_60s(snap, locale, pinned_count, human_signed, stage);
    let payload = format!(
        "CAELUS-DNV-EMSA|gen={}|corridor={}|delay={}|ukc={}|raim={}|cbf={}|sentinel={}|prose={}",
        snap.generation,
        snap.feasibility.corridor_code,
        snap.hub_eval.delay_minutes,
        snap.hub_eval.ukc_margin_cm,
        snap.raim_spoofed,
        snap.cbf_clamped,
        snap.sentinel_code,
        brief.prose_60s
    );
    let hash = sha512(payload.as_bytes());
    DnvEmsaAuditBundle {
        standard: "DNV-GL-ST-0050 / EMSA-SAFE-AUDIT-V1".to_string(),
        generation: snap.generation as i64,
        delay_minutes: i64::from(snap.hub_eval.delay_minutes),
        ukc_margin_cm: i64::from(snap.hub_eval.ukc_margin_cm),
        pinned_dossiers: pinned_count as i64,
        active_kernels_count: "10/10 + HAL".to_string(),
        raim_spoofed: snap.raim_spoofed,
        cbf_clamped: snap.cbf_clamped,
        sentinel_code: snap.sentinel_code.to_string(),
        handover_prose: brief.prose_60s,
        sha512_hex: format_sha512_hex(&hash),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use caelus_core::worker::{CoreParams, HeadlessCoreHandle};

    #[test]
    fn handover_prose_and_dnv_bundle_are_deterministic_and_zero_em_dash() {
        let snap = HeadlessCoreHandle::initial_snapshot(CoreParams::default());
        let b1 =
            build_dnv_emsa_audit_bundle(&snap, Locale7::Tr, 2, true, GlassWallStage::FieldMission);
        let b2 =
            build_dnv_emsa_audit_bundle(&snap, Locale7::Tr, 2, true, GlassWallStage::FieldMission);
        assert_eq!(b1, b2);
        assert!(!b1.handover_prose.contains('\u{2014}'));
        assert_eq!(b1.sha512_hex.len(), 128);

        let json = serde_json::to_string(&b1).expect("serialize");
        assert!(json.contains("\"pinned_dossiers\":\"2\""));
    }

    #[test]
    fn handover_prose_and_headline_have_zero_jargon_across_all_7_locales() {
        let snap = HeadlessCoreHandle::initial_snapshot(CoreParams::default());
        for loc in Locale7::ALL {
            let brief =
                generate_proof_to_prose_60s(&snap, loc, 2, true, GlassWallStage::FieldMission);
            assert!(
                find_forbidden_jargon(&brief.headline).is_none(),
                "Jargon in headline {:?}: {}",
                loc,
                brief.headline
            );
            assert!(
                find_forbidden_jargon(&brief.prose_60s).is_none(),
                "Jargon in prose {:?}: {}",
                loc,
                brief.prose_60s
            );
        }
    }
}
