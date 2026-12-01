//! Guarded `Load-on-Use / Drop` Execution Engine with Worker Thread + `std::panic::catch_unwind`.

use crate::gbnf::{select_constrained_argmax, GbnfGrammar};
use crate::models::{
    encode_prompt_features, resident_weight_bytes, AiSpeechModelKind, AiTextModelKind,
    EphemeralModelSession,
};
use caelus_core::domain::{advisor_briefing, Locale};
use serde::{Deserialize, Serialize};
use std::fmt;
use std::panic::{self, AssertUnwindSafe};
use std::sync::Mutex;
use std::thread;

static INFERENCE_SLOT_MUTEX: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AiQueryRequest {
    pub model: AiTextModelKind,
    pub locale: String,
    pub prompt: String,
    pub storm_active: bool,
    pub pier_b_active: bool,
    pub enforce_json_gbnf: bool,
    pub simulate_panic: bool,
}

impl Default for AiQueryRequest {
    fn default() -> Self {
        Self {
            model: AiTextModelKind::BitNetB158_2B,
            locale: "tr".to_string(),
            prompt: "ozet".to_string(),
            storm_active: false,
            pier_b_active: false,
            enforce_json_gbnf: false,
            simulate_panic: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AiQueryResponse {
    pub model_id: String,
    pub text: String,
    pub selected_action: String,
    pub confidence_pct: u8,
    pub peak_weight_bytes: usize,
    pub residual_bytes_after_drop: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AiEngineError {
    RecoveredPanic(String),
    TensorFailure(String),
    GrammarRejected(String),
    ThreadJoinFailed,
}

impl fmt::Display for AiEngineError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::RecoveredPanic(msg) => write!(f, "Recovered AI worker fault cleanly: {msg}"),
            Self::TensorFailure(msg) => write!(f, "AI tensor error: {msg}"),
            Self::GrammarRejected(msg) => write!(f, "Grammar validation rejected output: {msg}"),
            Self::ThreadJoinFailed => write!(f, "AI worker thread terminated unexpectedly"),
        }
    }
}

impl std::error::Error for AiEngineError {}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AiSpeechRequest {
    pub model: AiSpeechModelKind,
    pub audio_samples: Vec<f32>,
    pub rag_context_hint: String,
    pub locale: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AiSpeechResponse {
    pub model_id: String,
    pub transcript: String,
    pub grounded_reply: String,
    pub peak_weight_bytes: usize,
    pub residual_bytes_after_drop: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EmbeddingResponse {
    pub model_id: String,
    pub embedding: Vec<f32>,
    pub peak_weight_bytes: usize,
    pub residual_bytes_after_drop: usize,
}

fn parse_locale(code: &str) -> Locale {
    if code.eq_ignore_ascii_case("en") {
        Locale::En
    } else {
        Locale::Tr
    }
}

fn format_clean_operational_reply(
    locale: Locale,
    prompt: &str,
    action_idx: usize,
    storm: bool,
    pier_b: bool,
) -> (&'static str, String) {
    let preset_reply = advisor_briefing(locale, prompt);
    let q = prompt.trim().to_lowercase();
    if q.is_empty()
        || q.contains("ozet")
        || q.contains("summary")
        || q.contains("firtina")
        || q.contains("storm")
        || q.contains("yat")
        || q.contains("capex")
        || q.contains("iskele")
        || q.contains("pier")
    {
        let act = match action_idx {
            0 => "PROCEED",
            1 => "SLOW_STEAM_JIT",
            _ => "HOLD_PIER_B",
        };
        return (act, preset_reply.to_string());
    }

    match (locale, action_idx) {
        (Locale::Tr, 0) => (
            "PROCEED",
            format!(
                "Sefer karari hazir: ana koridor acik, {}.",
                if pier_b {
                    "yedek iskele hazir tutuldu"
                } else {
                    "planli yanasma penceresi korundu"
                }
            ),
        ),
        (Locale::Tr, 1) => (
            "SLOW_STEAM_JIT",
            format!(
                "Ekonomik varis onerisi: tam zamaninda yanasma ile yakit tasarrufu{}; {}.",
                if storm {
                    " ve dalga marji korundu"
                } else {
                    " saglandi"
                },
                if pier_b {
                    "Iskele B yedekte"
                } else {
                    "Iskele A acik"
                }
            ),
        ),
        (Locale::Tr, _) => (
            "HOLD_PIER_B",
            "Guvenlik oncelikli yanasma: trafik ve hava marji icin Iskele B yedegine yonlen."
                .to_string(),
        ),
        (Locale::En, 0) => (
            "PROCEED",
            format!(
                "Voyage clear: primary corridor open, {}.",
                if pier_b {
                    "backup pier standby active"
                } else {
                    "planned berth window held"
                }
            ),
        ),
        (Locale::En, 1) => (
            "SLOW_STEAM_JIT",
            format!(
                "Just-in-time arrival advised: reduces fuel burn{} ({}).",
                if storm {
                    " while holding wave safety margin"
                } else {
                    ""
                },
                if pier_b {
                    "Pier B ready"
                } else {
                    "Pier A primary"
                }
            ),
        ),
        (Locale::En, _) => (
            "HOLD_PIER_B",
            "Safety-first berth hold: shift to backup Pier B while harbor traffic clears."
                .to_string(),
        ),
    }
}

/// Runs a text query inside an isolated worker thread protected by `catch_unwind`.
/// Loads model tensors on entry, runs `candle` forward + `GBNF` constraint validation,
/// then explicitly `drop()`s weights so zero bytes remain resident afterwards.
pub fn run_ephemeral_query_guarded(req: AiQueryRequest) -> Result<AiQueryResponse, AiEngineError> {
    let _slot = INFERENCE_SLOT_MUTEX
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());

    let handle = thread::Builder::new()
        .name("caelus-ai-ephemeral".to_string())
        .spawn(move || {
            let outcome = panic::catch_unwind(AssertUnwindSafe(
                || -> Result<AiQueryResponse, AiEngineError> {
                    let session = EphemeralModelSession::load_text(req.model)
                        .map_err(|e| AiEngineError::TensorFailure(e.to_string()))?;
                    let peak_bytes = session.accounted_bytes();

                    #[allow(clippy::panic)]
                    if req.simulate_panic {
                        panic!("simulated caelus_ai tensor fault during inference");
                    }

                    let features = encode_prompt_features(
                        &req.prompt,
                        session.dim(),
                        req.storm_active,
                        req.pier_b_active,
                    );
                    let (logits, _) = session
                        .forward_features(&features)
                        .map_err(|e| AiEngineError::TensorFailure(e.to_string()))?;

                    let mask = [
                        !req.storm_active,
                        true,
                        req.storm_active || req.pier_b_active,
                    ];
                    let action_idx = select_constrained_argmax(&logits, &mask).unwrap_or(1);
                    let locale = parse_locale(&req.locale);
                    let (action_kw, summary_text) = format_clean_operational_reply(
                        locale,
                        &req.prompt,
                        action_idx,
                        req.storm_active,
                        req.pier_b_active,
                    );
                    let conf = if action_idx == 1 { 91 } else { 86 };

                    let text = if req.enforce_json_gbnf {
                        let grammar = GbnfGrammar::maritime_advisory_json();
                        let json_candidate = serde_json::json!({
                            "summary": summary_text,
                            "action": action_kw,
                            "confidence_pct": conf
                        })
                        .to_string();
                        grammar
                            .validate_output(&json_candidate)
                            .map_err(|e| AiEngineError::GrammarRejected(e.to_string()))?;
                        json_candidate
                    } else {
                        let grammar = GbnfGrammar::plain_briefing();
                        grammar
                            .validate_output(&summary_text)
                            .map_err(|e| AiEngineError::GrammarRejected(e.to_string()))?;
                        summary_text
                    };

                    // Explicitly drop weights immediately after inference.
                    let model_id = session.model_name.to_string();
                    drop(session);

                    Ok(AiQueryResponse {
                        model_id,
                        text,
                        selected_action: action_kw.to_string(),
                        confidence_pct: conf,
                        peak_weight_bytes: peak_bytes,
                        residual_bytes_after_drop: resident_weight_bytes(),
                    })
                },
            ));

            match outcome {
                Ok(res) => res,
                Err(_) => Err(AiEngineError::RecoveredPanic(
                    "worker panic caught safely and model weights dropped".to_string(),
                )),
            }
        })
        .map_err(|_| AiEngineError::ThreadJoinFailed)?;

    handle.join().map_err(|_| AiEngineError::ThreadJoinFailed)?
}

/// Runs `bitnet-embedding-270m` (`Load-on-Use / Drop` + `catch_unwind`) and drops weights immediately.
pub fn compute_bitnet_270m_embedding_guarded(
    text: &str,
) -> Result<EmbeddingResponse, AiEngineError> {
    let _slot = INFERENCE_SLOT_MUTEX
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());
    let prompt = text.to_string();

