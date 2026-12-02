//! Local Voice Command (`whisper.cpp` + Wake-Word), On-Device OCR Manifest Injection,
//! Automated Official Correspondence (`TR` / `EN` / `EL`), and Zero-Cloud Operational Memory Vault
//! (Items 66, 67, 68, 73).

use caelus_core::normalization::normalize_multilingual_text;
use caelus_core::units::{canonical_caelus_uid, validate_imo_number};
use caelus_hybrid_db::arrow_bridge::SpatialIntentActionType;
use caelus_hybrid_db::HybridMaritimeKernel;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::process::Command;
use uuid::Uuid;

pub const WAKE_WORDS: &[&str] = &["CAELUS", "KAPTAN", "BRIDGE"];
pub const OPERATIONAL_MEMORY_PAGE_ID: u32 = 0;

/// Item 66: Local Voice Command (`whisper.cpp` + Wake-Word).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LocalVoiceCommandInput {
    /// 16 kHz mono PCM samples normalized to `[-1.0, 1.0]`.
    pub pcm_16khz: Vec<f32>,
    /// Optional WAV file on local disk passed to `whisper.cpp` CLI when installed.
    pub local_wav_path: Option<String>,
    /// Optional pre-decoded local transcript token stream from hardware ASR / wake-word DSP.
    pub local_dsp_transcript_hint: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LocalVoiceCommandResult {
    pub wake_word_detected: bool,
    pub rms_energy: f32,
    pub transcript: String,
    pub mapped_intent: Option<SpatialIntentActionType>,
    pub backend_used: String,
}

/// Evaluates PCM acoustic energy + Wake-Word gate and invokes local `whisper.cpp` (`WHISPER_CPP_BIN`
/// and `WHISPER_MODEL_PATH`) on demand when present, immediately exiting so zero model bytes remain
/// resident in RAM (`Zero-Internet / Offline-First`, Item 66).
pub fn process_local_voice_command(input: &LocalVoiceCommandInput) -> LocalVoiceCommandResult {
    let rms_energy = if input.pcm_16khz.is_empty() {
        0.0
    } else {
        let sum_sq: f32 = input
            .pcm_16khz
            .iter()
            .filter(|v| v.is_finite())
            .map(|v| v * v)
            .sum();
        (sum_sq / (input.pcm_16khz.len() as f32)).sqrt()
    };

    // Attempt local `whisper.cpp` CLI execution if both binary and GGUF/GGML model exist locally
    let mut backend_used = "LOCAL_DSP_GRAMMAR".to_string();
    let mut raw_transcript = String::new();

    if let (Ok(bin_path), Ok(model_path), Some(ref wav)) = (
        std::env::var("WHISPER_CPP_BIN"),
        std::env::var("WHISPER_MODEL_PATH"),
        &input.local_wav_path,
    ) {
        if Path::new(&bin_path).is_file()
            && Path::new(&model_path).is_file()
            && Path::new(wav).is_file()
        {
            if let Ok(out) = Command::new(&bin_path)
                .args(["-m", &model_path, "-f", wav, "-nt", "-np"])
                .output()
            {
                if out.status.success() {
                    raw_transcript = String::from_utf8_lossy(&out.stdout).trim().to_string();
                    backend_used = "WHISPER_CPP_LOCAL_SUBPROCESS".to_string();
                }
            }
        }
    }

    if raw_transcript.is_empty() {
        if let Some(ref hint) = input.local_dsp_transcript_hint {
            raw_transcript = hint.trim().to_string();
        }
    }

    let norm = normalize_multilingual_text(&raw_transcript);
    let wake_word_detected = rms_energy >= 0.015
        && WAKE_WORDS
            .iter()
            .any(|w| norm.starts_with(w) || norm.contains(w));

    let mapped_intent = if !wake_word_detected {
        None
    } else if norm.contains("4D") || norm.contains("ZAMAN") || norm.contains("SCRUB") {
        Some(SpatialIntentActionType::Scrub4D)
    } else if norm.contains("CPA") || norm.contains("CATISMA") || norm.contains("VECTOR") {
        Some(SpatialIntentActionType::CpaVector)
    } else if norm.contains("KRIZ") || norm.contains("CRISIS") || norm.contains("ACIL") {
        Some(SpatialIntentActionType::CrisisTriage)
    } else if norm.contains("KATMAN") || norm.contains("LAYER") {
        Some(SpatialIntentActionType::EphemeralLayer)
    } else {
        Some(SpatialIntentActionType::Briefing)
    };

    LocalVoiceCommandResult {
        wake_word_detected,
        rms_energy,
        transcript: raw_transcript,
        mapped_intent,
        backend_used,
    }
}

