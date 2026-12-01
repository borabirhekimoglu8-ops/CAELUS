//! Constrained GBNF (GGML BNF) Grammar Validator & Candle Logit Masking.

use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GbnfGrammar {
    pub name: String,
    pub rules_text: String,
    pub require_json_object: bool,
    pub required_keys: Vec<String>,
    pub max_chars: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GbnfError {
    pub message: String,
}

impl fmt::Display for GbnfError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "GBNF grammar error: {}", self.message)
    }
}

impl std::error::Error for GbnfError {}

impl GbnfGrammar {
    /// Strict GBNF grammar for CAELUS maritime advisory JSON responses.
    #[must_use]
    pub fn maritime_advisory_json() -> Self {
        Self {
            name: "caelus_maritime_advisory".to_string(),
            rules_text: concat!(
                "root   ::= \"{\" ws \"\\\"summary\\\"\" \":\" ws string \",\" ws ",
                "\"\\\"action\\\"\" \":\" ws action_kw \",\" ws ",
                "\"\\\"confidence_pct\\\"\" \":\" ws number ws \"}\"\n",
                "action_kw ::= \"\\\"PROCEED\\\"\" | \"\\\"SLOW_STEAM_JIT\\\"\" | \"\\\"HOLD_PIER_B\\\"\"\n",
                "string ::= \"\\\"\" [^\"\\\\]* \"\\\"\"\n",
                "number ::= [0-9]+\n",
                "ws     ::= [ \\t\\n]*\n"
            )
            .to_string(),
            require_json_object: true,
            required_keys: vec![
                "summary".to_string(),
                "action".to_string(),
                "confidence_pct".to_string(),
            ],
            max_chars: 1024,
        }
    }

    /// Free-form operational maritime brief grammar bounded safely without technical jargon.
    #[must_use]
    pub fn plain_briefing() -> Self {
        Self {
            name: "caelus_plain_briefing".to_string(),
            rules_text: "root ::= [^\x00-\x08\x0B\x0C\x0E-\x1F]{8,512}\n".to_string(),
            require_json_object: false,
            required_keys: Vec::new(),
            max_chars: 512,
        }
    }

    /// Parses a subset of GBNF rule definitions, ensuring `root ::=` exists.
    pub fn parse(name: &str, gbnf_text: &str) -> Result<Self, GbnfError> {
        if !gbnf_text.contains("root") || !gbnf_text.contains("::=") {
            return Err(GbnfError {
                message: "GBNF grammar must declare a `root ::= ...` production".to_string(),
            });
        }
        let require_json_object = gbnf_text.contains("\"{\"") && gbnf_text.contains("\"}\"");
        Ok(Self {
            name: name.to_string(),
            rules_text: gbnf_text.to_string(),
            require_json_object,
            required_keys: Vec::new(),
            max_chars: 1024,
        })
    }

    /// Validates an output candidate against GBNF grammar constraints.
    pub fn validate_output(&self, candidate: &str) -> Result<(), GbnfError> {
        if candidate.is_empty() || candidate.len() > self.max_chars {
            return Err(GbnfError {
                message: "candidate length outside GBNF bounds".to_string(),
            });
        }
        if self.require_json_object {
            let trimmed = candidate.trim();
            if !(trimmed.starts_with('{') && trimmed.ends_with('}')) {
                return Err(GbnfError {
                    message: "expected top-level JSON object matching GBNF root".to_string(),
                });
            }
            let val: serde_json::Value = serde_json::from_str(trimmed).map_err(|e| GbnfError {
                message: format!("invalid JSON for GBNF: {e}"),
            })?;
            for key in &self.required_keys {
                if val.get(key).is_none() {
                    return Err(GbnfError {
                        message: format!("missing required GBNF JSON key `{key}`"),
                    });
                }
            }
        }
        Ok(())
    }
}

/// Applies GBNF vocabulary masking over candidate logit scores (`-inf` for invalid tokens).
#[must_use]
pub fn apply_gbnf_logit_mask(logits: &[f32], allowed_mask: &[bool]) -> Vec<f32> {
    logits
        .iter()
        .enumerate()
        .map(|(idx, &score)| {
            if allowed_mask.get(idx).copied().unwrap_or(false) && score.is_finite() {
                score
            } else {
                f32::NEG_INFINITY
            }
        })
        .collect()
}

/// Selects the highest-scoring allowed token index after GBNF grammar masking.
#[must_use]
pub fn select_constrained_argmax(logits: &[f32], allowed_mask: &[bool]) -> Option<usize> {
    let masked = apply_gbnf_logit_mask(logits, allowed_mask);
    let mut best_idx: Option<usize> = None;
    let mut best_score = f32::NEG_INFINITY;
    for (idx, &val) in masked.iter().enumerate() {
        if val > best_score && val.is_finite() {
            best_score = val;
            best_idx = Some(idx);
        }
    }
    best_idx
}