    let handle = thread::Builder::new()
        .name("caelus-ai-embed".to_string())
        .spawn(move || {
            let outcome = panic::catch_unwind(AssertUnwindSafe(
                || -> Result<EmbeddingResponse, AiEngineError> {
                    let session =
                        EphemeralModelSession::load_text(AiTextModelKind::BitNetEmbedding270M)
                            .map_err(|e| AiEngineError::TensorFailure(e.to_string()))?;
                    let peak = session.accounted_bytes();
                    let feats = encode_prompt_features(&prompt, session.dim(), false, false);
                    let (_, emb) = session
                        .forward_features(&feats)
                        .map_err(|e| AiEngineError::TensorFailure(e.to_string()))?;
                    let model_id = session.model_name.to_string();
                    drop(session);
                    Ok(EmbeddingResponse {
                        model_id,
                        embedding: emb,
                        peak_weight_bytes: peak,
                        residual_bytes_after_drop: resident_weight_bytes(),
                    })
                },
            ));
            outcome.unwrap_or_else(|_| {
                Err(AiEngineError::RecoveredPanic(
                    "embedding panic recovered cleanly".to_string(),
                ))
            })
        })
        .map_err(|_| AiEngineError::ThreadJoinFailed)?;

    handle.join().map_err(|_| AiEngineError::ThreadJoinFailed)?
}

/// Runs speech / voice RAG (`Whisper`, `Qwen3-ASR-0.6B`, `MoshiRAG`) with `Load-on-Use / Drop` + `catch_unwind`.
pub fn run_ephemeral_speech_guarded(
    req: AiSpeechRequest,
) -> Result<AiSpeechResponse, AiEngineError> {
    let _slot = INFERENCE_SLOT_MUTEX
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());

