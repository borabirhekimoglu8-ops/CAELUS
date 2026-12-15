//! `CAELUS Çekirdek v7` — Autonomous Living Maritime Brain HTTP, SSE & Background Heartbeat API.
//!
//! Exposes live endpoints for:
//! - Zero-prompt continuous perception & Global Workspace broadcasts (`/api/v1/core/v7/status`,
//!   `/api/v1/core/v7/workspace`, `/api/v1/core/v7/perceive`, `/api/v1/core/v7/stream`)
//! - DARPA L2M continual online calibration with SQLite WAL persistence (`/api/v1/core/v7/learn`,
//!   `/api/v1/core/v7/learn/{vessel_id}`)
//! - Differential-game HJI + Clarabel CBF-SOCP real-time safety shield (`/api/v1/core/v7/shield`)
//! - Multi-vessel Structural Causal Model & CVaR-95 counterfactual cascade (`/api/v1/core/v7/counterfactual-fleet`)
//! - Wasmtime fuel/memory-bounded strategy evolution under immutable Ada SPARK 2014 + Lean 4 lock
//!   (`/api/v1/core/v7/evolve`, `/api/v1/core/v7/skills`)
//! - `Ed25519 + ML-KEM-768` certified plan envelopes & fail-closed 1-bit tamper gate
//!   (`/api/v1/core/v7/plans/issue`, `/api/v1/core/v7/plans/execute` -> HTTP 403 `PLAN_CERTIFICATION_FAILED`)
//! - Verified `deny.toml`-compliant primary research catalog (`/api/v1/core/v7/sources-catalog`).

use crate::state::AppState;
use crate::wasm_host::WasmtimeWasiStrategySandbox;
use axum::{
    body::Bytes,
    extract::{Path as AxumPath, State},
    http::StatusCode,
    response::{
        sse::{Event as SseEvent, KeepAlive, Sse},
        IntoResponse, Response,
    },
    Json,
};
use caelus_assistant::v7_autonomous_mind::{
    evaluate_counterfactual_fleet_cascade, issue_certified_plan_envelope,
    load_verified_sources_catalog, simulate_and_verify_adversarial_encounter,
    verify_and_authorize_certified_plan_envelope, AdversarialEncounterRequest,
    AutonomousCognitiveEpisode, CaelusAutonomousBrainV7, CandidateStrategyProposal,
    CertifiedAutonomousPlanEnvelope, CompoundFleetDisruptionInput, ContinualObservationInput,
    IssueCertifiedPlanRequest, WorldPerceptionFrame, PLAN_CERTIFICATION_FAILED_CODE,
};
use chrono::Utc;
use futures_util::stream;
use serde::Deserialize;
use serde_json::{json, Value};
use std::convert::Infallible;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, TryLockError};
use std::time::{Duration, Instant};
use tokio::sync::broadcast;
use tokio::time::MissedTickBehavior;

fn v7_err(status: StatusCode, code: &str, detail: impl Into<String>) -> Response {
    (
        status,
        Json(json!({
            "ok": false,
            "error": code,
            "code": code,
            "detail": detail.into(),
        })),
    )
        .into_response()
}

// ─────────────── 1. Status, Global Workspace, SSE Stream & Sources Catalog ───────────────

fn build_v7_status_body(guard: &CaelusAutonomousBrainV7) -> Value {
    let status = guard.status_report();
    let learned: Vec<Value> = guard
        .continual_learner
        .all_records()
        .iter()
        .map(|r| {
            let s = r.summary_report();
            json!({
                "vessel_id": s.vessel_id,
                "corridor_id": s.corridor_id,
                "observations": s.observation_index,
                "learned_hull_drag_multiplier": s.learned_hull_drag_multiplier,
                "initial_20_rmse": s.initial_20_rmse,
                "recent_20_rmse": s.recent_20_rmse,
                "rmse_ratio": s.rmse_ratio_recent_over_initial,
            })
        })
        .collect();
    json!({
        "ok": status.ok,
        "status": status,
        "continual_learning_vessels": learned,
    })
}

fn build_v7_workspace_body(guard: &CaelusAutonomousBrainV7) -> Value {
    let episodes = guard.recent_episodes().to_vec();
    json!({
        "ok": true,
        "salience_baseline": guard.perception.salience_baseline(),
        "total_frames_perceived": guard.perception.total_frames_perceived(),
        "total_workspace_ignitions": guard.perception.total_workspace_ignitions(),
        "episode_count": episodes.len(),
        "episodes": episodes,
        "timestamp_utc": Utc::now().to_rfc3339(),
    })
}

