//! 7-language Zero-Jargon Dictionary (`tr, en, el, fr, de, es, ru`)
//! and One-Way Glass Wall promotion stages (`Kisisel -> Kulucka -> Saha`).

use crate::domain::Locale;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Locale7 {
    Tr,
    En,
    El,
    Fr,
    De,
    Es,
    Ru,
}

impl Locale7 {
    pub const ALL: [Locale7; 7] = [
        Locale7::Tr,
        Locale7::En,
        Locale7::El,
        Locale7::Fr,
        Locale7::De,
        Locale7::Es,
        Locale7::Ru,
    ];

    #[must_use]
    pub const fn code(self) -> &'static str {
        match self {
            Self::Tr => "TR",
            Self::En => "EN",
            Self::El => "EL",
            Self::Fr => "FR",
            Self::De => "DE",
            Self::Es => "ES",
            Self::Ru => "RU",
        }
    }

    #[must_use]
    pub const fn next(self) -> Self {
        match self {
            Self::Tr => Self::En,
            Self::En => Self::El,
            Self::El => Self::Fr,
            Self::Fr => Self::De,
            Self::De => Self::Es,
            Self::Es => Self::Ru,
            Self::Ru => Self::Tr,
        }
    }

    #[must_use]
    pub const fn to_core_locale(self) -> Locale {
        match self {
            Self::Tr => Locale::Tr,
            _ => Locale::En,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GlassWallStage {
    PersonalWorkspace,
    IncubationShelf,
    FieldMission,
}

impl GlassWallStage {
    /// Strictly one-way promotion (`Personal -> Incubation -> Field`). Never demotes automatically.
    #[must_use]
    pub const fn promote_one_way(self) -> Self {
        match self {
            Self::PersonalWorkspace => Self::IncubationShelf,
            Self::IncubationShelf | Self::FieldMission => Self::FieldMission,
        }
    }

    #[must_use]
    pub const fn label(self, locale: Locale7) -> &'static str {
        match (self, locale) {
            (Self::PersonalWorkspace, Locale7::Tr) => "Kisisel Calisma Alani",
            (Self::IncubationShelf, Locale7::Tr) => "Kulucka Rafi",
            (Self::FieldMission, Locale7::Tr) => "Saha Gorevi",
            (Self::PersonalWorkspace, Locale7::En) => "Personal Workspace",
            (Self::IncubationShelf, Locale7::En) => "Incubation Shelf",
            (Self::FieldMission, Locale7::En) => "Field Mission",
            (Self::PersonalWorkspace, Locale7::El) => "Prosopikos Choros",
            (Self::IncubationShelf, Locale7::El) => "Rafi Epokoasis",
            (Self::FieldMission, Locale7::El) => "Apostoli Pediou",
            (Self::PersonalWorkspace, Locale7::Fr) => "Espace Personnel",
            (Self::IncubationShelf, Locale7::Fr) => "Rayon Incubation",
            (Self::FieldMission, Locale7::Fr) => "Mission Terrain",
            (Self::PersonalWorkspace, Locale7::De) => "Eigener Bereich",
            (Self::IncubationShelf, Locale7::De) => "Brutregal",
            (Self::FieldMission, Locale7::De) => "Feldeinsatz",
            (Self::PersonalWorkspace, Locale7::Es) => "Espacio Personal",
            (Self::IncubationShelf, Locale7::Es) => "Estante Incubacion",
            (Self::FieldMission, Locale7::Es) => "Mision Campo",
            (Self::PersonalWorkspace, Locale7::Ru) => "Lichny Kabinet",
            (Self::IncubationShelf, Locale7::Ru) => "Polka Inkubatsii",
            (Self::FieldMission, Locale7::Ru) => "Polevaya Missiya",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Wave1Phrase {
    CalmCockpitHeader,
    OfflineCacheBanner,
    SlideToConfirmPrompt,
    UndoCountdownLabel,
    RehearsalActiveBanner,
    SpatialPinPrompt,
    ZeroFormIngestPrompt,
    ShiftHandoverButton,
    CaptainBriefButton,
    WhatIfSlidersTitle,
    SourceReceiptButton,
    DecisionDeskTitle,
}

/// Returns clean, jargon-free operational UI copy in 7 languages.
#[must_use]
pub const fn wave1_phrase(key: Wave1Phrase, locale: Locale7) -> &'static str {
    match (key, locale) {
        (Wave1Phrase::CalmCockpitHeader, Locale7::Tr) => {
            "Sakin Kokpit: Tum sistemler ve belgeler dengede"
        }
        (Wave1Phrase::CalmCockpitHeader, Locale7::En) => {
            "Calm Cockpit: Vessel, route and cover normal"
        }
        (Wave1Phrase::CalmCockpitHeader, Locale7::El) => {
            "Iremo Pilo: Ploio kai diadromi se isorropia"
        }
        (Wave1Phrase::CalmCockpitHeader, Locale7::Fr) => {
            "Poste Calme: Navire, route et garanties normaux"
        }
        (Wave1Phrase::CalmCockpitHeader, Locale7::De) => {
            "Ruhiges Cockpit: Schiff, Route und Deckung stabil"
        }
        (Wave1Phrase::CalmCockpitHeader, Locale7::Es) => {
            "Cabina Serena: Buque, ruta y cobertura estables"
        }
        (Wave1Phrase::CalmCockpitHeader, Locale7::Ru) => {
            "Spokoyny Mostik: Sudno, kurs i dokumenty v norme"
        }

        (Wave1Phrase::OfflineCacheBanner, Locale7::Tr) => {
            "Cevrimdisi Kasa Modu: Yerel dogrulanmis veriler aktif"
        }
        (Wave1Phrase::OfflineCacheBanner, Locale7::En) => {
            "Offline Vault Mode: Using verified local archive"
        }
        (Wave1Phrase::OfflineCacheBanner, Locale7::El) => {
            "Ektos Syndesis: Topiko epalitheymeno archeio"
        }
        (Wave1Phrase::OfflineCacheBanner, Locale7::Fr) => {
            "Hors Ligne: Archive locale verifiee active"
        }
        (Wave1Phrase::OfflineCacheBanner, Locale7::De) => {
            "Offline-Tresor: Verifiziertes Lokalarchiv aktiv"
        }
        (Wave1Phrase::OfflineCacheBanner, Locale7::Es) => {
            "Modo Sin Red: Archivo local verificado activo"
        }
        (Wave1Phrase::OfflineCacheBanner, Locale7::Ru) => {
            "Avtonomnyy Rezhim: Proverennyy lokalnyy arkhiv"
        }

        (Wave1Phrase::SlideToConfirmPrompt, Locale7::Tr) => "Uygulamak icin saga kaydirin",
        (Wave1Phrase::SlideToConfirmPrompt, Locale7::En) => "Slide right to confirm action",
        (Wave1Phrase::SlideToConfirmPrompt, Locale7::El) => "Syrete dexia gia epivevaiosi",
        (Wave1Phrase::SlideToConfirmPrompt, Locale7::Fr) => "Glisser a droite pour valider",
        (Wave1Phrase::SlideToConfirmPrompt, Locale7::De) => "Zum Bestatigen nach rechts schieben",
        (Wave1Phrase::SlideToConfirmPrompt, Locale7::Es) => "Desliza a la derecha para confirmar",
        (Wave1Phrase::SlideToConfirmPrompt, Locale7::Ru) => "Sdvinte vpravo dlya podtverzhdeniya",

        (Wave1Phrase::UndoCountdownLabel, Locale7::Tr) => "Geri Al (Alt+Z)",
        (Wave1Phrase::UndoCountdownLabel, Locale7::En) => "Undo Action (Alt+Z)",
        (Wave1Phrase::UndoCountdownLabel, Locale7::El) => "Anairesi (Alt+Z)",
        (Wave1Phrase::UndoCountdownLabel, Locale7::Fr) => "Annuler (Alt+Z)",
        (Wave1Phrase::UndoCountdownLabel, Locale7::De) => "Ruckgangig (Alt+Z)",
        (Wave1Phrase::UndoCountdownLabel, Locale7::Es) => "Deshacer (Alt+Z)",
        (Wave1Phrase::UndoCountdownLabel, Locale7::Ru) => "Otmenit (Alt+Z)",

        (Wave1Phrase::RehearsalActiveBanner, Locale7::Tr) => {
            "Sessiz Prova Modu: Dis islem gonderilmiyor"
        }
        (Wave1Phrase::RehearsalActiveBanner, Locale7::En) => {
            "Silent Rehearsal Mode: External dispatch paused"
        }
        (Wave1Phrase::RehearsalActiveBanner, Locale7::El) => {
            "Dokimastiki Leitourgia: Kamia exoteriki apostoli"
        }
        (Wave1Phrase::RehearsalActiveBanner, Locale7::Fr) => "Mode Repetition: Aucun envoi externe",
        (Wave1Phrase::RehearsalActiveBanner, Locale7::De) => "Proben-Modus: Kein externer Versand",
        (Wave1Phrase::RehearsalActiveBanner, Locale7::Es) => "Modo Ensayo: Sin envios externos",
        (Wave1Phrase::RehearsalActiveBanner, Locale7::Ru) => {
            "Rezhim Repetitsii: Vneshnyaya otpravka otklyuchena"
        }

        (Wave1Phrase::SpatialPinPrompt, Locale7::Tr) => "Harita Notu Ekle [M]",
        (Wave1Phrase::SpatialPinPrompt, Locale7::En) => "Add Map Pin [M]",
        (Wave1Phrase::SpatialPinPrompt, Locale7::El) => "Prosthiki Simeiosis [M]",
        (Wave1Phrase::SpatialPinPrompt, Locale7::Fr) => "Ajouter Epingle Carte [M]",
        (Wave1Phrase::SpatialPinPrompt, Locale7::De) => "Karten-Notiz setzen [M]",
        (Wave1Phrase::SpatialPinPrompt, Locale7::Es) => "Fijar Nota en Mapa [M]",
        (Wave1Phrase::SpatialPinPrompt, Locale7::Ru) => "Dobavit Metku na Karte [M]",

        (Wave1Phrase::ZeroFormIngestPrompt, Locale7::Tr) => {
            "Belge veya NMEA metnini buraya birakin (/ ile ac)"
        }
        (Wave1Phrase::ZeroFormIngestPrompt, Locale7::En) => {
            "Paste charter text, certificate or NMEA log"
        }
        (Wave1Phrase::ZeroFormIngestPrompt, Locale7::El) => "Epikolisi egrafou i katagrafis NMEA",
        (Wave1Phrase::ZeroFormIngestPrompt, Locale7::Fr) => {
            "Coller texte contrat, certificat ou NMEA"
        }
        (Wave1Phrase::ZeroFormIngestPrompt, Locale7::De) => {
            "Chartertext, Zertifikat oder NMEA einfügen"
        }
        (Wave1Phrase::ZeroFormIngestPrompt, Locale7::Es) => {
            "Pegar texto de poliza, certificado o NMEA"
        }
        (Wave1Phrase::ZeroFormIngestPrompt, Locale7::Ru) => {
            "Vstavte tekst dokumenta ili zhurnal NMEA"
        }

        (Wave1Phrase::ShiftHandoverButton, Locale7::Tr) => "60sn Vardiya Devri",
        (Wave1Phrase::ShiftHandoverButton, Locale7::En) => "60s Shift Handover",
        (Wave1Phrase::ShiftHandoverButton, Locale7::El) => "Paradosi Vardias 60s",
        (Wave1Phrase::ShiftHandoverButton, Locale7::Fr) => "Relais Quart 60s",
        (Wave1Phrase::ShiftHandoverButton, Locale7::De) => "60s Wachubergabe",
        (Wave1Phrase::ShiftHandoverButton, Locale7::Es) => "Relevo Guardia 60s",
        (Wave1Phrase::ShiftHandoverButton, Locale7::Ru) => "Sdacha Vakhty 60s",

        (Wave1Phrase::CaptainBriefButton, Locale7::Tr) => "Kaptan / Acente Notu",
        (Wave1Phrase::CaptainBriefButton, Locale7::En) => "Master / Agent Brief",
        (Wave1Phrase::CaptainBriefButton, Locale7::El) => "Simeioma Ploiarchou",
        (Wave1Phrase::CaptainBriefButton, Locale7::Fr) => "Note Commandant / Agent",
        (Wave1Phrase::CaptainBriefButton, Locale7::De) => "Kapitan / Agent Notiz",
        (Wave1Phrase::CaptainBriefButton, Locale7::Es) => "Nota Capitan / Agente",
        (Wave1Phrase::CaptainBriefButton, Locale7::Ru) => "Pamyatka Kapitanu",

        (Wave1Phrase::WhatIfSlidersTitle, Locale7::Tr) => "Ya Soyle Olursa? (Canli Etki)",
        (Wave1Phrase::WhatIfSlidersTitle, Locale7::En) => "What-If Sliders (Live Impact)",
        (Wave1Phrase::WhatIfSlidersTitle, Locale7::El) => "Senaria (Zontani Epidrasi)",
        (Wave1Phrase::WhatIfSlidersTitle, Locale7::Fr) => "Curseurs Simulation",
        (Wave1Phrase::WhatIfSlidersTitle, Locale7::De) => "Was-Ware-Wenn Regler",
        (Wave1Phrase::WhatIfSlidersTitle, Locale7::Es) => "Simulador Que Pasaria Si",
        (Wave1Phrase::WhatIfSlidersTitle, Locale7::Ru) => "Stsenarii Chto Esli",

        (Wave1Phrase::SourceReceiptButton, Locale7::Tr) => "Kaynak Makbuzu",
        (Wave1Phrase::SourceReceiptButton, Locale7::En) => "Source Receipt",
        (Wave1Phrase::SourceReceiptButton, Locale7::El) => "Apodeixi Pigis",
        (Wave1Phrase::SourceReceiptButton, Locale7::Fr) => "Recu de Source",
        (Wave1Phrase::SourceReceiptButton, Locale7::De) => "Quellenbeleg",
        (Wave1Phrase::SourceReceiptButton, Locale7::Es) => "Recibo de Fuente",
        (Wave1Phrase::SourceReceiptButton, Locale7::Ru) => "Podtverzhdenie Istochnika",

        (Wave1Phrase::DecisionDeskTitle, Locale7::Tr) => "3 Secenekli Karar Masasi",
        (Wave1Phrase::DecisionDeskTitle, Locale7::En) => "3-Option Decision Desk",
        (Wave1Phrase::DecisionDeskTitle, Locale7::El) => "Grafeio Apofaseon 3 Epilogon",
        (Wave1Phrase::DecisionDeskTitle, Locale7::Fr) => "Bureau de Decision 3 Voies",
        (Wave1Phrase::DecisionDeskTitle, Locale7::De) => "3-Wege Entscheidungsdesk",
        (Wave1Phrase::DecisionDeskTitle, Locale7::Es) => "Mesa de Decision 3 Opciones",
        (Wave1Phrase::DecisionDeskTitle, Locale7::Ru) => "Panel Resheniy (3 Varianta)",
    }
}

const EXACT_ACRONYM_JARGON: [&str; 17] = [
    "CfC", "EFE", "HAL", "CBF", "Z3", "RAIM", "WSSE", "XTDB", "rmcp", "rkyv", "mmap", "wgpu",
    "redb", "SMT2", "ISA-18.2", "SCM", "BLAKE3",
];

const DISTINCTIVE_JARGON_SUBSTRINGS: [&str; 20] = [
    "P-bit",
    "Darwin",
    "E-Graph",
    "EGraph",
    "V-JEPA",
    "Topos",
    "Calyx",
    "AIXItl",
    "AIXI",
    "Active-Inf",
    "GlassWall",
    "P2P-60s",
    "Rerun",
    "GStreamer",
    "Kokoro",
    "ChaCha20",
    "clarabel",
    "good_lp",
    "vrp-core",
    "tantivy",
];

/// Returns the first offending technical/developer jargon token found in user-facing UI/prose text.
#[must_use]
pub fn find_forbidden_jargon(text: &str) -> Option<&'static str> {
    let lower = text.to_ascii_lowercase();
    for &pat in &DISTINCTIVE_JARGON_SUBSTRINGS {
        if lower.contains(&pat.to_ascii_lowercase()) {
            return Some(pat);
        }
    }
    for token in
        text.split(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '.' || c == '_'))
    {
        if token.is_empty() {
            continue;
        }
        for &acr in &EXACT_ACRONYM_JARGON {
            if token == acr {
                return Some(acr);
            }
        }
    }
    None
}

#[cfg(test)]
mod wave1_i18n_tests {
    use super::*;
    use crate::causal_scm::{isolate_isa182_first_out, AlarmKind, CausalInputs, OperationalAlarm};
    use crate::ledger::record_voyage_voucher_snapshot;
    use crate::spatial_opt::SpeedBunkerQpResult;
    use crate::vessel_compliance::{
        evaluate_decision_desk, format_captain_agent_briefing, DecisionContext,
        VesselComplianceSnapshot, WhatIfSliders,
    };

    #[test]
    fn all_wave1_phrases_are_jargon_free() {
        let keys = [
            Wave1Phrase::CalmCockpitHeader,
            Wave1Phrase::OfflineCacheBanner,
            Wave1Phrase::SlideToConfirmPrompt,
            Wave1Phrase::UndoCountdownLabel,
            Wave1Phrase::RehearsalActiveBanner,
            Wave1Phrase::SpatialPinPrompt,
            Wave1Phrase::ZeroFormIngestPrompt,
            Wave1Phrase::ShiftHandoverButton,
            Wave1Phrase::CaptainBriefButton,
            Wave1Phrase::WhatIfSlidersTitle,
            Wave1Phrase::SourceReceiptButton,
            Wave1Phrase::DecisionDeskTitle,
        ];
        let locales = [
            Locale7::Tr,
            Locale7::En,
            Locale7::El,
            Locale7::Fr,
            Locale7::De,
            Locale7::Es,
            Locale7::Ru,
        ];
        for k in keys {
            for loc in locales {
                let s = wave1_phrase(k, loc);
                assert!(
                    find_forbidden_jargon(s).is_none(),
                    "Forbidden jargon in {:?}/{:?}: {}",
                    k,
                    loc,
                    s
                );
            }
        }
    }

    #[test]
    fn decision_desk_and_captain_brief_match_insta_snapshots_with_zero_jargon() {
        let comp = VesselComplianceSnapshot::default();
        let first_out = isolate_isa182_first_out(&[OperationalAlarm {
            kind: AlarmKind::HeavySeaSwell,
            occurred_ms: 10,
            severity_pct: 45,
        }]);
        let ledger = record_voyage_voucher_snapshot(
            "AEGEAN-01",
            1770000000,
            2950000,
            920000,
            260000,
            180000,
        );
        let speed_qp = SpeedBunkerQpResult {
            optimal_leg1_speed_kn: 13.0,
            optimal_leg2_speed_kn: 13.8,
            objective_cost_usd: 120.0,
        };
        let ctx = DecisionContext {
            compliance: &comp,
            first_out: &first_out,
            ledger: &ledger,
            speed_qp: &speed_qp,
            h3_cell: 0x851e341bfffffff,
            base_inputs: CausalInputs::default(),
            cbf_max_speed_knots: 14.5,
            cbf_clamped: false,
            raim_spoofed: false,
        };
        let desk_tr = evaluate_decision_desk(&ctx, WhatIfSliders::default(), Locale7::Tr);
        let brief_tr = format_captain_agent_briefing(
            "M/V EGE STAR",
            "Izmir Alsancak",
            &desk_tr,
            &comp,
            Locale7::Tr,
        );
        let brief_en =
            format_captain_agent_briefing("M/V EGE STAR", "Piraeus", &desk_tr, &comp, Locale7::En);

        assert!(find_forbidden_jargon(&desk_tr.calm_banner).is_none());
        assert!(find_forbidden_jargon(&brief_tr).is_none());
        assert!(find_forbidden_jargon(&brief_en).is_none());

        insta::assert_snapshot!(
            brief_tr,
            @"
Sayin M/V EGE STAR Kaptani ve Izmir Alsancak Acentesi,
Onerilen seyir hizi 12.2 knot, varis sapmasi +1.1 saat.
Klas: DNV | P&I: Gard P&I | Mavi Kart: 4/4 (20 Subat yenilemesine 18 gun).
Gunluk net kazanc tahmini: 81045 USD/gun. Liman yanasmaya hazirdir.
"
        );
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UiPhrase {
    AppHeader,
    SentinelWarning,
    SentinelCalm,
    GlassWallTitle,
    HandoverSummary,
}

#[must_use]
pub const fn phrase(key: UiPhrase, locale: Locale7) -> &'static str {
    match (key, locale) {
        (UiPhrase::AppHeader, Locale7::Tr) => "CAELUS EGE DENIZ KOMUTA",
        (UiPhrase::AppHeader, Locale7::En) => "CAELUS AEGEAN COMMAND",
        (UiPhrase::AppHeader, Locale7::El) => "CAELUS AIGAIO DIOIKISI",
        (UiPhrase::AppHeader, Locale7::Fr) => "CAELUS EGEE COMMANDE",
        (UiPhrase::AppHeader, Locale7::De) => "CAELUS AGAIS KOMMANDO",
        (UiPhrase::AppHeader, Locale7::Es) => "CAELUS EGEO MANDO",
        (UiPhrase::AppHeader, Locale7::Ru) => "CAELUS EGEISKOE UPRAVLENIE",

        (UiPhrase::SentinelWarning, Locale7::Tr) => "OTONOM NOBETCI: AKTIF RISK",
        (UiPhrase::SentinelWarning, Locale7::En) => "SENTINEL: ACTIVE RISK",
        (UiPhrase::SentinelWarning, Locale7::El) => "FROUROS: ENERGOS KINDYNOS",
        (UiPhrase::SentinelWarning, Locale7::Fr) => "SENTINELLE: RISQUE ACTIF",
        (UiPhrase::SentinelWarning, Locale7::De) => "WACHTER: AKTIVES RISIKO",
        (UiPhrase::SentinelWarning, Locale7::Es) => "CENTINELA: RIESGO ACTIVO",
        (UiPhrase::SentinelWarning, Locale7::Ru) => "STRAZH: AKTIVNY RISK",

        (UiPhrase::SentinelCalm, Locale7::Tr) => "OTONOM NOBETCI: NOMINAL",
        (UiPhrase::SentinelCalm, Locale7::En) => "SENTINEL: NOMINAL",
        (UiPhrase::SentinelCalm, Locale7::El) => "FROUROS: OMALOS",
        (UiPhrase::SentinelCalm, Locale7::Fr) => "SENTINELLE: NOMINAL",
        (UiPhrase::SentinelCalm, Locale7::De) => "WACHTER: NOMINAL",
        (UiPhrase::SentinelCalm, Locale7::Es) => "CENTINELA: NOMINAL",
        (UiPhrase::SentinelCalm, Locale7::Ru) => "STRAZH: NORMA",

        (UiPhrase::GlassWallTitle, Locale7::Tr) => "Tek Yonlu Cam Duvar",
        (UiPhrase::GlassWallTitle, Locale7::En) => "One-Way Glass Wall",
        (UiPhrase::GlassWallTitle, Locale7::El) => "Monodromos Gyalinos Toichos",
        (UiPhrase::GlassWallTitle, Locale7::Fr) => "Paroi Verre Sens Unique",
        (UiPhrase::GlassWallTitle, Locale7::De) => "Einweg-Glaswand",
        (UiPhrase::GlassWallTitle, Locale7::Es) => "Muro Cristal Unidireccional",
        (UiPhrase::GlassWallTitle, Locale7::Ru) => "Odnostoronnyaya Stena",

        (UiPhrase::HandoverSummary, Locale7::Tr) => "60sn Vardiya Devir Ozeti",
        (UiPhrase::HandoverSummary, Locale7::En) => "60s Shift Handover Summary",
        (UiPhrase::HandoverSummary, Locale7::El) => "Perilipsi Bardias 60d",
        (UiPhrase::HandoverSummary, Locale7::Fr) => "Resume Releve 60s",
        (UiPhrase::HandoverSummary, Locale7::De) => "60s Schichtubergabe",
        (UiPhrase::HandoverSummary, Locale7::Es) => "Resumen Relevo 60s",
        (UiPhrase::HandoverSummary, Locale7::Ru) => "60s Svodka Smeny",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_seven_locales_have_non_empty_zero_em_dash_phrases() {
        let keys = [
            UiPhrase::AppHeader,
            UiPhrase::SentinelWarning,
            UiPhrase::SentinelCalm,
            UiPhrase::GlassWallTitle,
            UiPhrase::HandoverSummary,
        ];
        for loc in Locale7::ALL {
            for k in keys {
                let p = phrase(k, loc);
                assert!(!p.is_empty());
                assert!(!p.contains('\u{2014}'));
            }
            for stage in [
                GlassWallStage::PersonalWorkspace,
                GlassWallStage::IncubationShelf,
                GlassWallStage::FieldMission,
            ] {
                let s = stage.label(loc);
                assert!(!s.is_empty());
                assert!(!s.contains('\u{2014}'));
            }
        }
    }

    #[test]
    fn glass_wall_promotion_is_strictly_one_way() {
        let s0 = GlassWallStage::PersonalWorkspace;
        let s1 = s0.promote_one_way();
        let s2 = s1.promote_one_way();
        let s3 = s2.promote_one_way();
        assert_eq!(s1, GlassWallStage::IncubationShelf);
        assert_eq!(s2, GlassWallStage::FieldMission);
        assert_eq!(s3, GlassWallStage::FieldMission);
    }
}
