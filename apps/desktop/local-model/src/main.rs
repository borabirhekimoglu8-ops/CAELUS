#![forbid(unsafe_code)]
#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

//! `caelus-local-model`: standart girdiden tek bir soru alır, GGUF modeli llama.cpp ile cihazda
//! çalıştırır, yanıtı standart çıktıya tek satır JSON olarak yazar. Ağ bağlantısı açmaz.
//!
//! Kullanım:
//!   caelus-local-model --version     → {"runtime":"…","llama_cpp":"…"}
//!   caelus-local-model < istek.json  → {"ok":true,"text":"…",…} ya da {"ok":false,"error":"…"}

use caelus_local_model::{
    clean_output, detect_format, fits_context, gemma4_prompt, pick_threads, validate, AskErr,
    AskOk, AskRequest, AskResponse, PromptFormat, RUNTIME_VERSION,
};
use llama_cpp_2::context::params::LlamaContextParams;
use llama_cpp_2::llama_backend::LlamaBackend;
use llama_cpp_2::llama_batch::LlamaBatch;
use llama_cpp_2::model::params::LlamaModelParams;
use llama_cpp_2::model::{LlamaChatMessage, LlamaModel};
use llama_cpp_2::sampling::LlamaSampler;
use std::io::{Read, Write};
use std::num::NonZeroU32;
use std::time::Instant;

/// Örnekleme: olgusal yanıt için düşük sıcaklık, sabit tohum (aynı soru aynı yanıtı verir).
const TEMPERATURE: f32 = 0.3;
const TOP_K: i32 = 40;
const TOP_P: f32 = 0.9;
const SEED: u32 = 20_261_218;