/// Recomputes both read-only views and publishes them lock-free over `tokio::sync::watch` so HTTP
/// readers (`/api/v1/core/v7/status`, `/api/v1/core/v7/workspace`, `/api/v1/core/v7/stream`) never
/// wait on `v7_mind` or `core_orchestrator` mutexes.
pub(crate) fn refresh_v7_read_cache(state: &AppState, guard: &CaelusAutonomousBrainV7) {
    let status = build_v7_status_body(guard);
    let workspace = build_v7_workspace_body(guard);
    let now = Instant::now();
    let _ = state
        .v7_status_watch_tx
        .send_replace((Arc::new(status), now));
    let _ = state
        .v7_workspace_watch_tx
        .send_replace((Arc::new(workspace), now));
}

/// Primes both lock-free `watch` snapshots before the heartbeat starts (called at boot).
pub(crate) fn prime_v7_read_cache(state: &AppState) {
    if let Ok(guard) = state.v7_mind.lock() {
        refresh_v7_read_cache(state, &guard);
    }
}

/// Runs one autonomous perception episode using strict Snapshot -> Compute -> Commit locking:
/// 1. Brief `v7_mind` lock (`< 1 ms`) for `begin_perception`, then unlock.
/// 2. If specialist agents are selected: brief `core_orchestrator` lock (`< 1 ms`) for
///    `prepare_dispatch`, unlock, run all slow SLM / SPARK / Lean4 / research work **lock-free**
///    (`execute_unlocked`), then brief `core_orchestrator` lock for `commit_dispatch`.
/// 3. Brief `v7_mind` lock (`< 1 ms`) for `complete_perception` + `watch` snapshot publication.
///
/// Neither `v7_mind` nor `core_orchestrator` is ever held across SLM inference, and the two locks
/// are never held simultaneously.
fn perceive_episode_with_short_mind_lock(
    state: &AppState,
    frame: &WorldPerceptionFrame,
    airgap: bool,
    ks: &caelus_vault::device_keystore::DeviceKeystoreMaterial,
) -> Result<AutonomousCognitiveEpisode, String> {
    let pending = state
        .v7_mind
        .lock()
        .map_err(|_| "V7_MIND_MUTEX_POISONED".to_string())?
        .begin_perception(frame);
    let orchestrator_run = match pending.dispatch_request() {
        Some(req) => {
            let prepared = state
                .core_orchestrator
                .lock()
                .map_err(|_| "CORE_ORCHESTRATOR_MUTEX_POISONED".to_string())?
                .prepare_dispatch(req, airgap);
            let computed = prepared.execute_unlocked(Some(ks));
            let report = state
                .core_orchestrator
                .lock()
                .map_err(|_| "CORE_ORCHESTRATOR_MUTEX_POISONED".to_string())?
                .commit_dispatch(computed);
            Some(report)
        }
        None => None,
    };
    let mut mind_guard = state
        .v7_mind
        .lock()
        .map_err(|_| "V7_MIND_MUTEX_POISONED".to_string())?;
    let episode = mind_guard.complete_perception(pending, orchestrator_run, Some(ks));
    refresh_v7_read_cache(state, &mind_guard);
    Ok(episode)
}

fn serve_watch_snapshot(
    state: &AppState,
    watch_rx: &tokio::sync::watch::Receiver<(Arc<Value>, Instant)>,
) -> Response {
    let (body_arc, taken_at) = watch_rx.borrow().clone();
    let lock_busy = matches!(state.v7_mind.try_lock(), Err(TryLockError::WouldBlock));
    let mut body = (*body_arc).clone();
    if let Some(obj) = body.as_object_mut() {
        obj.insert("snapshot".to_string(), Value::Bool(lock_busy));
        if lock_busy {
            obj.insert(
                "snapshot_age_ms".to_string(),
                json!(taken_at.elapsed().as_millis() as u64),
            );
        }
    }
    (StatusCode::OK, Json(body)).into_response()
}

pub(crate) async fn v7_mind_status_handler(State(state): State<Arc<AppState>>) -> Response {
    serve_watch_snapshot(&state, &state.v7_status_watch_rx)
}

pub(crate) async fn v7_mind_workspace_handler(State(state): State<Arc<AppState>>) -> Response {
    serve_watch_snapshot(&state, &state.v7_workspace_watch_rx)
}

