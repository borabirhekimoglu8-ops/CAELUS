#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]

//! CAELUS cihaz modeli çalışma ortamının saf parçaları: istek ve yanıt biçimi, sohbet şablonu,
//! çıktı temizliği. Model yükleme ve üretim `main.rs`'tedir; buradaki her şey modelsiz test edilir.
//!
//! Protokol tek atımlıktır: uygulama süreci başlatır, standart girdiye tek satır JSON
//! [`AskRequest`] yazar, standart çıktıdan tek satır JSON [`AskResponse`] okur. Süreç yanıttan
//! sonra kapanır; model belleği uygulamada tutulmaz.

use serde::{Deserialize, Serialize};

/// Çalışma ortamının sürümü (uygulama `--version` ile denetler).
pub const RUNTIME_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Üretilecek en fazla belirteç için üst sınır (uygulama daha azını isteyebilir).
pub const MAX_TOKENS_CAP: u32 = 1024;
/// Bağlam penceresi için varsayılan ve üst sınır.
pub const DEFAULT_N_CTX: u32 = 4096;
pub const MAX_N_CTX: u32 = 8192;

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct AskRequest {
    pub model_path: String,
    #[serde(default)]
    pub system: String,
    pub user: String,
    #[serde(default = "default_max_tokens")]
    pub max_tokens: u32,
    #[serde(default = "default_n_ctx")]
    pub n_ctx: u32,
    /// Boşsa çekirdek sayısının yarısı (en az 1, en fazla 8).
    #[serde(default)]
    pub threads: Option<u32>,
}

fn default_max_tokens() -> u32 {
    384
}