fn main() {
    if std::env::args().any(|a| a == "--version") {
        let v = serde_json::json!({ "runtime": format!("caelus-local-model {RUNTIME_VERSION}") });
        println!("{v}");
        return;
    }
    let response = match read_request().and_then(validate) {
        Ok(req) => match ask(&req) {
            Ok(ok) => AskResponse::Ok(ok),
            Err(e) => AskResponse::Err(e),
        },
        Err(e) => AskResponse::Err(e),
    };
    let ok = matches!(response, AskResponse::Ok(_));
    let line = serde_json::to_string(&response)
        .unwrap_or_else(|e| format!(r#"{{"ok":false,"error":"SERIALIZE","detail":"{e}"}}"#));
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{line}");
    let _ = out.flush();
    std::process::exit(if ok { 0 } else { 2 });
}

fn read_request() -> Result<AskRequest, AskErr> {
    let mut buf = String::new();
    std::io::stdin()
        .take(256 * 1024)
        .read_to_string(&mut buf)
        .map_err(|e| AskErr::new("STDIN", e.to_string()))?;
    serde_json::from_str(buf.trim()).map_err(|e| AskErr::new("BAD_REQUEST", e.to_string()))
}

fn ask(req: &AskRequest) -> Result<AskOk, AskErr> {
    let t0 = Instant::now();
    let mut backend =
        LlamaBackend::init().map_err(|e| AskErr::new("BACKEND_INIT", e.to_string()))?;
    backend.void_logs();
    let model = LlamaModel::load_from_file(&backend, &req.model_path, &LlamaModelParams::default())
        .map_err(|e| AskErr::new("MODEL_LOAD", e.to_string()))?;

    let template = model.chat_template(None).ok();
    let template_text = template.as_ref().and_then(|t| t.to_string().ok());
    let format = detect_format(template_text.as_deref());
    let prompt = match format {
        PromptFormat::Gemma4 => gemma4_prompt(&req.system, &req.user),
        PromptFormat::Builtin => {
            let tmpl = template.ok_or_else(|| {
                AskErr::new("NO_CHAT_TEMPLATE", "modelin içinde sohbet şablonu yok")
            })?;
            let mut chat = Vec::new();
            if !req.system.trim().is_empty() {
                chat.push(
                    LlamaChatMessage::new("system".into(), req.system.clone())
                        .map_err(|e| AskErr::new("PROMPT", e.to_string()))?,
                );
            }
            chat.push(
                LlamaChatMessage::new("user".into(), req.user.clone())
                    .map_err(|e| AskErr::new("PROMPT", e.to_string()))?,
            );
            model
                .apply_chat_template(&tmpl, &chat, true)
                .map_err(|e| AskErr::new("CHAT_TEMPLATE", e.to_string()))?
        }
    };

    let vocab = model.vocab();
    let tokens = vocab.tokenize(prompt.as_bytes(), vocab.should_add_bos(), true);
    if tokens.is_empty() {
        return Err(AskErr::new("PROMPT", "istem belirteçlere ayrılamadı"));
    }
    if !fits_context(tokens.len(), req.max_tokens, req.n_ctx) {
        return Err(AskErr::new(
            "CONTEXT_TOO_LONG",
            format!(
                "istem {} belirteç, bağlam penceresi {}",
                tokens.len(),
                req.n_ctx
            ),
        ));
    }

    let threads = pick_threads(
        req.threads,
        std::thread::available_parallelism().map_or(2, |n| n.get()),
    );
    let threads_i32 = i32::try_from(threads).unwrap_or(1);
    let n_batch = u32::try_from(tokens.len()).unwrap_or(req.n_ctx).max(512);
    let ctx_params = LlamaContextParams::default()
        .with_n_ctx(NonZeroU32::new(req.n_ctx))
        .with_n_batch(n_batch)
        .with_n_threads(threads_i32)
        .with_n_threads_batch(threads_i32);
    let mut ctx = model
        .new_context(&backend, ctx_params)
        .map_err(|e| AskErr::new("CONTEXT", e.to_string()))?;
    let load_ms = elapsed_ms(t0);

    let t1 = Instant::now();
    let mut batch = LlamaBatch::new(tokens.len().max(1), 1);
    let last = tokens.len() - 1;
    for (i, tok) in tokens.iter().enumerate() {
        let pos = i32::try_from(i).map_err(|e| AskErr::new("PROMPT", e.to_string()))?;
        batch
            .add(*tok, pos, &[0], i == last)
            .map_err(|e| AskErr::new("BATCH", e.to_string()))?;
    }
    ctx.decode(&mut batch)
        .map_err(|e| AskErr::new("DECODE", e.to_string()))?;

    let mut sampler = LlamaSampler::chain_simple([
        LlamaSampler::top_k(TOP_K),
        LlamaSampler::top_p(TOP_P, 1),
        LlamaSampler::temp(TEMPERATURE),
        LlamaSampler::dist(SEED),
    ]);

    let mut pos = i32::try_from(tokens.len()).map_err(|e| AskErr::new("PROMPT", e.to_string()))?;
    let mut bytes: Vec<u8> = Vec::new();
    let mut generated: u32 = 0;
    while generated < req.max_tokens {
        let token = sampler.sample(&ctx, batch.n_tokens() - 1);
        sampler.accept(token);
        if vocab.is_eog(token) {
            break;
        }
        bytes.extend(vocab.token_to_piece(token, false, None));
        generated += 1;
        batch.clear();
        batch
            .add(token, pos, &[0], true)
            .map_err(|e| AskErr::new("BATCH", e.to_string()))?;
        pos += 1;
        ctx.decode(&mut batch)
            .map_err(|e| AskErr::new("DECODE", e.to_string()))?;
    }
    let generate_ms = elapsed_ms(t1);
    let raw = String::from_utf8_lossy(&bytes);
    Ok(AskOk {
        ok: true,
        text: clean_output(&raw),
        prompt_tokens: u32::try_from(tokens.len()).unwrap_or(u32::MAX),
        generated_tokens: generated,
        load_ms,
        generate_ms,
        runtime: format!("caelus-local-model {RUNTIME_VERSION}"),
        template: format.label().to_string(),
    })
}

fn elapsed_ms(t: Instant) -> u64 {
    u64::try_from(t.elapsed().as_millis()).unwrap_or(u64::MAX)
}