pub(crate) async fn v7_mind_stream_sse_handler(
    State(state): State<Arc<AppState>>,
) -> Sse<impl futures_util::Stream<Item = Result<SseEvent, Infallible>>> {
    let status_body = state.v7_status_watch_rx.borrow().0.clone();
    let workspace_body = state.v7_workspace_watch_rx.borrow().0.clone();
    let latest_episode = workspace_body
        .get("episodes")
        .and_then(Value::as_array)
        .and_then(|arr| arr.last())
        .cloned();
    let initial_snapshot = json!({
        "type": "V7_MIND_STREAM_CONNECTED",
        "status": status_body.get("status").cloned().unwrap_or(Value::Null),
        "latest_episode": latest_episode,
        "timestamp_utc": Utc::now().to_rfc3339(),
    })
    .to_string();

    let rx = state.v7_mind_tx.subscribe();
    let event_stream = stream::unfold(
        (Some(initial_snapshot), rx),
        |(mut init, mut sub)| async move {
            if let Some(first) = init.take() {
                let evt = SseEvent::default().event("v7_cognitive_event").data(first);
                return Some((Ok(evt), (None, sub)));
            }
            loop {
                match sub.recv().await {
                    Ok(msg) => {
                        let evt = SseEvent::default().event("v7_cognitive_event").data(msg);
                        return Some((Ok(evt), (None, sub)));
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => return None,
                }
            }
        },
    );
    Sse::new(event_stream).keep_alive(KeepAlive::default())
}

pub(crate) async fn v7_mind_sources_catalog_handler(
    State(state): State<Arc<AppState>>,
) -> Response {
    let catalog = load_verified_sources_catalog(&state.workspace_root);
    (StatusCode::OK, Json(catalog)).into_response()
}

// ─────────────── 2. Unprompted Autonomous World Perception (`BLIND-01`) ───────────────

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum PerceiveBodyEnvelope {
    BatchWrapped { frames: Vec<WorldPerceptionFrame> },
    BatchArray(Vec<WorldPerceptionFrame>),
    Single(Box<WorldPerceptionFrame>),
}

pub(crate) async fn v7_mind_perceive_handler(
    State(state): State<Arc<AppState>>,
    body: Bytes,
) -> Response {
    let parsed: PerceiveBodyEnvelope = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            return v7_err(
                StatusCode::BAD_REQUEST,
                "INVALID_PERCEPTION_FRAME_PAYLOAD",
                e.to_string(),
            );
        }
    };
    let frames: Vec<WorldPerceptionFrame> = match parsed {
        PerceiveBodyEnvelope::BatchWrapped { frames } => frames,
        PerceiveBodyEnvelope::BatchArray(arr) => arr,
        PerceiveBodyEnvelope::Single(one) => vec![*one],
    };
    if frames.is_empty() {
        return v7_err(
            StatusCode::BAD_REQUEST,
            "EMPTY_PERCEPTION_FRAME_BATCH",
            "at least 1 world telemetry frame is required",
        );
    }

    let state_run = Arc::clone(&state);
    let join_res = tokio::task::spawn_blocking(move || {
        let ks = state_run.clone_keystore_material();
        let airgap = state_run.wasm.is_airgap_strict();
        let mut episodes = Vec::with_capacity(frames.len());
        let mut ignited_count = 0usize;

        for frame in &frames {
            let ep = perceive_episode_with_short_mind_lock(&state_run, frame, airgap, &ks)?;

            if ep.residuals.workspace_ignited {
                ignited_count = ignited_count.saturating_add(1);
                if let Ok(mut cguard) = state_run.crypto_vault.lock() {
                    let raw = serde_json::to_vec(&ep).unwrap_or_default();
                    let _ = cguard.append_signed_record(
                        format!("V7_EPISODE:{}", ep.episode_id),
                        format!("CAELUS_V7://autonomous-episode/imo/{}", ep.vessel_imo),
                        &ep.created_at_utc,
                        &raw,
                    );
                }
            }

            let evt = json!({
                "type": "V7_UNPROMPTED_PERCEPTION_EPISODE",
                "episode_id": ep.episode_id,
                "vessel_imo": ep.vessel_imo,
                "workspace_ignited": ep.residuals.workspace_ignited,
                "salience": ep.residuals.normalized_salience,
                "salience_baseline": ep.residuals.salience_baseline,
                "dominant_hypothesis": ep.self_critique.dominant_thesis_code,
                "dispatched_agents": ep.dispatched_agent_ids,
                "pq_sealed": ep.pq_audit_seal.is_some(),
            })
            .to_string();
            let _ = state_run.v7_mind_tx.send(evt.clone());
            let _ = state_run.events_tx.send(evt);
            episodes.push(ep);
        }

        Ok::<_, String>((episodes, ignited_count))
    })
    .await;

    match join_res {
        Ok(Ok((episodes, ignited_count))) => {
            let latest = episodes.last().cloned();
            (
                StatusCode::OK,
                Json(json!({
                    "ok": true,
                    "triggered_without_user_prompt": true,
                    "frames_processed": episodes.len(),
                    "ignited_count": ignited_count,
                    "latest_episode": latest,
                    "episodes": episodes,
                })),
            )
                .into_response()
        }
        Ok(Err(e)) => v7_err(StatusCode::INTERNAL_SERVER_ERROR, "V7_PERCEIVE_ERR", e),
        Err(e) => v7_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "V7_PERCEIVE_JOIN_ERR",
            e.to_string(),
        ),
    }
}

// ─────────────── 3. DARPA L2M Continual Online Calibration (`BLIND-02`) ───────────────

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum LearnBodyEnvelope {
    BatchWrapped {
        observations: Vec<ContinualObservationInput>,
    },
    BatchArray(Vec<ContinualObservationInput>),
    Single(Box<ContinualObservationInput>),
}

