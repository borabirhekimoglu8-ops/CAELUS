//! Live Computation & Formal Verification Service wiring all 12 unconnected `caelus_core` engines
//! into `caelus_daemon` (`GET /api/v1/core/engines/catalog`, `POST /api/v1/core/engines/evaluate`,
//! and `/api/v1/invariants` Lean 4 `.olean` SHA-256 attestation):
//! 1. `active_inference`
//! 2. `aixitl_prior`
//! 3. `calyx_trace`
//! 4. `causal_scm`
//! 5. `cbf_guard`
//! 6. `cfc`
//! 7. `commercial_intel`
//! 8. `darwin_policy`
//! 9. `egraph`
//! 10. `hal_sim`
//! 11. `hydromech`
//! 12. `lean4_bridge`

use caelus_core::active_inference::{ActiveInferenceAgent, MaritimeAction, SeaState};
use caelus_core::aixitl_prior::{select_mdl_hypothesis, HypothesisCandidate};
use caelus_core::calyx_trace::CalyxMemory;
use caelus_core::causal_scm::{
    counterfactual, do_intervene, evaluate_observational, isolate_isa182_first_out, AlarmKind,
    CausalInputs, CausalIntervention, CausalNode, OperationalAlarm,
};
use caelus_core::cbf_guard::{
    enforce_nagumo_barrier_with_s124, point_in_s124_polygon, CbfConstraints, S124RestrictedPolygon,
};
use caelus_core::cfc::{CfcCell, TelemetrySample};
use caelus_core::commercial_intel::{
    compute_tariff_emsr_b, evaluate_financials, evaluate_fueleu_ets, evaluate_ropax_trim,
    verify_island_quota_and_pso, FinancialInput, RopaxTrimInput,
};
use caelus_core::darwin_policy::{DarwinEvolver, PolicyGenome};
use caelus_core::egraph::EGraph;
use caelus_core::fixed_point::{QuantizedExportField, QuantizedOperationalProposal};
use caelus_core::hal_sim::{estimate_extended_hal, estimate_hal_budget, HardwareProfile};
use caelus_core::hydromech::{
    compute_cmems_hydromech_voyage, validate_cmems_against_ndbc_buoy, CmemsPhy001024Cell,
    CmemsWav001027Cell, NdbcBuoyObservation, VesselHydroParams,
};
use caelus_core::i18n_seven::Locale7;
use caelus_core::lean4_bridge::{
    u64_to_bnat_term, BerthSafetyProposal, Lean4ProofBridge, SandboxedLean4KernelBridge,
    LEAN4_DEFAULT_TIMEOUT_MS,
};
use caelus_core::z3_maritime_gates::ExportMode;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};

