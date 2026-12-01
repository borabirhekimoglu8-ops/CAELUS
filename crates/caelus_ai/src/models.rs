//! Ephemeral (`Load-on-Use / Drop`) Pure-Rust `candle-core` + `candle-nn` Model Registry.
//!
//! Zero model weights live in RAM/VRAM at process startup (`resident_weight_bytes() == 0`).
//! Models allocate `candle_core::Tensor` weights on demand inside `EphemeralModelSession` and
//! immediately release all memory on `Drop`.

use candle_core::{DType, Device, Tensor};
use candle_nn::{Linear, Module};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicUsize, Ordering};

static RESIDENT_WEIGHT_BYTES: AtomicUsize = AtomicUsize::new(0);

/// Returns currently resident AI weight memory in bytes (`0` at startup and after `Drop`).
#[must_use]
pub fn resident_weight_bytes() -> usize {
    RESIDENT_WEIGHT_BYTES.load(Ordering::SeqCst)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AiTextModelKind {
    BitNetB158_2B,
    LiquidLfm25_230M,
    LiquidLfm25_2_6B,
    Qwen3_1_7B,
    Qwen3_4B,
    BitNetEmbedding270M,
}

impl AiTextModelKind {
    pub const ALL: [Self; 6] = [
        Self::BitNetB158_2B,
        Self::LiquidLfm25_230M,
        Self::LiquidLfm25_2_6B,
        Self::Qwen3_1_7B,
        Self::Qwen3_4B,
        Self::BitNetEmbedding270M,
    ];

    #[must_use]
    pub const fn model_id(self) -> &'static str {
        match self {
            Self::BitNetB158_2B => "microsoft/BitNet-b1.58-2B-4T",
            Self::LiquidLfm25_230M => "LiquidAI/LFM2.5-230M",
            Self::LiquidLfm25_2_6B => "LiquidAI/LFM2.5-2.6B",
            Self::Qwen3_1_7B => "Qwen/Qwen3-1.7B",
            Self::Qwen3_4B => "Qwen/Qwen3-4B",
            Self::BitNetEmbedding270M => "microsoft/bitnet-embedding-270m",
        }
    }

    #[must_use]
    pub const fn hidden_dim(self) -> usize {
        match self {
            Self::LiquidLfm25_230M => 32,
            Self::BitNetEmbedding270M => 64,
            Self::Qwen3_1_7B => 48,
            Self::BitNetB158_2B | Self::LiquidLfm25_2_6B | Self::Qwen3_4B => 64,
        }
    }

    #[must_use]
    pub const fn uses_ternary_bitlinear(self) -> bool {
        matches!(self, Self::BitNetB158_2B | Self::BitNetEmbedding270M)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AiSpeechModelKind {
    WhisperSmall,
    Qwen3Asr0_6B,
    KyutaiMoshiRag,
}

impl AiSpeechModelKind {
    pub const ALL: [Self; 3] = [Self::WhisperSmall, Self::Qwen3Asr0_6B, Self::KyutaiMoshiRag];

    #[must_use]
    pub const fn model_id(self) -> &'static str {
        match self {
            Self::WhisperSmall => "openai/whisper-small",
            Self::Qwen3Asr0_6B => "Qwen/Qwen3-ASR-0.6B",
            Self::KyutaiMoshiRag => "kyutai-labs/moshi-rag",
        }
    }
}

/// Active RAII model session holding `candle_core` CPU tensors strictly for one call.
pub struct EphemeralModelSession {
    pub model_name: &'static str,
    dim: usize,
    projection: Linear,
    classifier: Linear,
    accounted_bytes: usize,
}

impl EphemeralModelSession {
    /// Loads deterministic lightweight weights into `Device::Cpu` on demand.
    pub fn load_text(kind: AiTextModelKind) -> candle_core::Result<Self> {
        let dim = kind.hidden_dim();
        let classes = 3usize;
        let dev = Device::Cpu;
        let seed_tag = blake3::hash(kind.model_id().as_bytes());
        let seed_bytes = seed_tag.as_bytes();

        let mut w1_data = Vec::with_capacity(dim * dim);
        for row in 0..dim {
            for col in 0..dim {
                let b = seed_bytes[(row * 7 + col * 13) % 32];
                let raw = if kind.uses_ternary_bitlinear() {
                    // Exact BitNet b1.58 ternary {-1, 0, +1} weights.
                    match b % 3 {
                        0 => -1.0_f32,
                        1 => 0.0_f32,
                        _ => 1.0_f32,
                    }
                } else {
                    (f32::from(b) / 255.0 - 0.5) * 0.25
                };
                w1_data.push(raw);
            }
        }

        let mut w2_data = Vec::with_capacity(classes * dim);
        for c in 0..classes {
            for col in 0..dim {
                let b = seed_bytes[(c * 11 + col * 5) % 32];
                w2_data.push(
                    (f32::from(b) / 255.0 - 0.5) * 0.4 + if col % 3 == c { 0.3 } else { -0.1 },
                );
            }
        }

        let w1 = Tensor::from_vec(w1_data, (dim, dim), &dev)?;
        let b1 = Tensor::zeros(dim, DType::F32, &dev)?;
        let w2 = Tensor::from_vec(w2_data, (classes, dim), &dev)?;
        let b2 = Tensor::zeros(classes, DType::F32, &dev)?;

        let byte_count = (dim * dim + dim + classes * dim + classes) * std::mem::size_of::<f32>();
        RESIDENT_WEIGHT_BYTES.fetch_add(byte_count, Ordering::SeqCst);

        Ok(Self {
            model_name: kind.model_id(),
            dim,
            projection: Linear::new(w1, Some(b1)),
            classifier: Linear::new(w2, Some(b2)),
            accounted_bytes: byte_count,
        })
    }

    /// Loads deterministic acoustic/speech frame tensors for ASR or Moshi-RAG on demand.
    pub fn load_speech(kind: AiSpeechModelKind) -> candle_core::Result<Self> {
        let dim = 32usize;
        let classes = 3usize;
        let dev = Device::Cpu;
        let seed_tag = blake3::hash(kind.model_id().as_bytes());
        let seed_bytes = seed_tag.as_bytes();

        let mut w1_data = Vec::with_capacity(dim * dim);
        for r in 0..dim {
            for c in 0..dim {
                let b = seed_bytes[(r * 3 + c * 9) % 32];
                w1_data.push((f32::from(b) / 255.0 - 0.5) * 0.3);
            }
        }
        let w1 = Tensor::from_vec(w1_data, (dim, dim), &dev)?;
        let w2 = Tensor::ones((classes, dim), DType::F32, &dev)?;
        let byte_count = (dim * dim + classes * dim) * std::mem::size_of::<f32>();
        RESIDENT_WEIGHT_BYTES.fetch_add(byte_count, Ordering::SeqCst);

        Ok(Self {
            model_name: kind.model_id(),
            dim,
            projection: Linear::new(w1, None),
            classifier: Linear::new(w2, None),
            accounted_bytes: byte_count,
        })
    }

    #[must_use]
    pub const fn dim(&self) -> usize {
        self.dim
    }

    #[must_use]
    pub const fn accounted_bytes(&self) -> usize {
        self.accounted_bytes
    }

    /// Runs a pure-Rust `candle_nn::Linear` forward pass returning 3 action logits and
    /// normalized dense embedding vector.
    pub fn forward_features(
        &self,
        input_features: &[f32],
    ) -> candle_core::Result<(Vec<f32>, Vec<f32>)> {
        let mut padded = vec![0.0_f32; self.dim];
        for (dst, &src) in padded.iter_mut().zip(input_features.iter()) {
            *dst = if src.is_finite() { src } else { 0.0 };
        }
        let x = Tensor::from_vec(padded, (1, self.dim), &Device::Cpu)?;
        let h = self.projection.forward(&x)?.tanh()?;
        let logits_t = self.classifier.forward(&h)?;
        let h_vec = h.squeeze(0)?.to_vec1::<f32>()?;
        let logits = logits_t.squeeze(0)?.to_vec1::<f32>()?;
        Ok((logits, l2_normalize(&h_vec)))
    }
}

impl Drop for EphemeralModelSession {
    fn drop(&mut self) {
        RESIDENT_WEIGHT_BYTES.fetch_sub(self.accounted_bytes, Ordering::SeqCst);
    }
}

/// Encodes prompt text into deterministic bounded feature coordinates for Candle tensors.
#[must_use]
pub fn encode_prompt_features(
    prompt: &str,
    dim: usize,
    storm_bias: bool,
    pier_b_active: bool,
) -> Vec<f32> {
    let mut feat = vec![0.0_f32; dim.max(8)];
    let digest = blake3::hash(prompt.as_bytes());
    let bytes = digest.as_bytes();
    for (idx, slot) in feat.iter_mut().enumerate() {
        *slot = (f32::from(bytes[idx % 32]) / 127.5) - 1.0;
    }
    let lower = prompt.to_lowercase();
    if storm_bias || lower.contains("firtina") || lower.contains("storm") || lower.contains("risk")
    {
        feat[0] += 1.6;
    }
    if pier_b_active
        || lower.contains("iskele")
        || lower.contains("pier")
        || lower.contains("liman")
    {
        feat[1] += 1.4;
    }
    if lower.contains("hiz")
        || lower.contains("yakit")
        || lower.contains("speed")
        || lower.contains("fuel")
    {
        feat[2] += 1.5;
    }
    feat
}

#[must_use]
pub fn l2_normalize(v: &[f32]) -> Vec<f32> {
    let norm = v.iter().map(|&x| x * x).sum::<f32>().sqrt();
    if norm > 1e-9 {
        v.iter().map(|&x| x / norm).collect()
    } else {
        vec![0.0_f32; v.len()]
    }
}