pub(crate) async fn v7_mind_learn_post_handler(
    State(state): State<Arc<AppState>>,
    body: Bytes,
) -> Response {
    let parsed: LearnBodyEnvelope = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            return v7_err(
                StatusCode::BAD_REQUEST,
                "INVALID_CONTINUAL_OBSERVATION_PAYLOAD",
                e.to_string(),
            );
        }
    };
    let observations: Vec<ContinualObservationInput> = match parsed {
        LearnBodyEnvelope::BatchWrapped { observations } => observations,
        LearnBodyEnvelope::BatchArray(arr) => arr,
        LearnBodyEnvelope::Single(one) => vec![*one],
    };
    if observations.is_empty() {
        return v7_err(
            StatusCode::BAD_REQUEST,
            "EMPTY_OBSERVATIONS_BATCH",
            "at least 1 observation is required",
        );
    }

    let mut step_reports = Vec::with_capacity(observations.len());
    let mut updated_by_vessel = std::collections::BTreeMap::new();

    {
        let Ok(mut mind_guard) = state.v7_mind.lock() else {
            return v7_err(
                StatusCode::INTERNAL_SERVER_ERROR,
                "V7_MIND_MUTEX_POISONED",
                "v7 mind lock failed",
            );
        };
        for obs in &observations {
            let (rep, rec) = mind_guard.continual_learner.observe(obs);
            updated_by_vessel.insert(rec.vessel_id.clone(), rec);
            step_reports.push(rep);
        }
        refresh_v7_read_cache(&state, &mind_guard);
    }

    for rec in updated_by_vessel.values() {
        if let Err(e) = state.db.upsert_v7_continual_learning(rec) {
            return v7_err(
                StatusCode::INTERNAL_SERVER_ERROR,
                "V7_CONTINUAL_PERSISTENCE_FAILED",
                e,
            );
        }
    }

    let final_rep = step_reports.last().cloned();
    if let Some(ref last) = final_rep {
        let pq_seal = state.seal_pq_hybrid_payload(
            b"CAELUS_V7_CONTINUAL_LEARNING_CHECKPOINT_V1",
            serde_json::to_vec(last).unwrap_or_default().as_slice(),
        );
        let evt = json!({
            "type": "V7_CONTINUAL_CALIBRATION_UPDATED",
            "vessel_id": last.vessel_id,
            "observations": last.observation_index,
            "initial_20_rmse": last.initial_20_rmse,
            "recent_20_rmse": last.recent_20_rmse,
            "rmse_ratio": last.rmse_ratio_recent_over_initial,
            "pq_sealed": pq_seal.is_some(),
        })
        .to_string();
        let _ = state.v7_mind_tx.send(evt.clone());
        let _ = state.events_tx.send(evt);
    }

    (
        StatusCode::OK,
        Json(json!({
            "ok": true,
            "steps_processed": step_reports.len(),
            "persisted_to_sqlite": true,
            "final_report": final_rep,
            "steps": step_reports,
        })),
    )
        .into_response()
}

pub(crate) async fn v7_mind_learn_get_handler(
    State(state): State<Arc<AppState>>,
    AxumPath(vessel_id): AxumPath<String>,
) -> Response {
    let Ok(guard) = state.v7_mind.lock() else {
        return v7_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "V7_MIND_MUTEX_POISONED",
            "v7 mind lock failed",
        );
    };
    let Some(rec) = guard
        .continual_learner
        .get_vessel_record(&vessel_id)
        .cloned()
    else {
        return v7_err(
            StatusCode::NOT_FOUND,
            "VESSEL_CONTINUAL_MEMORY_NOT_FOUND",
            format!("No continual learning record for '{vessel_id}'"),
        );
    };
    drop(guard);
    let summary = rec.summary_report();
    (
        StatusCode::OK,
        Json(json!({
            "ok": true,
            "vessel_id": rec.vessel_id,
            "summary": summary,
            "record": rec,
        })),
    )
        .into_response()
}

// ─────────────── 4. HJI + Clarabel CBF-SOCP Safety Shield (`BLIND-03`) ───────────────

