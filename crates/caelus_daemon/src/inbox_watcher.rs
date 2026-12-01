//! Live Field-Data Inbox Watcher (USER_VAULT priority).

use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::sync::{mpsc, Mutex};
use tracing::{info, warn};

const ALLOWED_EXTENSIONS: &[&str] = &["csv", "xlsx", "pdf", "nmea", "glb", "json", "parquet"];

#[allow(dead_code)]
#[derive(Debug, Clone)]
pub struct InboxArtifact {
    pub path: PathBuf,
    pub file_name: String,
    pub extension: String,
    pub size_bytes: u64,
    pub sha256_hex: String,
    pub detected_at_iso: String,
}

pub fn sha256_file(path: &Path) -> Result<(String, u64), std::io::Error> {
    let bytes = std::fs::read(path)?;
    let size = bytes.len() as u64;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    Ok((hex::encode(hasher.finalize()), size))
}

pub fn spawn_inbox_watcher(inbox_dir: PathBuf) -> Result<mpsc::Receiver<InboxArtifact>, String> {
    if !inbox_dir.exists() {
        std::fs::create_dir_all(&inbox_dir)
            .map_err(|e| format!("Failed to create inbox dir '{}': {e}", inbox_dir.display()))?;
    }

    let (tx, rx) = mpsc::channel::<InboxArtifact>(128);
    let seen_hashes: Arc<Mutex<HashSet<String>>> = Arc::new(Mutex::new(HashSet::new()));

    let (raw_tx, mut raw_rx) = mpsc::channel::<notify::Result<Event>>(256);
    let mut watcher = RecommendedWatcher::new(
        move |res| {
            let _ = raw_tx.blocking_send(res);
        },
        Config::default(),
    )
    .map_err(|e| format!("Watcher init error: {e}"))?;

    watcher
        .watch(&inbox_dir, RecursiveMode::NonRecursive)
        .map_err(|e| format!("Watch failed on '{}': {e}", inbox_dir.display()))?;

    info!(dir = %inbox_dir.display(), "CAELUS live inbox watcher armed (USER_VAULT priority)");

    tokio::spawn(async move {
        let _keep_watcher = watcher;
        while let Some(event_res) = raw_rx.recv().await {
            let Ok(event) = event_res else { continue };
            if !matches!(event.kind, EventKind::Create(_) | EventKind::Modify(_)) {
                continue;
            }
            for path in event.paths {
                if !path.is_file() {
                    continue;
                }
                let ext = path
                    .extension()
                    .and_then(|s| s.to_str())
                    .map(|s| s.to_ascii_lowercase())
                    .unwrap_or_default();

                if !ALLOWED_EXTENSIONS.contains(&ext.as_str()) {
                    continue;
                }

                let file_name = path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("unknown")
                    .to_string();

                match sha256_file(&path) {
                    Ok((digest, size_bytes)) if size_bytes > 0 => {
                        let mut guard = seen_hashes.lock().await;
                        if !guard.insert(digest.clone()) {
                            continue;
                        }
                        let artifact = InboxArtifact {
                            path: path.clone(),
                            file_name,
                            extension: ext,
                            size_bytes,
                            sha256_hex: digest,
                            detected_at_iso: chrono::Utc::now().to_rfc3339(),
                        };
                        if tx.send(artifact).await.is_err() {
                            return;
                        }
                    }
                    Ok(_) => {}
                    Err(e) => {
                        warn!(file = %path.display(), error = %e, "Skipping unreadable inbox file")
                    }
                }
            }
        }
    });

    Ok(rx)
}
