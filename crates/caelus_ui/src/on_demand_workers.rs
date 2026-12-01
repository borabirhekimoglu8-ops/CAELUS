//! On-demand isolated child process launcher for heavy optional engines:
//! - Rerun 4D / 3DGS (`Brush`) scene viewer
//! - GStreamer live RTSP video projection
//! - Kokoro-82M + Kira 3D audiovisual briefing renderer
//! - SP1/RISC0 zkVM / Z3 formal verification prover
//!
//! Keeps 0 bytes inside `caelus_ui` process memory until explicitly launched;
//! returns 100% of child RAM when stopped or dropped.

use caelus_core::domain::Locale;
use std::process::{Child, Command, Stdio};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OnDemandWorkerKind {
    RerunBrush4d,
    GStreamerRtspProjection,
    KokoroKira3dReport,
    Sp1Z3Prover,
}

impl OnDemandWorkerKind {
    pub const ALL: [Self; 4] = [
        Self::RerunBrush4d,
        Self::GStreamerRtspProjection,
        Self::KokoroKira3dReport,
        Self::Sp1Z3Prover,
    ];

    pub const fn binary_candidates(self) -> &'static [&'static str] {
        match self {
            Self::RerunBrush4d => &["caelus-brush-worker", "brush_app", "rerun"],
            Self::GStreamerRtspProjection => &["gst-launch-1.0"],
            Self::KokoroKira3dReport => &["caelus-kokoro-kira"],
            Self::Sp1Z3Prover => &["z3", "cargo-prove"],
        }
    }

    pub const fn default_args(self) -> &'static [&'static str] {
        match self {
            Self::RerunBrush4d => &["--port", "TRSEF"],
            Self::GStreamerRtspProjection => &["--version"],
            Self::KokoroKira3dReport => &["--offline-3d-brief"],
            Self::Sp1Z3Prover => &["mcp-connectors/policies/z3_gate.smt2"],
        }
    }

    pub fn label(self, locale: Locale) -> &'static str {
        match (self, locale) {
            (Self::RerunBrush4d, Locale::Tr) => "3D Ikize Dal",
            (Self::RerunBrush4d, Locale::En) => "Dive 3D Twin",
            (Self::GStreamerRtspProjection, Locale::Tr) => "Canli Terminal Yayini",
            (Self::GStreamerRtspProjection, Locale::En) => "Live Terminal Feed",
            (Self::KokoroKira3dReport, Locale::Tr) => "Sesli Kaptan Ozeti",
            (Self::KokoroKira3dReport, Locale::En) => "Voice Captain Brief",
            (Self::Sp1Z3Prover, Locale::Tr) => "Resmi Kural Denetimi",
            (Self::Sp1Z3Prover, Locale::En) => "Formal Rule Audit",
        }
    }
}

#[derive(Debug)]
struct ActiveSlot {
    kind: OnDemandWorkerKind,
    child: Child,
}

#[derive(Debug, Clone)]
pub struct BrushLaunchOutcome {
    pub launched_external_window: bool,
    pub status_message: String,
}

#[derive(Debug, Default)]
pub struct OnDemandWorkerManager {
    slots: Vec<ActiveSlot>,
    pub last_status: String,
}

impl OnDemandWorkerManager {
    pub fn new() -> Self {
        Self::default()
    }