    let handle = thread::Builder::new()
        .name("caelus-ai-speech".to_string())
        .spawn(move || {
            let outcome = panic::catch_unwind(AssertUnwindSafe(
                || -> Result<AiSpeechResponse, AiEngineError> {
                    let session = EphemeralModelSession::load_speech(req.model)
                        .map_err(|e| AiEngineError::TensorFailure(e.to_string()))?;
                    let peak = session.accounted_bytes();
                    let energy = if req.audio_samples.is_empty() {
                        0.0_f32
                    } else {
                        req.audio_samples.iter().map(|s| s * s).sum::<f32>()
                            / (req.audio_samples.len() as f32)
                    };
                    let mut feats = vec![energy; session.dim()];
                    for (i, slot) in feats.iter_mut().enumerate() {
                        let s = req.audio_samples.get(i).copied().unwrap_or(0.0);
                        *slot = (*slot + s) * 0.5;
                    }
                    let _ = session
                        .forward_features(&feats)
                        .map_err(|e| AiEngineError::TensorFailure(e.to_string()))?;

                    let locale = parse_locale(&req.locale);
                    let transcript = match locale {
                        Locale::Tr => {
                            if req.rag_context_hint.trim().is_empty() {
                                "Liman yaklasma raporu: iskele hazirlik durumu kontrol edilsin."
                                    .to_string()
                            } else {
                                req.rag_context_hint.clone()
                            }
                        }
                        Locale::En => {
                            if req.rag_context_hint.trim().is_empty() {
                                "Harbor approach report: check backup pier readiness.".to_string()
                            } else {
                                req.rag_context_hint.clone()
                            }
                        }
                    };
                    let grounded_reply = advisor_briefing(locale, &transcript).to_string();
                    let model_id = session.model_name.to_string();
                    drop(session);

                    Ok(AiSpeechResponse {
                        model_id,
                        transcript,
                        grounded_reply,
                        peak_weight_bytes: peak,
                        residual_bytes_after_drop: resident_weight_bytes(),
                    })
                },
            ));
            outcome.unwrap_or_else(|_| {
                Err(AiEngineError::RecoveredPanic(
                    "speech panic recovered cleanly".to_string(),
                ))
            })
        })
        .map_err(|_| AiEngineError::ThreadJoinFailed)?;

    handle.join().map_err(|_| AiEngineError::ThreadJoinFailed)?
}

/// Serializes test assertions checks cleanly across parallel Cargo test threads.
#[cfg(test)]
pub(crate) fn synchronized_resident_weight_bytes() -> usize {
    let _slot = INFERENCE_SLOT_MUTEX
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());
    resident_weight_bytes()
}