pub(crate) async fn v7_mind_shield_handler(
    State(state): State<Arc<AppState>>,
    Json(req): Json<AdversarialEncounterRequest>,
) -> Response {
    let state_run = Arc::clone(&state);
    let join_res = tokio::task::spawn_blocking(move || {
        let ks = state_run.clone_keystore_material();
        let rep = simulate_and_verify_adversarial_encounter(&state_run.workspace_root, &req);
        let certified_plan = if rep.ok {
            let final_depth = rep
                .trajectory
                .last()
                .map_or(req.bathymetry.reference_depth_m, |s| s.water_depth_m);
            let final_squat = rep.trajectory.last().map_or(0.0, |s| s.dynamic_squat_m);
            let heave = caelus_assistant::v7_autonomous_mind::compute_wave_heave_allowance_m(
                req.significant_wave_m,
            );
            let mut gate_req =
                caelus_core::spark_gate_bridge::DualKernelSixGateRequest::canonical_self_test();
            gate_req.imo_candidate = req.vessel_imo;
            gate_req.port_unlocode = req.port_unlocode.clone();
            gate_req.berth.vessel_loa_mm = (req.vessel_loa_m * 1000.0).round() as i64;
            gate_req.berth.vessel_beam_mm = (req.vessel_beam_m * 1000.0).round() as i64;
            gate_req.berth.vessel_draft_mm = (req.vessel_draft_m * 1000.0).round() as i64;
            gate_req.berth.squat_mm = (final_squat * 1000.0).round() as i64;
            gate_req.berth.wave_heave_mm = (heave * 1000.0).round() as i64;
            gate_req.berth.berth_max_loa_mm = ((req.vessel_loa_m + 50.0) * 1000.0).round() as i64;
            gate_req.berth.berth_max_beam_mm = ((req.vessel_beam_m + 15.0) * 1000.0).round() as i64;
            gate_req.berth.port_depth_mm = (final_depth * 1000.0).round() as i64;
            gate_req.berth.min_ukc_mm = (req.min_ukc_m * 1000.0).round() as i64;
            gate_req.colreg19.cpa_mnm =
                ((rep.min_observed_separation_nm.min(90.0) * 1000.0).round() as u32)
                    .clamp(0, 100_000);
            gate_req.colreg19.min_cpa_mnm =
                ((req.min_separation_nm * 1000.0).round() as u32).clamp(0, 100_000);

            issue_certified_plan_envelope(
                &state_run.workspace_root,
                &ks,
                &IssueCertifiedPlanRequest {
                    vessel_imo: Some(req.vessel_imo),
                    port_unlocode: Some(req.port_unlocode),
                    commanded_speed_knots: Some(rep.final_shielded_speed_knots),
                    commanded_heading_deg: Some(rep.final_shielded_heading_deg),
                    dual_gate_override: Some(gate_req),
                },
            )
            .ok()
        } else {
            None
        };
        (rep, certified_plan)
    })
    .await;

    match join_res {
        Ok((rep, certified_plan)) => {
            let evt = json!({
                "type": "V7_SAFETY_SHIELD_VERIFIED",
                "ok": rep.ok,
                "shield_modified_nominal": rep.shield_modified_nominal,
                "collision_count": rep.collision_count,
                "grounding_count": rep.grounding_count,
                "min_separation_nm": rep.min_observed_separation_nm,
                "min_ukc_m": rep.min_observed_ukc_m,
                "dual_kernel_approved": rep.dual_kernel_report.approved,
            })
            .to_string();
            let _ = state.v7_mind_tx.send(evt);
            let status = if rep.ok {
                StatusCode::OK
            } else {
                StatusCode::CONFLICT
            };
            (
                status,
                Json(json!({
                    "ok": rep.ok,
                    "report": rep,
                    "certified_plan": certified_plan,
                })),
            )
                .into_response()
        }
        Err(e) => v7_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "V7_SHIELD_JOIN_ERR",
            e.to_string(),
        ),
    }
}

// ─────────────── 5. Counterfactual Fleet Cascade & CVaR-95 (`BLIND-04`) ───────────────

pub(crate) async fn v7_mind_counterfactual_fleet_handler(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CompoundFleetDisruptionInput>,
) -> Response {
    if req.vessels.is_empty() {
        return v7_err(
            StatusCode::BAD_REQUEST,
            "EMPTY_FLEET_VESSELS",
            "at least 1 vessel is required",
        );
    }
    let join_res =
        tokio::task::spawn_blocking(move || evaluate_counterfactual_fleet_cascade(&req)).await;
    match join_res {
        Ok(rep) => {
            let pq_seal = state.seal_pq_hybrid_payload(
                b"CAELUS_V7_COUNTERFACTUAL_FLEET_CVAR95_V1",
                serde_json::to_vec(&rep).unwrap_or_default().as_slice(),
            );
            let evt = json!({
                "type": "V7_COUNTERFACTUAL_FLEET_EVALUATED",
                "selected_policy": rep.selected_policy_code,
                "selected_cvar_95_usd": rep.selected_cvar_95_usd,
                "naive_greedy_cvar_95_usd": rep.naive_greedy_cvar_95_usd,
                "elapsed_ms": rep.elapsed_ms,
            })
            .to_string();
            let _ = state.v7_mind_tx.send(evt);
            (
                StatusCode::OK,
                Json(json!({
                    "ok": rep.ok,
                    "report": rep,
                    "pq_audit_seal": pq_seal,
                })),
            )
                .into_response()
        }
        Err(e) => v7_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "V7_COUNTERFACTUAL_JOIN_ERR",
            e.to_string(),
        ),
    }
}