/// Item 67: On-Device OCR Manifest Injection.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ExtractedOcrManifest {
    pub document_sha256: String,
    pub vessel_uid: Uuid,
    pub imo: u32,
    pub pax_count: u32,
    pub declared_draft_m: f32,
    pub origin_unlocode: Option<String>,
    pub dest_unlocode: Option<String>,
}

/// Parses structured maritime manifest fields (`IMO`, `PAX`, `DRAFT`, `FROM`, `TO`) from on-device OCR text,
/// validates the 7-digit IMO check digit, and indexes the document in DuckDB's hybrid vector index!
pub fn inject_ocr_manifest_on_device(
    kernel: &mut HybridMaritimeKernel,
    ocr_raw_text: &str,
    now_ms: i64,
) -> Result<ExtractedOcrManifest, String> {
    if ocr_raw_text.trim().is_empty() {
        return Err("empty OCR manifest text rejected".to_string());
    }
    let document_sha256 = hex::encode(Sha256::digest(ocr_raw_text.as_bytes()));
    let norm = normalize_multilingual_text(ocr_raw_text);
    let tokens: Vec<&str> = norm.split_whitespace().collect();

    let mut imo_opt: Option<u32> = None;
    let mut pax_count: u32 = 0;
    let mut draft_opt: Option<f32> = None;
    let mut origin_unlocode: Option<String> = None;
    let mut dest_unlocode: Option<String> = None;

    for i in 0..tokens.len() {
        match tokens[i] {
            "IMO" => {
                if let Some(next) = tokens.get(i + 1) {
                    if let Ok(parsed) = next.parse::<u32>() {
                        if validate_imo_number(parsed).is_ok() {
                            imo_opt = Some(parsed);
                        }
                    }
                }
            }
            "PAX" | "PASSENGERS" | "YOLCU" => {
                if let Some(next) = tokens.get(i + 1) {
                    if let Ok(p) = next.parse::<u32>() {
                        pax_count = p;
                    }
                }
            }
            "DRAFT" | "DRAUGHT" | "CEKIM" => {
                // Support decimal draft extracted from raw text directly
                if let Some(val) = extract_float_after_keyword(
                    ocr_raw_text,
                    &["DRAFT", "DRAUGHT", "CEKIM", "ÇEKİM"],
                ) {
                    draft_opt = Some(val);
                }
            }
            "ORIGIN" | "FROM" | "CIKIS" => {
                if let Some(&loc) = tokens.get(i + 1) {
                    if loc.len() == 5 {
                        origin_unlocode = Some(loc.to_string());
                    }
                }
            }
            "DEST" | "TO" | "VARIS" => {
                if let Some(&loc) = tokens.get(i + 1) {
                    if loc.len() == 5 {
                        dest_unlocode = Some(loc.to_string());
                    }
                }
            }
            _ => {}
        }
    }

    let imo = imo_opt
        .ok_or_else(|| "OCR manifest missing valid 7-digit IMO check-digit number".to_string())?;
    let declared_draft_m =
        draft_opt.ok_or_else(|| "OCR manifest missing declared DRAFT value".to_string())?;
    if !declared_draft_m.is_finite() || !(0.5..=32.0).contains(&declared_draft_m) {
        return Err("OCR manifest declared_draft_m out of valid physical bounds".to_string());
    }

    let vessel_uid = canonical_caelus_uid("vessel", &format!("IMO:{imo}"));
    let doc_id = format!("OCR_MANIFEST_{}", &document_sha256[..16]);
    kernel.duckdb.index_hybrid_document(
        &doc_id,
        vessel_uid,
        "OCR_MANIFEST",
        "FAL_FORM_1_6",
        now_ms,
        None,
        ocr_raw_text,
        now_ms,
    )?;

    Ok(ExtractedOcrManifest {
        document_sha256,
        vessel_uid,
        imo,
        pax_count,
        declared_draft_m,
        origin_unlocode,
        dest_unlocode,
    })
}

fn extract_float_after_keyword(raw: &str, keywords: &[&str]) -> Option<f32> {
    let upper = raw.to_uppercase();
    for kw in keywords {
        if let Some(pos) = upper.find(kw) {
            let tail = &upper[pos + kw.len()..];
            let cleaned: String = tail
                .chars()
                .skip_while(|c| !c.is_ascii_digit())
                .take_while(|c| c.is_ascii_digit() || *c == '.' || *c == ',')
                .map(|c| if c == ',' { '.' } else { c })
                .collect();
            if let Ok(v) = cleaned.parse::<f32>() {
                return Some(v);
            }
        }
    }
    None
}