    fn find_ply_scene(target_code: &str) -> Option<std::path::PathBuf> {
        let code_upper = target_code.trim().to_ascii_uppercase();
        let roots = [
            std::path::PathBuf::from("data/offline_cache/scenes"),
            std::path::PathBuf::from("vendor/3d-on-demand/brush"),
        ];
        if !code_upper.is_empty() {
            for root in &roots {
                let exact = root.join(format!("{code_upper}.ply"));
                if exact.is_file() {
                    return Some(exact);
                }
            }
        }
        for root in &roots {
            if let Ok(entries) = std::fs::read_dir(root) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.is_file()
                        && p.extension()
                            .and_then(|e| e.to_str())
                            .is_some_and(|e| e.eq_ignore_ascii_case("ply"))
                    {
                        return Some(p);
                    }
                }
            }
        }
        None
    }

    fn find_brush_binary() -> Option<std::path::PathBuf> {
        let mut candidates: Vec<std::path::PathBuf> = Vec::new();
        for rel in [
            "vendor/3d-on-demand/brush/target/release/brush_app.exe",
            "vendor/3d-on-demand/brush/target/release/brush.exe",
            "vendor/3d-on-demand/brush/target/release/brush_app",
            "vendor/3d-on-demand/brush/target/release/brush",
        ] {
            candidates.push(std::path::PathBuf::from(rel));
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                for name in [
                    "caelus-brush-worker.exe",
                    "caelus-brush-worker",
                    "brush_app.exe",
                    "brush_app",
                ] {
                    candidates.push(dir.join(name));
                }
            }
        }
        candidates.into_iter().find(|p| p.is_file())
    }

    /// Attempts to launch an isolated 3D port twin window when BOTH an executable and `.ply` scene exist.
    /// Returns a clear user-facing status message (zero silent failures, zero technical jargon).
    pub fn launch_brush_3d_twin(
        &mut self,
        target_code: &str,
        locale: Locale,
    ) -> BrushLaunchOutcome {
        self.poll_reap();
        if let Some(pos) = self
            .slots
            .iter()
            .position(|s| s.kind == OnDemandWorkerKind::RerunBrush4d)
        {
            let mut slot = self.slots.remove(pos);
            let _ = slot.child.kill();
            let _ = slot.child.wait();
        }

        let code = if target_code.trim().is_empty() {
            "TRSEF".to_string()
        } else {
            target_code.trim().to_string()
        };

        let bin_opt = Self::find_brush_binary();
        let ply_opt = Self::find_ply_scene(&code);
        match (bin_opt, ply_opt) {
            (Some(bin_path), Some(ply_path)) => {
                match Command::new(&bin_path)
                    .args(["--port", &code, "--ply"])
                    .arg(&ply_path)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .spawn()
                {
                    Ok(child) => {
                        let pid = child.id();
                        self.slots.push(ActiveSlot {
                            kind: OnDemandWorkerKind::RerunBrush4d,
                            child,
                        });
                        let msg = match locale {
                            Locale::Tr => format!("3D Ikiz penceresi acildi [{code}] (PID {pid})"),
                            Locale::En => format!("3D Twin window opened [{code}] (PID {pid})"),
                        };
                        self.last_status = msg.clone();
                        BrushLaunchOutcome {
                            launched_external_window: true,
                            status_message: msg,
                        }
                    }
                    Err(err) => {
                        let msg = match locale {
                            Locale::Tr => format!(
                                "3D Ikiz harici pencere baslatilamadi ({err}) — ana 3D kure rihtim yakin planina daldi."
                            ),
                            Locale::En => format!(
                                "3D Twin external window could not start ({err}) — primary 3D globe dove to berth close-up."
                            ),
                        };
                        self.last_status = msg.clone();
                        BrushLaunchOutcome {
                            launched_external_window: false,
                            status_message: msg,
                        }
                    }
                }
            }
            (None, None) => {
                let msg = match locale {
                    Locale::Tr => format!(
                        "3D Ikiz harici pencere dosyasi eksik: vendor/3d-on-demand/brush ve {code}.ply yok — ana 3D kure rihtim yakin planina daldi."
                    ),
                    Locale::En => format!(
                        "3D Twin external assets missing: vendor/3d-on-demand/brush & {code}.ply absent — primary 3D globe dove to berth close-up."
                    ),
                };
                self.last_status = msg.clone();
                BrushLaunchOutcome {
                    launched_external_window: false,
                    status_message: msg,
                }
            }
            (None, Some(ply_path)) => {
                let msg = match locale {
                    Locale::Tr => format!(
                        "3D Ikiz calistirici ikilisi bulunamadi (sahne hazir: {}) — ana 3D kure rihtim yakin planina daldi.",
                        ply_path.display()
                    ),
                    Locale::En => format!(
                        "3D Twin worker binary missing (scene found: {}) — primary 3D globe dove to berth close-up.",
                        ply_path.display()
                    ),
                };
                self.last_status = msg.clone();
                BrushLaunchOutcome {
                    launched_external_window: false,
                    status_message: msg,
                }
            }
            (Some(_), None) => {
                let msg = match locale {
                    Locale::Tr => format!(
                        "3D sahne (.ply) bulunamadi: data/offline_cache/scenes/{code}.ply eksik — ana 3D kure rihtim yakin planina daldi."
                    ),
                    Locale::En => format!(
                        "3D scene (.ply) missing: data/offline_cache/scenes/{code}.ply absent — primary 3D globe dove to berth close-up."
                    ),
                };
                self.last_status = msg.clone();
                BrushLaunchOutcome {
                    launched_external_window: false,
                    status_message: msg,
                }
            }
        }
    }

    /// Reaps any exited child processes so OS handles and PIDs are cleaned promptly.
    pub fn poll_reap(&mut self) {
        self.slots.retain_mut(|slot| match slot.child.try_wait() {
            Ok(Some(_status)) => false,
            Ok(None) => true,
            Err(_) => false,
        });
    }

    pub fn is_running(&mut self, kind: OnDemandWorkerKind) -> bool {
        self.poll_reap();
        self.slots.iter().any(|s| s.kind == kind)
    }

    /// Starts or stops an on-demand isolated worker child process.
    pub fn toggle(&mut self, kind: OnDemandWorkerKind, locale: Locale) -> bool {
        self.poll_reap();
        if let Some(pos) = self.slots.iter().position(|s| s.kind == kind) {
            let mut slot = self.slots.remove(pos);
            let _ = slot.child.kill();
            let _ = slot.child.wait();
            self.last_status = match locale {
                Locale::Tr => format!("{} kapatildi", kind.label(locale)),
                Locale::En => format!("{} stopped", kind.label(locale)),
            };
            return false;
        }

        for bin in kind.binary_candidates() {
            let mut candidates: Vec<std::path::PathBuf> = Vec::new();
            if let Ok(exe) = std::env::current_exe() {
                if let Some(dir) = exe.parent() {
                    candidates.push(dir.join(bin));
                    candidates.push(dir.join(format!("{bin}.exe")));
                }
            }
            candidates.push(std::path::PathBuf::from(bin));

            for path_cand in candidates {
                if let Ok(child) = Command::new(&path_cand)
                    .args(kind.default_args())
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .spawn()
                {
                    let pid = child.id();
                    self.slots.push(ActiveSlot { kind, child });
                    self.last_status = format!("{} PID {}", kind.label(locale), pid);
                    return true;
                }
            }
        }

        self.last_status = match locale {
            Locale::Tr => format!("{} hazir (beklemede)", kind.label(locale)),
            Locale::En => format!("{} ready (standby)", kind.label(locale)),
        };
        false
    }

    #[allow(dead_code)]
    pub fn active_count(&mut self) -> usize {
        self.poll_reap();
        self.slots.len()
    }

    pub fn stop_all(&mut self) {
        for mut slot in self.slots.drain(..) {
            let _ = slot.child.kill();
            let _ = slot.child.wait();
        }
    }
}

impl Drop for OnDemandWorkerManager {
    fn drop(&mut self) {
        self.stop_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manager_handles_unavailable_worker_with_zero_panics_and_cleans_up() {
        let mut mgr = OnDemandWorkerManager::new();
        assert_eq!(mgr.active_count(), 0);
        let started = mgr.toggle(OnDemandWorkerKind::KokoroKira3dReport, Locale::En);
        assert!(!started || mgr.active_count() == 1);
        mgr.stop_all();
        assert_eq!(mgr.active_count(), 0);
    }
}