// ─────────────── 6. Locked Wasmtime Sandboxed Skill Evolution (`BLIND-05`) ───────────────

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum EvolveBodyEnvelope {
    BatchWrapped {
        candidates: Vec<CandidateStrategyProposal>,
    },
    BatchArray(Vec<CandidateStrategyProposal>),
    Single(Box<CandidateStrategyProposal>),
}

pub(crate) async fn v7_mind_evolve_handler(
    State(state): State<Arc<AppState>>,
    body: Bytes,
) -> Response {
    let parsed: EvolveBodyEnvelope = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            return v7_err(
                StatusCode::BAD_REQUEST,
                "INVALID_CANDIDATE_STRATEGY_PAYLOAD",
                e.to_string(),
            );
        }
    };
    let candidates: Vec<CandidateStrategyProposal> = match parsed {
        EvolveBodyEnvelope::BatchWrapped { candidates } => candidates,
        EvolveBodyEnvelope::BatchArray(arr) => arr,
        EvolveBodyEnvelope::Single(one) => vec![*one],
    };
    if candidates.is_empty() {
        return v7_err(
            StatusCode::BAD_REQUEST,
            "EMPTY_CANDIDATES_BATCH",
            "at least 1 candidate strategy is required",
        );
    }

    let state_run = Arc::clone(&state);
    let join_res = tokio::task::spawn_blocking(move || {
        let ks = state_run.clone_keystore_material();
        let wasmtime_sandbox = WasmtimeWasiStrategySandbox {
            runtime: &state_run.wasm,
        };
        let mut verdicts = Vec::with_capacity(candidates.len());
        let mut newly_promoted = Vec::new();

        for cand in &candidates {
            let (verdict, promoted_opt) = {
                let Ok(mut mind_guard) = state_run.v7_mind.lock() else {
                    return Err("V7_MIND_MUTEX_POISONED".to_string());
                };
                let ws_root = mind_guard.workspace_root().to_path_buf();
                let lock = mind_guard.kernel_lock.clone();
                mind_guard.skill_registry.evaluate_and_maybe_promote(
                    &ws_root,
                    &lock,
                    &ks,
                    cand,
                    &wasmtime_sandbox,
                )?
            };

            if let Some(promoted) = promoted_opt {
                state_run.db.upsert_v7_promoted_skill(&promoted)?;
                newly_promoted.push(promoted);
            }

            let evt = json!({
                "type": "V7_SKILL_EVOLUTION_EVALUATED",
                "strategy_id": verdict.strategy_id,
                "accepted": verdict.accepted,
                "promoted": verdict.promoted,
                "safety_violation_count": verdict.safety_violation_count,
                "sandbox_engine": verdict.sandbox.sandbox_engine,
                "fuel_consumed": verdict.sandbox.fuel_consumed,
            })
            .to_string();
            let _ = state_run.v7_mind_tx.send(evt);
            verdicts.push(verdict);
        }

        let kernel_intact = state_run
            .v7_mind
            .lock()
            .ok()
            .and_then(|g| {
                refresh_v7_read_cache(&state_run, &g);
                g.kernel_lock
                    .verify_unmodified(&state_run.workspace_root)
                    .ok()
            })
            .unwrap_or(false);

        Ok((verdicts, newly_promoted, kernel_intact))
    })
    .await;

    match join_res {
        Ok(Ok((verdicts, promoted, kernel_intact))) => (
            StatusCode::OK,
            Json(json!({
                "ok": kernel_intact,
                "immutable_safety_kernel_intact": kernel_intact,
                "evaluated_count": verdicts.len(),
                "promoted_count": promoted.len(),
                "verdicts": verdicts,
                "promoted_skills": promoted,
            })),
        )
            .into_response(),
        Ok(Err(e)) => v7_err(StatusCode::UNPROCESSABLE_ENTITY, "V7_EVOLVE_ERR", e),
        Err(e) => v7_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "V7_EVOLVE_JOIN_ERR",
            e.to_string(),
        ),
    }
}

pub(crate) async fn v7_mind_skills_get_handler(State(state): State<Arc<AppState>>) -> Response {
    let Ok(guard) = state.v7_mind.lock() else {
        return v7_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "V7_MIND_MUTEX_POISONED",
            "v7 mind lock failed",
        );
    };
    let incumbent = guard.skill_registry.active_incumbent().clone();
    let promoted = guard.skill_registry.promoted_skills().to_vec();
    let rejected = guard.skill_registry.rejected_count();
    let lock = guard.kernel_lock.clone();
    let intact = lock
        .verify_unmodified(&state.workspace_root)
        .unwrap_or(false);
    drop(guard);

    (
        StatusCode::OK,
        Json(json!({
            "ok": intact,
            "immutable_safety_kernel_intact": intact,
            "kernel_lock": lock,
            "active_incumbent": incumbent,
            "promoted_count": promoted.len(),
            "rejected_count": rejected,
            "promoted_skills": promoted,
        })),
    )
        .into_response()
}

// ─────────────── 7. Certified Plan Envelopes & 1-Bit Tamper Gate (`BLIND-06`) ───────────────