/// Item 68: Automated Official Correspondence Generator (`TR` / `EN` / `EL`) for
/// Port Berthing, Customs Clearance, Bunkering Notice, and Sea Protest / Dispute Letters.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CorrespondenceLocale {
    Tr,
    En,
    El,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum CorrespondenceLetterKind {
    #[default]
    PortBerthing,
    CustomsClearance,
    BunkeringNotice,
    DisputeProtest,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CorrespondenceParams {
    pub locale: CorrespondenceLocale,
    #[serde(default)]
    pub letter_kind: CorrespondenceLetterKind,
    pub vessel_name: String,
    pub imo: u32,
    pub port_authority_name: String,
    pub un_locode: String,
    pub berth_code: String,
    pub vessel_draft_m: f32,
    pub pax_count: u32,
    pub eta_utc_iso: String,
    pub cited_uids: Vec<Uuid>,
    pub z3_proof_sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OfficialCorrespondenceDocument {
    pub letter_kind: CorrespondenceLetterKind,
    pub subject: String,
    pub body: String,
    pub cited_uids: Vec<Uuid>,
    pub document_sha256: String,
}

/// Generates deterministic, citation-bound official port, customs, bunkering, and dispute
/// correspondence in Turkish, English, or Greek (Item 68).
pub fn generate_official_correspondence(
    kernel: &HybridMaritimeKernel,
    params: &CorrespondenceParams,
) -> Result<OfficialCorrespondenceDocument, String> {
    let _ = validate_imo_number(params.imo).map_err(|e| e.to_string())?;
    if params.cited_uids.is_empty() {
        return Err("official correspondence requires verified cited_uids".to_string());
    }
    for uid in &params.cited_uids {
        if !kernel.kuzu.contains_uid(uid) {
            return Err(format!(
                "correspondence cited UID {uid} missing from ontology"
            ));
        }
    }
    let proof_short = if params.z3_proof_sha256.len() >= 12 {
        &params.z3_proof_sha256[..12]
    } else {
        &params.z3_proof_sha256
    };

    let (title_tr, action_tr, title_en, action_en, title_el, action_el) = match params.letter_kind {
        CorrespondenceLetterKind::PortBerthing => (
            "RESMI YANASMA BILDIRIMI",
            "rihtimina yanasim ve LCB (Liman Cikis Belgesi) plani",
            "OFFICIAL PORT BERTHING NOTICE",
            "berthing and harbor clearance operation",
            "ΕΠΙΣΗΜΗ ΑΝΑΓΓΕΛΙΑ ΚΑΤΑΠΛΟΥ ΚΑΙ ΠΡΟΣΔΕΣΗΣ",
            "διαδικασία κατάπλου και πρόσδεσης",
        ),
        CorrespondenceLetterKind::CustomsClearance => (
            "GUMRUK MUHAFAZA VE MANIFESTO BEYANI",
            "gumruk giris-cikis kontrolu ve FAL Form 1-6 yolcu/yuk beyani",
            "OFFICIAL CUSTOMS CLEARANCE & MANIFEST DECLARATION",
            "customs inward/outward clearance and FAL manifest filing",
            "ΔΗΛΩΣΗ ΤΕΛΩΝΕΙΑΚΟΥ ΕΛΕΓΧΟΥ ΚΑΙ ΔΗΛΩΤΙΚΟΥ",
            "τελωνειακή διασάφηση και έλεγχος δηλωτικού",
        ),
        CorrespondenceLetterKind::BunkeringNotice => (
            "YAKIT IKMAL (BUNKERING) EMNIYET BILDIRIMI",
            "MARPOL Ek-VI kapsaminda yakit ikmal (bunkering) emniyet operasyonu",
            "OFFICIAL BUNKERING SAFETY & MARPOL ANNEX VI NOTICE",
            "MARPOL Annex VI compliant marine fuel bunkering operation",
            "ΑΝΑΓΓΕΛΙΑ ΠΕΤΡΕΛΑΙΕΥΣΗΣ (BUNKERING) MARPOL VI",
            "ασφαλής επιχείρηση πετρελαίευσης βάσει MARPOL VI",
        ),
        CorrespondenceLetterKind::DisputeProtest => (
            "DENIZ RAPORU VE RESMI ITIRAZ / PROTESTO MEKTUBU",
            "operasyonel gecikme / uyusmazlik kapsaminda resmi deniz protestosu (Note of Protest)",
            "OFFICIAL SEA PROTEST & OPERATIONAL DISPUTE NOTICE",
            "formal Note of Protest and reservation of maritime rights",
            "ΕΠΙΣΗΜΗ ΝΑΥΤΙΚΗ ΔΙΑΜΑΡΤΥΡΙΑ (NOTE OF PROTEST)",
            "επίσημη ναυτική διαμαρτυρία και επιφύλαξη δικαιωμάτων",
        ),
    };

    let (subject, body) = match params.locale {
        CorrespondenceLocale::Tr => (
            format!(
                "{title_tr}: {} (IMO {}) - {} ({})",
                params.vessel_name, params.imo, params.un_locode, params.berth_code
            ),
            format!(
                "Sayin {},\n\n\
                 {} (IMO {}) gemisinin {} UTC tarihinde {} ({}) sahasinda icra edecegi {} \
                 CAELUS Z3 bicimsel emniyet dogrulamasindan (Kanit: {}) gecmistir.\n\
                 Beyan Edilen Su Cekimi: {:.2} m | Manifesto Kaydi: {} kisi.\n\
                 Gereginin yapilmasini arz ederiz.",
                params.port_authority_name,
                params.vessel_name,
                params.imo,
                params.eta_utc_iso,
                params.un_locode,
                params.berth_code,
                action_tr,
                proof_short,
                params.vessel_draft_m,
                params.pax_count
            ),
        ),
        CorrespondenceLocale::En => (
            format!(
                "{title_en}: {} (IMO {}) - {} ({})",
                params.vessel_name, params.imo, params.un_locode, params.berth_code
            ),
            format!(
                "To {},\n\n\
                 Please be advised that vessel {} (IMO {}) scheduled at {} ({}) on {} UTC for {} \
                 has been formally verified under CAELUS Z3 safety invariants (Proof: {}).\n\
                 Declared Draft: {:.2} m | Manifest Count: {}.\n\
                 Respectfully submitted.",
                params.port_authority_name,
                params.vessel_name,
                params.imo,
                params.un_locode,
                params.berth_code,
                params.eta_utc_iso,
                action_en,
                proof_short,
                params.vessel_draft_m,
                params.pax_count
            ),
        ),
        CorrespondenceLocale::El => (
            format!(
                "{title_el}: {} (IMO {}) - {} ({})",
                params.vessel_name, params.imo, params.un_locode, params.berth_code
            ),
            format!(
                "Προς {},\n\n\
                 Γνωστοποιείται ότι για το πλοίο {} (IMO {}) στον λιμένα {} \
                 (Προβλήτας {}) στις {} UTC η {} επαληθεύτηκε τυπικά μέσω Z3 (Απόδειξη: {}).\n\
                 Δηλωθέν Βύθισμα: {:.2} m | Δηλωτικό: {}.\n\
                 Μετά τιμής.",
                params.port_authority_name,
                params.vessel_name,
                params.imo,
                params.un_locode,
                params.berth_code,
                params.eta_utc_iso,
                action_el,
                proof_short,
                params.vessel_draft_m,
                params.pax_count
            ),
        ),
    };

    let document_sha256 = hex::encode(Sha256::digest(format!("{subject}\n{body}").as_bytes()));
    Ok(OfficialCorrespondenceDocument {
        letter_kind: params.letter_kind,
        subject,
        body,
        cited_uids: params.cited_uids.clone(),
        document_sha256,
    })
}

/// Item 73: Zero-Cloud Operational Memory persisted strictly inside AES-256-GCM Page Vault.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ZeroCloudOperationalMemory {
    pub active_operator_role: String,
    pub preferred_locale: String,
    pub pinned_entity_uids: Vec<Uuid>,
    pub last_verified_intent_id: Option<Uuid>,
    pub updated_at_ms: i64,
}

pub fn save_operational_memory_encrypted(
    kernel: &HybridMaritimeKernel,
    mem: &ZeroCloudOperationalMemory,
) -> Result<(), String> {
    kernel
        .vault
        .put_json(OPERATIONAL_MEMORY_PAGE_ID, mem)
        .map_err(|e| e.to_string())
}

pub fn load_operational_memory_encrypted(
    kernel: &HybridMaritimeKernel,
) -> Result<ZeroCloudOperationalMemory, String> {
    kernel
        .vault
        .get_json(OPERATIONAL_MEMORY_PAGE_ID)
        .map_err(|e| e.to_string())
}