pub const CORE_ENGINE_IDS: [&str; 12] = [
    "active_inference",
    "aixitl_prior",
    "calyx_trace",
    "causal_scm",
    "cbf_guard",
    "cfc",
    "commercial_intel",
    "darwin_policy",
    "egraph",
    "hal_sim",
    "hydromech",
    "lean4_bridge",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Lean4OleanVerification {
    pub olean_path: String,
    pub olean_present: bool,
    pub olean_magic_valid: bool,
    pub olean_size_bytes: u64,
    pub kernel_gate_olean_sha256: Option<String>,
    pub invariants_olean_sha256: Option<String>,
    pub axiom_audit_olean_sha256: Option<String>,
    pub zero_sorry_source_verified: bool,
    pub lean_binary_detected: bool,
}

pub fn resolve_workspace_root() -> PathBuf {
    if let Ok(cwd) = std::env::current_dir() {
        for anc in cwd.ancestors().take(5) {
            if anc
                .join("verification")
                .join("lean4")
                .join("CaelusMaritime")
                .is_dir()
            {
                return anc.to_path_buf();
            }
        }
    }
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(Path::parent)
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn sha256_file_if_exists(path: &Path) -> Option<(String, u64, bool)> {
    let bytes = fs::read(path).ok()?;
    if bytes.is_empty() {
        return None;
    }
    let magic_ok = bytes.len() >= 5 && &bytes[0..5] == b"olean";
    let sha = hex::encode(Sha256::digest(&bytes));
    Some((sha, bytes.len() as u64, magic_ok))
}

/// Verifies the compiled Lean 4 `verification/lean4/.lake/build/lib/CaelusMaritime/KernelGate.olean`
/// binary artifact (`olean` header + cryptographic SHA-256 + companion modules + zero-`sorry` audit).
pub fn verify_lean4_kernel_gate_olean(workspace_root: &Path) -> Lean4OleanVerification {
    let base_a = workspace_root
        .join("verification")
        .join("lean4")
        .join(".lake")
        .join("build")
        .join("lib")
        .join("CaelusMaritime");
    let base_b = workspace_root
        .join("verification")
        .join("lean4")
        .join(".lake")
        .join("build")
        .join("lib")
        .join("lean")
        .join("CaelusMaritime");

    let lib_dir = if base_a.join("KernelGate.olean").is_file() {
        base_a
    } else if base_b.join("KernelGate.olean").is_file() {
        base_b
    } else {
        base_a
    };

    let kg_path = lib_dir.join("KernelGate.olean");
    let inv_path = lib_dir.join("Invariants.olean");
    let ax_path = lib_dir.join("AxiomAudit.olean");

    let (kg_sha, kg_size, kg_magic) = match sha256_file_if_exists(&kg_path) {
        Some((s, sz, m)) => (Some(s), sz, m),
        None => (None, 0, false),
    };
    let inv_sha = sha256_file_if_exists(&inv_path).map(|(s, _, _)| s);
    let ax_sha = sha256_file_if_exists(&ax_path).map(|(s, _, _)| s);

    let src_dir = workspace_root
        .join("verification")
        .join("lean4")
        .join("CaelusMaritime");
    let mut saw_lean_src = false;
    let mut found_sorry = false;
    for name in ["KernelGate.lean", "Invariants.lean", "AxiomAudit.lean"] {
        if let Ok(src) = fs::read_to_string(src_dir.join(name)) {
            saw_lean_src = true;
            for line in src.lines() {
                let code_part = line.split("--").next().unwrap_or("");
                if code_part
                    .split_whitespace()
                    .any(|tok| tok == "sorry" || tok == "sorryAx")
                {
                    found_sorry = true;
                }
            }
        }
    }

    let lean_bin_present = has_lean4_binary(workspace_root);

    Lean4OleanVerification {
        olean_path: kg_path.display().to_string(),
        olean_present: kg_sha.is_some(),
        olean_magic_valid: kg_magic,
        olean_size_bytes: kg_size,
        kernel_gate_olean_sha256: kg_sha,
        invariants_olean_sha256: inv_sha,
        axiom_audit_olean_sha256: ax_sha,
        zero_sorry_source_verified: saw_lean_src && !found_sorry,
        lean_binary_detected: lean_bin_present,
    }
}

fn has_lean4_binary(_workspace_root: &Path) -> bool {
    if let Ok(explicit) = std::env::var("CAELUS_LEAN4_BIN") {
        if Path::new(&explicit).is_file() {
            return true;
        }
    }
    if let Ok(home) = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")) {
        let hp = PathBuf::from(home);
        for cand in [
            hp.join(".elan")
                .join("toolchains")
                .join("leanprover--lean4---v4.15.0")
                .join("bin")
                .join("lean.exe"),
            hp.join(".elan")
                .join("toolchains")
                .join("leanprover--lean4---v4.15.0")
                .join("bin")
                .join("lean"),
            hp.join(".elan").join("bin").join("lean.exe"),
            hp.join(".elan").join("bin").join("lean"),
        ] {
            if cand.is_file() {
                return true;
            }
        }
    }
    false
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoreEngineCatalogEntry {
    pub id: &'static str,
    pub category: &'static str,
    pub deterministic: bool,
    pub description: &'static str,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CoreEngineEvaluateRequest {
    /// Target engine ID (`"active_inference"`, `"aixitl_prior"`, ..., `"lean4_bridge"`, or `"all"`).
    pub engine: String,
    #[serde(default)]
    pub params: Value,
}

pub struct CoreEnginesService {
    calyx: CalyxMemory,
    cfc: CfcCell,
    evaluations_count: u64,
}

impl Default for CoreEnginesService {
    fn default() -> Self {
        Self::new()
    }
}

impl CoreEnginesService {
    pub fn new() -> Self {
        let mut calyx = CalyxMemory::new(6.0);
        // Seed initial physical maritime causal relation: Storm Swell (101) -> Schedule Slip (205)
        calyx.record(101, 205, 0.78, 0.0);
        Self {
            calyx,
            cfc: CfcCell::deterministic(8, 4),
            evaluations_count: 0,
        }
    }

    pub fn catalog(&self, workspace_root: &Path) -> Value {
        let entries = vec![
            CoreEngineCatalogEntry {
                id: "active_inference",
                category: "Bayesian Decision & Expected Free Energy",
                deterministic: true,
                description: "Discrete-state Bayesian belief update + Expected Free Energy (EFE = Risk + Ambiguity) minimization.",
            },
            CoreEngineCatalogEntry {
                id: "aixitl_prior",
                category: "Solomonoff / MDL Epistemic Prior",
                deterministic: true,
                description: "Minimum Description Length hypothesis scoring with Axiom A-3 fail-closed epistemic tagging.",
            },
            CoreEngineCatalogEntry {
                id: "calyx_trace",
                category: "Associative Causal Trace Memory",
                deterministic: true,
                description: "Fixed-slot zero-heap associative causal event memory with exponential temporal half-life decay.",
            },
            CoreEngineCatalogEntry {
                id: "causal_scm",
                category: "Pearl Structural Causal Model & ISA-18.2",
                deterministic: true,
                description: "do-calculus surgical interventions, 3-step counterfactual abduction, and ISA-18.2 First-Out alarm isolation.",
            },
            CoreEngineCatalogEntry {
                id: "cbf_guard",
                category: "Nagumo Control Barrier Function & IHO S-124",
                deterministic: true,
                description: "Forward-invariance safety barrier clamping speed/maneuvers on UKC, wave height, and IHO S-124 restricted polygons.",
            },
            CoreEngineCatalogEntry {
                id: "cfc",
                category: "Closed-Form Continuous-Depth Liquid Neural Cell",
                deterministic: true,
                description: "Hasani closed-form continuous-time latent state integrator & bounded [0,1] telemetry anomaly scorer.",
            },
            CoreEngineCatalogEntry {
                id: "commercial_intel",
                category: "Financial Monte Carlo, Ro-Pax Stability & FuelEU/ETS",
                deterministic: true,
                description: "1,000-trial NPV/IRR Monte Carlo, Ro-Pax GM/trim/heel stability, FuelEU Maritime/EU ETS, MNL/EMSR-b & PSO.",
            },
            CoreEngineCatalogEntry {
                id: "darwin_policy",
                category: "Constrained Darwin-Goedel Policy Evolver",
                deterministic: true,
                description: "Safety-bounded evolutionary optimization of storm shelter, AIS gap, and fuel penalty thresholds.",
            },
            CoreEngineCatalogEntry {
                id: "egraph",
                category: "Congruence-Closure Union-Find E-Graph",
                deterministic: true,
                description: "Hashconsed congruence-closure equivalence engine for operational berth & corridor rewrite verification.",
            },
            CoreEngineCatalogEntry {
                id: "hal_sim",
                category: "Emerging Silicon & Quantum/Photonic HAL",
                deterministic: true,
                description: "Energy, latency, TEG/ORC waste-heat recovery, and attestation confidence across 10 hardware profiles.",
            },
            CoreEngineCatalogEntry {
                id: "hydromech",
                category: "CMEMS Current/Wave & NDBC Buoy Hydromechanics",
                deterministic: true,
                description: "Kwon/Townsin wave speed loss, CMEMS surface current projection, NDBC buoy assimilation & Admiralty cubic fuel/CO2.",
            },
            CoreEngineCatalogEntry {
                id: "lean4_bridge",
                category: "Lean 4 CIC Formal Kernel Proof & .olean Attestation",
                deterministic: true,
                description: "Compiled KernelGate.olean SHA-256 verification, zero-sorry axiom audit, and Berth/Operational proof generation.",
            },
        ];

        let lean4_status = verify_lean4_kernel_gate_olean(workspace_root);
        json!({
            "engine_count": entries.len(),
            "evaluations_executed": self.evaluations_count,
            "engines": entries,
            "lean4_kernel_gate": lean4_status,
        })
    }

    pub fn evaluate(
        &mut self,
        req: &CoreEngineEvaluateRequest,
        workspace_root: &Path,
    ) -> Result<Value, String> {
        self.evaluations_count = self.evaluations_count.saturating_add(1);
        let engine_id = req.engine.trim().to_ascii_lowercase();
        let p = &req.params;

        if engine_id == "all" {
            let mut results = serde_json::Map::new();
            for id in CORE_ENGINE_IDS {
                let sub = self.evaluate_single(id, p, workspace_root)?;
                results.insert(id.to_string(), sub);
            }
            return Ok(json!({
                "engine": "all",
                "evaluated_count": CORE_ENGINE_IDS.len(),
                "results": results,
            }));
        }

        let out = self.evaluate_single(&engine_id, p, workspace_root)?;
        Ok(json!({
            "engine": engine_id,
            "result": out,
        }))
    }

    fn evaluate_single(
        &mut self,
        engine_id: &str,
        p: &Value,
        workspace_root: &Path,
    ) -> Result<Value, String> {
        match engine_id {
            "active_inference" => {
                let mut agent = ActiveInferenceAgent::new();
                let obs = p
                    .get("obs_likelihood")
                    .and_then(Value::as_array)
                    .map(|arr| {
                        [
                            arr.first().and_then(Value::as_f64).unwrap_or(0.75),
                            arr.get(1).and_then(Value::as_f64).unwrap_or(0.20),
                            arr.get(2).and_then(Value::as_f64).unwrap_or(0.05),
                        ]
                    })
                    .unwrap_or([0.75, 0.20, 0.05]);
                let posterior = agent.infer_state(obs);
                let (selected, evals) = agent.select_action();
                let dominant_sea_state =
                    if posterior[2] >= posterior[1] && posterior[2] >= posterior[0] {
                        SeaState::Stormy
                    } else if posterior[1] >= posterior[0] {
                        SeaState::ModerateSwell
                    } else {
                        SeaState::Calm
                    };
                let eval_rows: Vec<Value> = evals
                    .into_iter()
                    .map(|e| {
                        json!({
                            "action": format!("{:?}", e.action),
                            "expected_free_energy": e.expected_free_energy,
                            "risk": e.risk,
                            "ambiguity": e.ambiguity,
                        })
                    })
                    .collect();
                Ok(json!({
                    "posterior_belief": posterior,
                    "dominant_sea_state": format!("{dominant_sea_state:?}"),
                    "selected_action": format!("{selected:?}"),
                    "policies": eval_rows,
                }))
            }
            "aixitl_prior" => {
                let weight = p
                    .get("complexity_weight")
                    .and_then(Value::as_f64)
                    .unwrap_or(0.04);
                let mut candidates = Vec::new();
                if let Some(arr) = p.get("candidates").and_then(Value::as_array) {
                    for (idx, item) in arr.iter().enumerate() {
                        candidates.push(HypothesisCandidate {
                            id: item
                                .get("id")
                                .and_then(Value::as_u64)
                                .unwrap_or((idx + 1) as u64) as u32,
                            description_bits: item
                                .get("description_bits")
                                .and_then(Value::as_u64)
                                .unwrap_or(24) as u32,
                            log_likelihood: item
                                .get("log_likelihood")
                                .and_then(Value::as_f64)
                                .unwrap_or(-0.8),
                            expected_utility: item
                                .get("expected_utility")
                                .and_then(Value::as_f64)
                                .unwrap_or(5.0),
                            corroborated_by_sensor: item
                                .get("corroborated_by_sensor")
                                .and_then(Value::as_bool)
                                .unwrap_or(false),
                            human_approved: item
                                .get("human_approved")
                                .and_then(Value::as_bool)
                                .unwrap_or(false),
                        });
                    }
                }
                if candidates.is_empty() {
                    candidates.push(HypothesisCandidate {
                        id: 1,
                        description_bits: 18,
                        log_likelihood: -0.65,
                        expected_utility: 6.4,
                        corroborated_by_sensor: true,
                        human_approved: false,
                    });
                    candidates.push(HypothesisCandidate {
                        id: 2,
                        description_bits: 96,
                        log_likelihood: -0.65,
                        expected_utility: 6.4,
                        corroborated_by_sensor: false,
                        human_approved: false,
                    });
                }
                let sel = select_mdl_hypothesis(&candidates, weight)
                    .ok_or_else(|| "AIXITL_NO_CANDIDATES".to_string())?;
                Ok(json!({
                    "selected_id": sel.id,
                    "mdl_score": sel.mdl_score,
                    "epistemic_tag": sel.tag.code(),
                    "epistemic_label_tr": sel.tag.label_tr(),
                }))
            }
            "calyx_trace" => {
                let cause_id = p.get("cause_id").and_then(Value::as_u64).unwrap_or(101) as u32;
                let effect_id = p.get("effect_id").and_then(Value::as_u64).unwrap_or(205) as u32;
                let current_hour = p.get("current_hour").and_then(Value::as_f64).unwrap_or(2.0);
                if let Some(strength) = p.get("record_strength").and_then(Value::as_f64) {
                    self.calyx
                        .record(cause_id, effect_id, strength, current_hour);
                }
                let queried = self
                    .calyx
                    .decayed_strength(cause_id, effect_id, current_hour);
                let dominant = self.calyx.strongest_association(current_hour);
                Ok(json!({
                    "cause_id": cause_id,
                    "effect_id": effect_id,
                    "current_hour": current_hour,
                    "decayed_strength": queried,
                    "strongest_association": dominant.map(|(c, e, s)| json!({
                        "cause_id": c,
                        "effect_id": e,
                        "strength": s
                    })),
                }))
            }
            "causal_scm" => {
                let inputs = CausalInputs {
                    distance_nm: p.get("distance_nm").and_then(Value::as_f64).unwrap_or(38.0),
                    wave_height_m: p
                        .get("wave_height_m")
                        .and_then(Value::as_f64)
                        .unwrap_or(2.2),
                    gps_drift_m: p.get("gps_drift_m").and_then(Value::as_f64).unwrap_or(1.5),
                    commanded_speed_kn: p
                        .get("commanded_speed_kn")
                        .and_then(Value::as_f64)
                        .unwrap_or(13.5),
                    departure_offset_h: p
                        .get("departure_offset_h")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.0),
                    biofuel_blend_pct: p
                        .get("biofuel_blend_pct")
                        .and_then(Value::as_f64)
                        .unwrap_or(20.0),
                    base_ukc_m: p.get("base_ukc_m").and_then(Value::as_f64).unwrap_or(3.0),
                    pier_b_open: p
                        .get("pier_b_open")
                        .and_then(Value::as_bool)
                        .unwrap_or(true),
                    bunker_price_usd_mt: p
                        .get("bunker_price_usd_mt")
                        .and_then(Value::as_f64)
                        .unwrap_or(690.0),
                    gross_freight_usd: p
                        .get("gross_freight_usd")
                        .and_then(Value::as_f64)
                        .unwrap_or(29_500.0),
                    port_dues_usd: p
                        .get("port_dues_usd")
                        .and_then(Value::as_f64)
                        .unwrap_or(2_600.0),
                };
                let intervened_speed = p
                    .get("intervene_speed_kn")
                    .and_then(Value::as_f64)
                    .unwrap_or(15.0);
                let ivs = [CausalIntervention {
                    node: CausalNode::CommandedSpeedKn,
                    value: intervened_speed,
                }];
                let obs = evaluate_observational(&inputs);
                let do_st = do_intervene(&inputs, &ivs);
                let observed_slip = p
                    .get("observed_eta_slip_h")
                    .and_then(Value::as_f64)
                    .unwrap_or(obs.eta_slip_hours + 0.4);
                let cf = counterfactual(&inputs, observed_slip, &ivs);

                let swell_sev = ((inputs.wave_height_m / 4.0) * 100.0).clamp(0.0, 100.0) as u8;
                let slip_sev =
                    ((obs.eta_slip_hours.max(0.0) / 3.0) * 100.0).clamp(0.0, 100.0) as u8;
                let first_out = isolate_isa182_first_out(&[
                    OperationalAlarm {
                        kind: AlarmKind::HeavySeaSwell,
                        occurred_ms: 1_000,
                        severity_pct: swell_sev,
                    },
                    OperationalAlarm {
                        kind: AlarmKind::ScheduleSlipEta,
                        occurred_ms: 1_200,
                        severity_pct: slip_sev,
                    },
                ]);

                Ok(json!({
                    "observational": {
                        "effective_speed_kn": obs.effective_speed_kn,
                        "bunker_burn_mt_per_day": obs.bunker_burn_mt_per_day,
                        "eta_slip_hours": obs.eta_slip_hours,
                        "berth_miss_risk_pct": obs.berth_miss_risk_pct,
                        "fueleu_delta_eur": obs.fueleu_delta_eur,
                        "voyage_tce_usd_per_day": obs.voyage_tce_usd_per_day,
                    },
                    "do_intervened": {
                        "commanded_speed_kn": intervened_speed,
                        "effective_speed_kn": do_st.effective_speed_kn,
                        "eta_slip_hours": do_st.eta_slip_hours,
                        "voyage_tce_usd_per_day": do_st.voyage_tce_usd_per_day,
                    },
                    "counterfactual": {
                        "abducted_exogenous_delay_h": cf.abducted_exogenous_delay_h,
                        "delta_eta_slip_h": cf.delta_eta_slip_h,
                        "delta_tce_usd_per_day": cf.delta_tce_usd_per_day,
                        "delta_berth_risk_pct": cf.delta_berth_risk_pct,
                    },
                    "isa182_first_out": {
                        "dark_cockpit_calm": first_out.dark_cockpit_calm,
                        "first_out_root": first_out.first_out_root.map(|k| format!("{k:?}")),
                        "title_tr": first_out.first_out_root.map(|k| k.plain_title(Locale7::Tr)),
                        "title_en": first_out.first_out_root.map(|k| k.plain_title(Locale7::En)),
                        "suppressed_secondary_count": first_out.suppressed_secondary_count,
                        "severity_pct": first_out.severity_pct,
                    }
                }))
            }
            "cbf_guard" => {
                let speed = p
                    .get("requested_speed_knots")
                    .and_then(Value::as_f64)
                    .unwrap_or(14.0);
                let ukc_m = p.get("ukc_m").and_then(Value::as_f64).unwrap_or(2.4);
                let wave_m = p
                    .get("wave_height_m")
                    .and_then(Value::as_f64)
                    .unwrap_or(1.4);
                let lat = p.get("lat_deg").and_then(Value::as_f64).unwrap_or(37.942);
                let lon = p.get("lon_deg").and_then(Value::as_f64).unwrap_or(23.642);
                let constraints = CbfConstraints {
                    min_ukc_m: p.get("min_ukc_m").and_then(Value::as_f64).unwrap_or(1.5),
                    max_wave_m: p.get("max_wave_m").and_then(Value::as_f64).unwrap_or(3.5),
                    in_restricted_zone: p
                        .get("in_restricted_zone")
                        .and_then(Value::as_bool)
                        .unwrap_or(false),
                };
                let mut polygons = Vec::new();
                if let Some(arr) = p.get("s124_polygons").and_then(Value::as_array) {
                    for poly_val in arr {
                        let verts: Vec<(f64, f64)> = poly_val
                            .get("vertices")
                            .and_then(Value::as_array)
                            .map(|va| {
                                va.iter()
                                    .filter_map(|pair| {
                                        let pa = pair.as_array()?;
                                        Some((pa.first()?.as_f64()?, pa.get(1)?.as_f64()?))
                                    })
                                    .collect()
                            })
                            .unwrap_or_default();
                        polygons.push(S124RestrictedPolygon {
                            warning_id: poly_val
                                .get("warning_id")
                                .and_then(Value::as_str)
                                .unwrap_or("S124-WARN")
                                .to_string(),
                            active: poly_val
                                .get("active")
                                .and_then(Value::as_bool)
                                .unwrap_or(true),
                            prohibits_entry: poly_val
                                .get("prohibits_entry")
                                .and_then(Value::as_bool)
                                .unwrap_or(true),
                            vertices: verts,
                        });
                    }
                }
                let s124_hit = polygons
                    .iter()
                    .any(|poly| poly.active && point_in_s124_polygon(lat, lon, &poly.vertices));
                let dec = enforce_nagumo_barrier_with_s124(
                    MaritimeAction::ProceedDirect,
                    speed,
                    ukc_m,
                    wave_m,
                    lat,
                    lon,
                    &polygons,
                    constraints,
                );
                Ok(json!({
                    "input_action": format!("{:?}", dec.input_action),
                    "safe_action": format!("{:?}", dec.safe_action),
                    "clamped": dec.clamped,
                    "s124_polygon_hit": s124_hit,
                    "barrier_margin": dec.barrier_margin,
                    "max_safe_speed_knots": dec.max_safe_speed_knots,
                    "reason_code": dec.reason_code,
                }))
            }
            "cfc" => {
                if p.get("reset").and_then(Value::as_bool) == Some(true) {
                    self.cfc.reset();
                }
                let dt_seconds = p.get("dt_seconds").and_then(Value::as_f64).unwrap_or(1.5);
                let features = p
                    .get("features")
                    .and_then(Value::as_array)
                    .map(|arr| {
                        [
                            arr.first().and_then(Value::as_f64).unwrap_or(0.35),
                            arr.get(1).and_then(Value::as_f64).unwrap_or(0.25),
                            arr.get(2).and_then(Value::as_f64).unwrap_or(0.20),
                            arr.get(3).and_then(Value::as_f64).unwrap_or(0.05),
                        ]
                    })
                    .unwrap_or([0.35, 0.25, 0.20, 0.05]);
                let sample = TelemetrySample {
                    dt_seconds,
                    features,
                };
                let score = self.cfc.anomaly_score(&sample);
                Ok(json!({
                    "anomaly_score": score,
                    "hidden_state": self.cfc.state,
                    "dt_seconds": dt_seconds,
                }))
            }
            "commercial_intel" => {
                let fin = evaluate_financials(FinancialInput {
                    capex_keur: p.get("capex_keur").and_then(Value::as_f64).unwrap_or(240.0),
                    annual_opex_keur: p
                        .get("annual_opex_keur")
                        .and_then(Value::as_f64)
                        .unwrap_or(72.0),
                    annual_revenue_keur: p
                        .get("annual_revenue_keur")
                        .and_then(Value::as_f64)
                        .unwrap_or(210.0),
                    discount_rate: p
                        .get("discount_rate")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.08),
                    horizon_years: p.get("horizon_years").and_then(Value::as_u64).unwrap_or(7)
                        as u32,
                    revenue_volatility: p
                        .get("revenue_volatility")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.14),
                    seed: p.get("seed").and_then(Value::as_u64).unwrap_or(42),
                });
                let trim = evaluate_ropax_trim(RopaxTrimInput {
                    lane_meters_used: p
                        .get("lane_meters_used")
                        .and_then(Value::as_f64)
                        .unwrap_or(360.0),
                    lane_meters_cap: p
                        .get("lane_meters_cap")
                        .and_then(Value::as_f64)
                        .unwrap_or(450.0),
                    forward_load_tons: p
                        .get("forward_load_tons")
                        .and_then(Value::as_f64)
                        .unwrap_or(205.0),
                    aft_load_tons: p
                        .get("aft_load_tons")
                        .and_then(Value::as_f64)
                        .unwrap_or(200.0),
                    port_load_tons: p
                        .get("port_load_tons")
                        .and_then(Value::as_f64)
                        .unwrap_or(192.0),
                    starboard_load_tons: p
                        .get("starboard_load_tons")
                        .and_then(Value::as_f64)
                        .unwrap_or(195.0),
                });
                let fueleu = evaluate_fueleu_ets(
                    p.get("distance_nm").and_then(Value::as_f64).unwrap_or(42.0),
                    p.get("speed_knots").and_then(Value::as_f64).unwrap_or(14.0),
                    p.get("hybrid_shore_ratio")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.22),
                    p.get("ets_price_eur_per_ton")
                        .and_then(Value::as_f64)
                        .unwrap_or(74.0),
                );
                let tariff = compute_tariff_emsr_b(
                    p.get("fare_eur").and_then(Value::as_f64).unwrap_or(38.0),
                    p.get("competitor_fare_eur")
                        .and_then(Value::as_f64)
                        .unwrap_or(41.0),
                    p.get("vessel_capacity")
                        .and_then(Value::as_u64)
                        .unwrap_or(450) as u32,
                    p.get("high_yield_fare_eur")
                        .and_then(Value::as_f64)
                        .unwrap_or(68.0),
                    p.get("mean_high_demand")
                        .and_then(Value::as_f64)
                        .unwrap_or(85.0),
                );
                let island_code = match p.get("island_code").and_then(Value::as_str) {
                    Some("GRJTR") => "GRJTR",
                    Some("ITVCE") => "ITVCE",
                    _ => "GRSMI",
                };
                let pso = verify_island_quota_and_pso(
                    island_code,
                    p.get("daily_pax").and_then(Value::as_u64).unwrap_or(1_200) as u32,
                    p.get("annual_sailings")
                        .and_then(Value::as_u64)
                        .unwrap_or(180) as u32,
                    p.get("off_peak_months")
                        .and_then(Value::as_u64)
                        .unwrap_or(8) as u32,
                );
                Ok(json!({
                    "financials": {
                        "npv_keur": fin.npv_keur,
                        "irr_pct": fin.irr_pct,
                        "payback_years": fin.payback_years,
                        "mc_p10_npv": fin.mc_p10_npv,
                        "mc_p50_npv": fin.mc_p50_npv,
                        "mc_p90_npv": fin.mc_p90_npv,
                    },
                    "ropax_stability": {
                        "deck_utilization_pct": trim.deck_utilization_pct,
                        "trim_deg": trim.trim_deg,
                        "heel_deg": trim.heel_deg,
                        "gm_m": trim.gm_m,
                        "stable": trim.stable,
                    },
                    "fueleu_ets": {
                        "fuel_intensity_g_co2e_mj": fueleu.fuel_intensity_g_co2e_mj,
                        "target_g_co2e_mj": fueleu.target_g_co2e_mj,
                        "eu_ets_cost_eur": fueleu.eu_ets_cost_eur,
                        "compliance_surplus": fueleu.compliance_surplus,
                    },
                    "tariff_emsr_b": {
                        "mnl_market_share": tariff.mnl_market_share,
                        "emsr_b_protected_seats": tariff.emsr_b_protected_seats,
                        "recommended_fare_eur": tariff.recommended_fare_eur,
                    },
                    "island_quota_pso": {
                        "island_code": pso.island_code,
                        "within_quota": pso.within_quota,
                        "pso_subsidy_valid": pso.pso_subsidy_valid,
                        "daily_quota": pso.daily_quota,
                    }
                }))
            }
            "darwin_policy" => {
                let initial = PolicyGenome {
                    shelter_threshold: p
                        .get("shelter_threshold")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.62),
                    ais_gap_weight: p
                        .get("ais_gap_weight")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.60),
                    fuel_penalty_weight: p
                        .get("fuel_penalty_weight")
                        .and_then(Value::as_f64)
                        .unwrap_or(0.65),
                };
                let generations = (p.get("generations").and_then(Value::as_u64).unwrap_or(32)
                    as usize)
                    .clamp(1, 250);
                let seed = p.get("seed").and_then(Value::as_u64).unwrap_or(1337);
                let (init_fit, init_safe) = DarwinEvolver::evaluate(&initial);
                let mut evolver = DarwinEvolver::new(initial, seed);
                let history = evolver.evolve(generations);
                let (_, final_safe) = DarwinEvolver::evaluate(&evolver.best);
                Ok(json!({
                    "generations": history.len(),
                    "initial_fitness": init_fit,
                    "initial_safety_passed": init_safe,
                    "best_fitness": evolver.best_fitness,
                    "best_safety_passed": final_safe,
                    "best_genome": {
                        "shelter_threshold": evolver.best.shelter_threshold,
                        "ais_gap_weight": evolver.best.ais_gap_weight,
                        "fuel_penalty_weight": evolver.best.fuel_penalty_weight,
                    }
                }))
            }
            "egraph" => {
                let mut eg = EGraph::new();
                let left_sym = p
                    .get("left_terminal")
                    .and_then(Value::as_str)
                    .unwrap_or("GRPIR-E2-B1");
                let right_sym = p
                    .get("right_terminal")
                    .and_then(Value::as_str)
                    .unwrap_or("GRPIR-E2-B2");
                let op = p
                    .get("route_operator")
                    .and_then(Value::as_str)
                    .unwrap_or("diversion_berth_route");
                let unify = p
                    .get("declare_terminals_equivalent")
                    .and_then(Value::as_bool)
                    .unwrap_or(true);

                let c_left = eg.add(left_sym, Vec::new());
                let c_right = eg.add(right_sym, Vec::new());
                let r_left = eg.add(op, vec![c_left]);
                let r_right = eg.add(op, vec![c_right]);
                let before_eq = eg.are_equivalent(r_left, r_right);
                if unify {
                    let _ = eg.union(c_left, c_right);
                    eg.rebuild();
                }
                let after_eq = eg.are_equivalent(r_left, r_right);
                let classes = eg.num_classes();
                Ok(json!({
                    "route_operator": op,
                    "equivalent_before_union": before_eq,
                    "equivalent_after_rebuild": after_eq,
                    "distinct_eclasses": classes,
                }))
            }
            "hal_sim" => {
                let compute_ops = p
                    .get("compute_ops")
                    .and_then(Value::as_u64)
                    .unwrap_or(25_000_000);
                let enable_teg_orc = p
                    .get("enable_teg_orc")
                    .and_then(Value::as_bool)
                    .unwrap_or(true);
                let mut profiles = Vec::with_capacity(HardwareProfile::ALL.len());
                for prof in HardwareProfile::ALL {
                    let base = estimate_hal_budget(prof, compute_ops, enable_teg_orc);
                    let ext = estimate_extended_hal(prof, compute_ops, enable_teg_orc);
                    profiles.push(json!({
                        "code": prof.code(),
                        "estimated_energy_mj": base.estimated_energy_mj,
                        "recovered_heat_mj": base.recovered_heat_mj,
                        "net_energy_mj": ext.net_energy_mj,
                        "latency_ms": ext.latency_ms,
                        "integrity_confidence": ext.integrity_confidence,
                        "silicon_ready": ext.silicon_ready,
                    }));
                }
                Ok(json!({
                    "compute_ops": compute_ops,
                    "enable_teg_orc": enable_teg_orc,
                    "profiles": profiles,
                }))
            }
            "hydromech" => {
                let distance_nm = p.get("distance_nm").and_then(Value::as_f64).unwrap_or(42.0);
                let heading_deg = p
                    .get("heading_deg")
                    .and_then(Value::as_f64)
                    .unwrap_or(135.0);
                let ordered_stw_knots = p
                    .get("ordered_stw_knots")
                    .and_then(Value::as_f64)
                    .unwrap_or(14.0);
                let phy = CmemsPhy001024Cell {
                    lat_deg: p.get("lat_deg").and_then(Value::as_f64).unwrap_or(37.94),
                    lon_deg: p.get("lon_deg").and_then(Value::as_f64).unwrap_or(23.64),
                    uo_east_ms: p.get("uo_east_ms").and_then(Value::as_f64).unwrap_or(0.35),
                    vo_north_ms: p
                        .get("vo_north_ms")
                        .and_then(Value::as_f64)
                        .unwrap_or(-0.20),
                    sst_celsius: p.get("sst_celsius").and_then(Value::as_f64).unwrap_or(21.0),
                };
                let wav = CmemsWav001027Cell {
                    hs_m: p.get("hs_m").and_then(Value::as_f64).unwrap_or(1.65),
                    tp_s: p.get("tp_s").and_then(Value::as_f64).unwrap_or(7.5),
                    mean_dir_from_deg: p
                        .get("mean_dir_from_deg")
                        .and_then(Value::as_f64)
                        .unwrap_or(320.0),
                };
                let buoy = p
                    .get("buoy_wave_height_m")
                    .and_then(Value::as_f64)
                    .map(|bh| NdbcBuoyObservation {
                        station_id: "NDBC-BUOY".to_string(),
                        observed_unix_s: 1_796_000_000,
                        wind_dir_from_deg: 320.0,
                        wind_speed_ms: 9.2,
                        wave_height_m: bh,
                        dominant_period_s: 7.2,
                        sea_temp_c: 20.8,
                    });
                let buoy_validation = buoy
                    .as_ref()
                    .map(|b| validate_cmems_against_ndbc_buoy(wav, b));
                let res = compute_cmems_hydromech_voyage(
                    distance_nm,
                    heading_deg,
                    ordered_stw_knots,
                    VesselHydroParams::default(),
                    phy,
                    wav,
                    buoy.as_ref(),
                );
                Ok(json!({
                    "sog_knots": res.sog_knots,
                    "current_assist_knots": res.current_assist_knots,
                    "wave_speed_loss_knots": res.wave_speed_loss_knots,
                    "eta_hours": res.eta_hours,
                    "fuel_rate_mt_per_hr": res.fuel_rate_mt_per_hr,
                    "total_fuel_mt": res.total_fuel_mt,
                    "co2_mt": res.co2_mt,
                    "calibrated_hs_m": res.calibrated_hs_m,
                    "ndbc_bias_m": buoy_validation.as_ref().map(|v| v.bias_m),
                    "ndbc_confidence": buoy_validation.as_ref().map(|v| v.assimilated_confidence),
                }))
            }
            "lean4_bridge" => {
                let olean = verify_lean4_kernel_gate_olean(workspace_root);
                let proposal = BerthSafetyProposal {
                    vessel_imo: p
                        .get("vessel_imo")
                        .and_then(Value::as_u64)
                        .unwrap_or(9552070) as u32,
                    port_unlocode: p
                        .get("port_unlocode")
                        .and_then(Value::as_str)
                        .unwrap_or("GRPIR")
                        .to_string(),
                    vessel_loa_mm: p
                        .get("vessel_loa_mm")
                        .and_then(Value::as_u64)
                        .unwrap_or(148_000),
                    vessel_beam_mm: p
                        .get("vessel_beam_mm")
                        .and_then(Value::as_u64)
                        .unwrap_or(24_000),
                    vessel_draft_mm: p
                        .get("vessel_draft_mm")
                        .and_then(Value::as_u64)
                        .unwrap_or(6_200),
                    squat_mm: p.get("squat_mm").and_then(Value::as_u64).unwrap_or(400),
                    wave_heave_mm: p
                        .get("wave_heave_mm")
                        .and_then(Value::as_u64)
                        .unwrap_or(300),
                    berth_max_loa_mm: p
                        .get("berth_max_loa_mm")
                        .and_then(Value::as_u64)
                        .unwrap_or(210_000),
                    berth_max_beam_mm: p
                        .get("berth_max_beam_mm")
                        .and_then(Value::as_u64)
                        .unwrap_or(32_000),
                    port_depth_mm: p
                        .get("port_depth_mm")
                        .and_then(Value::as_u64)
                        .unwrap_or(10_500),
                    min_ukc_mm: p.get("min_ukc_mm").and_then(Value::as_u64).unwrap_or(1_500),
                };

                let berth_script = SandboxedLean4KernelBridge::render_berth_proof_script(&proposal);
                let ops_proposal = QuantizedOperationalProposal {
                    vessel_imo: proposal.vessel_imo,
                    port_unlocode: "GRPIR".to_string(),
                    vessel_loa_mm: proposal.vessel_loa_mm,
                    vessel_beam_mm: proposal.vessel_beam_mm,
                    vessel_draft_mm: proposal.vessel_draft_mm,
                    squat_mm: proposal.squat_mm,
                    wave_heave_mm: proposal.wave_heave_mm,
                    berth_max_loa_mm: proposal.berth_max_loa_mm,
                    berth_max_beam_mm: proposal.berth_max_beam_mm,
                    port_depth_mm: proposal.port_depth_mm,
                    min_ukc_mm: proposal.min_ukc_mm,
                    visibility_milli_nm: 3_500,
                    rec_speed_ckn: 1_800,
                    safe_speed_ckn: 1_450,
                    daily_nav_tenths_hr: 160,
                    bridge_watches: 3,
                    export_mode: ExportMode::AuthorityTechnical,
                    export_fields: vec![QuantizedExportField {
                        field_id: "netMarginEur".to_string(),
                        is_commercial_secret: true,
                        is_redacted: true,
                    }],
                };
                let ops_script =
                    SandboxedLean4KernelBridge::render_full_operational_proof_script(&ops_proposal);
                let sample_bnat = u64_to_bnat_term(proposal.min_ukc_mm);
                let script_sha256 = hex::encode(Sha256::digest(berth_script.as_bytes()));

                let run_live_kernel = p
                    .get("execute_live_lean_subprocess")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                let live_kernel_proof_sha256 = if run_live_kernel {
                    if let Some(bridge) =
                        SandboxedLean4KernelBridge::discover_from_workspace(workspace_root)
                    {
                        match bridge.verify_berth_proposal(&proposal, LEAN4_DEFAULT_TIMEOUT_MS) {
                            Ok(proof_sha) => Some(proof_sha),
                            Err(diag) => {
                                return Err(format!("LEAN4_PROOF_REJECTED:{diag:?}"));
                            }
                        }
                    } else {
                        None
                    }
                } else {
                    None
                };

                let envelope_arithmetically_sound = proposal.vessel_loa_mm
                    <= proposal.berth_max_loa_mm
                    && proposal.vessel_beam_mm <= proposal.berth_max_beam_mm
                    && proposal
                        .vessel_draft_mm
                        .saturating_add(proposal.squat_mm)
                        .saturating_add(proposal.wave_heave_mm)
                        .saturating_add(proposal.min_ukc_mm)
                        <= proposal.port_depth_mm;

                Ok(json!({
                    "olean_verification": olean,
                    "envelope_arithmetically_sound": envelope_arithmetically_sound,
                    "bnat_min_ukc_term": sample_bnat,
                    "berth_proof_script_sha256": script_sha256,
                    "ops_proof_script_len": ops_script.len(),
                    "axiom_audit_self_test": SandboxedLean4KernelBridge::verify_axiom_audit_output(
                        "'candidate_berth_verified' does not depend on any axioms\n"
                    ),
                    "live_kernel_proof_sha256": live_kernel_proof_sha256,
                }))
            }
            unknown => Err(format!("UNKNOWN_CORE_ENGINE:{unknown}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_12_core_engines_and_compiled_lean4_kernel_gate_olean_verify() -> Result<(), String> {
        let root = resolve_workspace_root();
        let olean = verify_lean4_kernel_gate_olean(&root);
        assert!(
            olean.olean_present,
            "KernelGate.olean missing at {}",
            olean.olean_path
        );
        assert!(
            olean.olean_magic_valid,
            "KernelGate.olean failed 'olean' magic header check"
        );
        assert!(olean
            .kernel_gate_olean_sha256
            .as_ref()
            .is_some_and(|h| h.len() == 64));
        assert!(olean.zero_sorry_source_verified);

        let mut svc = CoreEnginesService::new();
        let cat = svc.catalog(&root);
        assert_eq!(cat.get("engine_count").and_then(Value::as_u64), Some(12));

        let batch = svc.evaluate(
            &CoreEngineEvaluateRequest {
                engine: "all".to_string(),
                params: json!({ "buoy_wave_height_m": 1.4 }),
            },
            &root,
        )?;
        assert_eq!(
            batch.get("evaluated_count").and_then(Value::as_u64),
            Some(12)
        );
        let res_map = batch
            .get("results")
            .and_then(Value::as_object)
            .ok_or("missing results map")?;
        for id in CORE_ENGINE_IDS {
            assert!(res_map.contains_key(id), "missing output for engine {id}");
        }
        Ok(())
    }
}