pub(crate) async fn v7_mind_plan_issue_handler(
    State(state): State<Arc<AppState>>,
    body: Bytes,
) -> Response {
    let req: IssueCertifiedPlanRequest = if body.is_empty() {
        IssueCertifiedPlanRequest {
            vessel_imo: None,
            port_unlocode: None,
            commanded_speed_knots: None,
            commanded_heading_deg: None,
            dual_gate_override: None,
        }
    } else {
        match serde_json::from_slice(&body) {
            Ok(r) => r,
            Err(e) => {
                return v7_err(
                    StatusCode::BAD_REQUEST,
                    "INVALID_PLAN_ISSUE_REQUEST",
                    e.to_string(),
                );
            }
        }
    };

    let state_run = Arc::clone(&state);
    let join_res = tokio::task::spawn_blocking(move || {
        let ks = state_run.clone_keystore_material();
        issue_certified_plan_envelope(&state_run.workspace_root, &ks, &req)
    })
    .await;

    match join_res {
        Ok(Ok(envelope)) => (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "certified_plan": envelope,
            })),
        )
            .into_response(),
        Ok(Err(err)) => v7_err(StatusCode::FORBIDDEN, err.code, err.reason),
        Err(e) => v7_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "V7_PLAN_ISSUE_JOIN_ERR",
            e.to_string(),
        ),
    }
}

#[derive(Debug, Deserialize)]
struct WrappedPlanExecuteBody {
    certified_plan: CertifiedAutonomousPlanEnvelope,
}

pub(crate) async fn v7_mind_plan_execute_handler(
    State(state): State<Arc<AppState>>,
    body: Bytes,
) -> Response {
    if body.is_empty() {
        return v7_err(
            StatusCode::FORBIDDEN,
            PLAN_CERTIFICATION_FAILED_CODE,
            "EMPTY_CERTIFIED_PLAN_ENVELOPE",
        );
    }

    // Parse either direct `CertifiedAutonomousPlanEnvelope` or `{"certified_plan": ...}`.
    // Any wire-byte corruption from raw bit-flipping ALSO fails closed with HTTP 403 PLAN_CERTIFICATION_FAILED.
    let envelope: CertifiedAutonomousPlanEnvelope =
        if let Ok(direct) = serde_json::from_slice::<CertifiedAutonomousPlanEnvelope>(&body) {
            direct
        } else if let Ok(wrapped) = serde_json::from_slice::<WrappedPlanExecuteBody>(&body) {
            wrapped.certified_plan
        } else {
            let evt = json!({
                "type": "V7_CERTIFIED_PLAN_TAMPER_REJECTED",
                "code": PLAN_CERTIFICATION_FAILED_CODE,
                "reason": "CORRUPTED_OR_TAMPERED_ENVELOPE_WIRE_BYTES",
                "timestamp_utc": Utc::now().to_rfc3339(),
            })
            .to_string();
            let _ = state.v7_mind_tx.send(evt);
            return v7_err(
                StatusCode::FORBIDDEN,
                PLAN_CERTIFICATION_FAILED_CODE,
                "CORRUPTED_OR_TAMPERED_ENVELOPE_WIRE_BYTES",
            );
        };

    let state_run = Arc::clone(&state);
    let join_res = tokio::task::spawn_blocking(move || {
        let ks = state_run.clone_keystore_material();
        verify_and_authorize_certified_plan_envelope(&state_run.workspace_root, &ks, &envelope)
    })
    .await;

    match join_res {
        Ok(Ok((exec_rep, dual_rep))) => (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "execution": exec_rep,
                "dual_kernel": dual_rep,
            })),
        )
            .into_response(),
        Ok(Err(err)) => {
            let evt = json!({
                "type": "V7_CERTIFIED_PLAN_TAMPER_REJECTED",
                "code": err.code,
                "reason": err.reason,
                "timestamp_utc": Utc::now().to_rfc3339(),
            })
            .to_string();
            let _ = state.v7_mind_tx.send(evt);
            v7_err(StatusCode::FORBIDDEN, err.code, err.reason)
        }
        Err(e) => v7_err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "V7_PLAN_EXEC_JOIN_ERR",
            e.to_string(),
        ),
    }
}

// ─────────────── 8. Background Autonomous Cognitive Heartbeat Loop ───────────────

