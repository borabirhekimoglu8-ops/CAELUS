#![forbid(unsafe_code)]
#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

//! CAELUS OS Pure-Rust Edge AI & Speech Crate (`Load-on-Use / Drop` + `catch_unwind`).
//!
//! Uses `candle-core` + `candle-nn` + constrained `GBNF` decoding. Zero model weights stay
//! resident at idle (`resident_weight_bytes() == 0`). Optional `--features nvidia-cuda` enables
//! server/workstation `cuOpt`, `PhysicsNeMo`, and `Cosmos` test-scenario bridges while leaving
//! default Intel iGPU ThinkPad builds completely free of CUDA dependencies.

#[cfg(feature = "nvidia-cuda")]
pub mod cuda_bridge;
pub mod engine;
pub mod gbnf;
pub mod models;

pub use engine::{
    compute_bitnet_270m_embedding_guarded, run_ephemeral_query_guarded,
    run_ephemeral_speech_guarded, AiEngineError, AiQueryRequest, AiQueryResponse, AiSpeechRequest,
    AiSpeechResponse, EmbeddingResponse,
};
pub use gbnf::{apply_gbnf_logit_mask, select_constrained_argmax, GbnfError, GbnfGrammar};
pub use models::{
    resident_weight_bytes, AiSpeechModelKind, AiTextModelKind, EphemeralModelSession,
};

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::synchronized_resident_weight_bytes;
    use caelus_core::i18n_seven::find_forbidden_jargon;

    #[test]
    fn startup_idle_zero_weights_and_all_models_drop_to_zero() {
        assert_eq!(synchronized_resident_weight_bytes(), 0);

        for kind in [
            AiTextModelKind::BitNetB158_2B,
            AiTextModelKind::LiquidLfm25_230M,
            AiTextModelKind::LiquidLfm25_2_6B,
            AiTextModelKind::Qwen3_1_7B,
            AiTextModelKind::Qwen3_4B,
        ] {
            let res = run_ephemeral_query_guarded(AiQueryRequest {
                model: kind,
                locale: "tr".to_string(),
                prompt: "firtina iskele ozet".to_string(),
                storm_active: true,
                pier_b_active: true,
                enforce_json_gbnf: true,
                simulate_panic: false,
            });
            assert!(res.is_ok(), "query failed for {:?}", kind);
            if let Ok(ok) = res {
                assert!(ok.peak_weight_bytes > 0);
                assert_eq!(ok.residual_bytes_after_drop, 0);
                let hits = find_forbidden_jargon(&ok.text);
                assert!(hits.is_none(), "jargon leaked: {:?}", hits);
            }
        }

        let emb = compute_bitnet_270m_embedding_guarded("Seferihisar Samos ferry port");
        assert!(emb.is_ok());
        if let Ok(e) = emb {
            assert_eq!(e.embedding.len(), 64);
            assert_eq!(e.residual_bytes_after_drop, 0);
            let norm: f32 = e.embedding.iter().map(|x| x * x).sum::<f32>().sqrt();
            assert!((norm - 1.0).abs() < 1e-4);
        }

        for sp in AiSpeechModelKind::ALL {
            let sp_res = run_ephemeral_speech_guarded(AiSpeechRequest {
                model: sp,
                audio_samples: vec![0.1, -0.2, 0.4, 0.3],
                rag_context_hint: "Iskele B hazir".to_string(),
                locale: "tr".to_string(),
            });
            assert!(sp_res.is_ok());
            if let Ok(sr) = sp_res {
                assert_eq!(sr.residual_bytes_after_drop, 0);
                assert!(find_forbidden_jargon(&sr.grounded_reply).is_none());
            }
        }

        assert_eq!(synchronized_resident_weight_bytes(), 0);
    }

    #[test]
    fn simulated_panic_is_caught_via_catch_unwind_and_weights_drop_to_zero() {
        let res = run_ephemeral_query_guarded(AiQueryRequest {
            model: AiTextModelKind::BitNetB158_2B,
            simulate_panic: true,
            ..AiQueryRequest::default()
        });
        assert!(matches!(res, Err(AiEngineError::RecoveredPanic(_))));
        assert_eq!(synchronized_resident_weight_bytes(), 0);
    }

    #[test]
    fn gbnf_grammar_constrains_and_validates() {
        let parsed = GbnfGrammar::parse("test", "root ::= \"{\" \"ok\" \"}\"");
        assert!(parsed.is_ok());
        let masked = apply_gbnf_logit_mask(&[0.2, 3.5, 4.1], &[true, true, false]);
        assert!(!masked[2].is_finite());
        assert_eq!(
            select_constrained_argmax(&[0.2, 3.5, 4.1], &[true, true, false]),
            Some(1)
        );
    }
}