fn default_n_ctx() -> u32 {
    DEFAULT_N_CTX
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[serde(untagged)]
pub enum AskResponse {
    Ok(AskOk),
    Err(AskErr),
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct AskOk {
    pub ok: bool,
    pub text: String,
    pub prompt_tokens: u32,
    pub generated_tokens: u32,
    pub load_ms: u64,
    pub generate_ms: u64,
    pub runtime: String,
    pub template: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct AskErr {
    pub ok: bool,
    pub error: String,
    pub detail: String,
}

impl AskErr {
    pub fn new(error: &str, detail: impl Into<String>) -> Self {
        Self {
            ok: false,
            error: error.to_string(),
            detail: detail.into(),
        }
    }
}

/// İsteği sınırlar içine çeker; boş soru ya da boş model yolu hata verir.
pub fn validate(mut req: AskRequest) -> Result<AskRequest, AskErr> {
    if req.model_path.trim().is_empty() {
        return Err(AskErr::new("MODEL_PATH_EMPTY", "model_path boş"));
    }
    if req.user.trim().is_empty() {
        return Err(AskErr::new("QUESTION_EMPTY", "soru boş"));
    }
    req.max_tokens = req.max_tokens.clamp(1, MAX_TOKENS_CAP);
    req.n_ctx = req.n_ctx.clamp(512, MAX_N_CTX);
    if let Some(t) = req.threads {
        req.threads = Some(t.clamp(1, 64));
    }
    Ok(req)
}

/// İş parçacığı sayısı: istenmemişse çekirdeklerin yarısı (1..=8).
pub fn pick_threads(requested: Option<u32>, available: usize) -> u32 {
    match requested {
        Some(t) => t,
        None => {
            let half = u32::try_from(available / 2).unwrap_or(1);
            half.clamp(1, 8)
        }
    }
}

/// Modelin içindeki sohbet şablonundan hangi biçimin kullanılacağı.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PromptFormat {
    /// Gemma 4: `<|turn>rol\n…<turn|>\n`, yanıt `<|turn>model\n` ile başlar.
    Gemma4,
    /// Şablonu llama.cpp'nin yerleşik şablon motoruna bırak (Llama, Mistral vb.).
    Builtin,
}

impl PromptFormat {
    pub fn label(self) -> &'static str {
        match self {
            PromptFormat::Gemma4 => "gemma4",
            PromptFormat::Builtin => "llama.cpp",
        }
    }
}

/// Modelin GGUF içindeki Jinja şablonundan biçimi seçer.
pub fn detect_format(chat_template: Option<&str>) -> PromptFormat {
    match chat_template {
        Some(t) if t.contains("<|turn>") => PromptFormat::Gemma4,
        _ => PromptFormat::Builtin,
    }
}

/// Gemma 4 istemi. Düşünme kipi açılmaz (`<|think|>` eklenmez); BOS belirteci tokenize
/// ederken eklenir.
pub fn gemma4_prompt(system: &str, user: &str) -> String {
    let mut out = String::with_capacity(system.len() + user.len() + 64);
    if !system.trim().is_empty() {
        out.push_str("<|turn>system\n");
        out.push_str(system.trim());
        out.push_str("<turn|>\n");
    }
    out.push_str("<|turn>user\n");
    out.push_str(user.trim());
    out.push_str("<turn|>\n<|turn>model\n");
    out
}

/// Üretilen metinden düşünme kanalı bloklarını ve sarkan kontrol işaretlerini temizler.
pub fn clean_output(raw: &str) -> String {
    let mut text = raw.to_string();
    // `<|channel>…<channel|>` blokları (düşünme ya da boş kanal) yanıt metni değildir.
    while let Some(start) = text.find("<|channel>") {
        match text[start..].find("<channel|>") {
            Some(rel_end) => {
                let end = start + rel_end + "<channel|>".len();
                text.replace_range(start..end, "");
            }
            None => {
                text.truncate(start);
                break;
            }
        }
    }
    for marker in ["<channel|>", "<turn|>", "<|turn>", "<end_of_turn>", "<eos>"] {
        text = text.replace(marker, "");
    }
    text.trim().to_string()
}

/// Bağlam penceresine sığmayan istemi reddetmek için: istem + üretim payı pencereyi aşar mı?
pub fn fits_context(prompt_tokens: usize, max_tokens: u32, n_ctx: u32) -> bool {
    prompt_tokens + max_tokens as usize <= n_ctx as usize
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req() -> AskRequest {
        AskRequest {
            model_path: "/m.gguf".into(),
            system: "Kısa yanıt ver.".into(),
            user: "Pire limanı nerede?".into(),
            max_tokens: 99_999,
            n_ctx: 10,
            threads: Some(0),
        }
    }

    #[test]
    fn validate_clamps_limits() {
        let r = validate(req()).unwrap();
        assert_eq!(r.max_tokens, MAX_TOKENS_CAP);
        assert_eq!(r.n_ctx, 512);
        assert_eq!(r.threads, Some(1));
    }

    #[test]
    fn validate_rejects_empty_question_and_path() {
        let mut r = req();
        r.user = "  ".into();
        assert_eq!(validate(r).unwrap_err().error, "QUESTION_EMPTY");
        let mut r = req();
        r.model_path = String::new();
        assert_eq!(validate(r).unwrap_err().error, "MODEL_PATH_EMPTY");
    }

    #[test]
    fn request_defaults_apply() {
        let r: AskRequest = serde_json::from_str(r#"{"model_path":"/m","user":"soru"}"#).unwrap();
        assert_eq!(r.max_tokens, 384);
        assert_eq!(r.n_ctx, DEFAULT_N_CTX);
        assert_eq!(r.system, "");
        assert_eq!(r.threads, None);
    }

    #[test]
    fn threads_default_to_half_the_cores() {
        assert_eq!(pick_threads(None, 16), 8);
        assert_eq!(pick_threads(None, 32), 8);
        assert_eq!(pick_threads(None, 1), 1);
        assert_eq!(pick_threads(None, 6), 3);
        assert_eq!(pick_threads(Some(5), 2), 5);
    }

    #[test]
    fn detects_gemma4_template() {
        assert_eq!(
            detect_format(Some("{{ '<|turn>' + role }}")),
            PromptFormat::Gemma4
        );
        assert_eq!(
            detect_format(Some("<start_of_turn>")),
            PromptFormat::Builtin
        );
        assert_eq!(detect_format(None), PromptFormat::Builtin);
    }

    #[test]
    fn gemma4_prompt_has_turns_and_generation_prompt() {
        let p = gemma4_prompt(" Sistem ", " Soru ");
        assert_eq!(
            p,
            "<|turn>system\nSistem<turn|>\n<|turn>user\nSoru<turn|>\n<|turn>model\n"
        );
        let p = gemma4_prompt("", "Soru");
        assert_eq!(p, "<|turn>user\nSoru<turn|>\n<|turn>model\n");
    }

    #[test]
    fn clean_output_strips_thinking_and_markers() {
        assert_eq!(
            clean_output("<|channel>thought\nplan<channel|>Yanıt burada.<turn|>"),
            "Yanıt burada."
        );
        assert_eq!(clean_output("Metin <|channel>yarım"), "Metin");
        assert_eq!(clean_output("A<channel|>"), "A");
        assert_eq!(clean_output("  düz  "), "düz");
    }

    #[test]
    fn context_fit() {
        assert!(fits_context(100, 384, 4096));
        assert!(!fits_context(4000, 384, 4096));
    }

    #[test]
    fn responses_serialize_with_ok_flag() {
        let e = serde_json::to_string(&AskResponse::Err(AskErr::new("X", "y"))).unwrap();
        assert_eq!(e, r#"{"ok":false,"error":"X","detail":"y"}"#);
        let parsed: AskResponse = serde_json::from_str(&e).unwrap();
        assert!(matches!(parsed, AskResponse::Err(_)));
    }
}