fn sample_background_world_frames(
    workspace_root: &Path,
    max_frames: usize,
) -> Vec<WorldPerceptionFrame> {
    let replay_path = workspace_root
        .join("data")
        .join("ais_replay_straits.ndjson");
    let cached_wave_m = caelus_ingest::feeds::load_cached_marine_wave_m(
        &workspace_root.join("data").join("offline_cache"),
    )
    .unwrap_or(0.85);

    let mut frames = Vec::new();
    let now_ms = Utc::now().timestamp_millis();
    if let Ok(file) = fs::File::open(&replay_path) {
        let reader = BufReader::new(file);
        for (idx, line) in reader.lines().map_while(Result::ok).enumerate() {
            if frames.len() >= max_frames {
                break;
            }
            if let Ok(val) = serde_json::from_str::<Value>(&line) {
                let imo = val
                    .get("imo")
                    .and_then(Value::as_str)
                    .and_then(|s| s.trim().parse::<u32>().ok())
                    .unwrap_or(9_217_254);
                let mmsi = val
                    .get("mmsi")
                    .and_then(Value::as_str)
                    .and_then(|s| s.trim().parse::<u32>().ok())
                    .unwrap_or(0);
                let lat = val.get("lat").and_then(Value::as_f64).unwrap_or(41.02);
                let lon = val.get("lon").and_then(Value::as_f64).unwrap_or(28.98);
                let sog = val.get("sog_knots").and_then(Value::as_f64).unwrap_or(11.5);
                let cog = val.get("cog_deg").and_then(Value::as_f64).unwrap_or(32.0);
                let src = val
                    .get("source_url")
                    .and_then(Value::as_str)
                    .unwrap_or("https://meri.digitraffic.fi/api/ais/v1/locations")
                    .to_string();

                frames.push(WorldPerceptionFrame {
                    frame_id: format!("bg-ais-{idx}"),
                    observed_at_ms: now_ms + (idx as i64) * 1_000,
                    vessel_imo: if imo >= 1_000_000 { imo } else { 9_217_254 },
                    mmsi,
                    lat_deg: lat,
                    lon_deg: lon,
                    sog_knots: sog,
                    cog_deg: cog,
                    ais_gap_minutes: 1.5,
                    expected_ais_interval_minutes: 2.0,
                    significant_wave_m: cached_wave_m,
                    wind_knots: 13.0,
                    surface_current_knots: 1.4,
                    water_depth_m: 29.0,
                    vessel_draft_m: 6.1,
                    observed_fuel_mt_per_hr: None,
                    approaching_corridor: Some("ISTANBUL_STRAIT".to_string()),
                    sanction_match_override: None,
                    source_uri: src,
                });
            }
        }
    }
    frames
}

struct HeartbeatInflightGuard<'a>(&'a AtomicBool);

impl Drop for HeartbeatInflightGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

/// Spawns the unprompted background cognitive perception loop inside `caelus_daemon` so
/// `CAELUS Çekirdek v7` continuously perceives live/cached AIS, metocean, and sanctions streams
/// even when zero user commands are issued.
/// Uses `MissedTickBehavior::Skip` and an atomic single-flight guard so slow SLM turns never
/// pile up overlapping heartbeat runs or starve HTTP endpoints.
pub(crate) fn spawn_v7_autonomous_mind_heartbeat(state: &Arc<AppState>) {
    let state_bg = Arc::clone(state);
    tokio::spawn(async move {
        let mut cursor = 0usize;
        let frames_pool = sample_background_world_frames(&state_bg.workspace_root, 12);
        let mut interval = tokio::time::interval(Duration::from_secs(20));
        interval.set_missed_tick_behavior(MissedTickBehavior::Skip);
        loop {
            interval.tick().await;
            if state_bg
                .v7_heartbeat_inflight
                .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
                .is_err()
            {
                continue;
            }
            let state_tick = Arc::clone(&state_bg);
            let frame_opt = if frames_pool.is_empty() {
                None
            } else {
                let item = frames_pool[cursor % frames_pool.len()].clone();
                cursor = cursor.wrapping_add(1);
                Some(item)
            };

            let _ = tokio::task::spawn_blocking(move || {
                let _inflight_guard = HeartbeatInflightGuard(&state_tick.v7_heartbeat_inflight);
                let ks = state_tick.clone_keystore_material();
                let airgap = state_tick.wasm.is_airgap_strict();
                let tick_no = {
                    let Ok(mut mind_guard) = state_tick.v7_mind.lock() else {
                        return;
                    };
                    let tick_no = mind_guard.increment_heartbeat_tick();
                    refresh_v7_read_cache(&state_tick, &mind_guard);
                    tick_no
                };
                if let Some(mut f) = frame_opt {
                    f.observed_at_ms = Utc::now().timestamp_millis();
                    if let Ok(ep) =
                        perceive_episode_with_short_mind_lock(&state_tick, &f, airgap, &ks)
                    {
                        let evt = json!({
                            "type": "V7_AUTONOMOUS_HEARTBEAT",
                            "tick": tick_no,
                            "episode_id": ep.episode_id,
                            "vessel_imo": ep.vessel_imo,
                            "salience": ep.residuals.normalized_salience,
                            "workspace_ignited": ep.residuals.workspace_ignited,
                            "dominant_hypothesis": ep.self_critique.dominant_thesis_code,
                        })
                        .to_string();
                        let _ = state_tick.v7_mind_tx.send(evt);
                    }
                }
            })
            .await;
        }
    });
}
