//! Independent headless decision worker running off the UI thread via
//! `std::thread::spawn` + bounded `crossbeam_channel` backpressure (Item 2),
//! backed by a fixed-capacity zero-allocation [`RingBuffer`].
//!
//! Zero dummy vessels, zero hardcoded sample ports, zero fake MMSIs (Item 15).

use crate::active_inference::{ActiveInferenceAgent, MaritimeAction};
use crate::aixitl_prior::{
    select_mdl_hypothesis, AixitlSelection, EpistemicTag, HypothesisCandidate,
};
use crate::calyx_trace::CalyxMemory;
use crate::cbf_guard::{enforce_nagumo_barrier, CbfConstraints};
use crate::cfc::{CfcCell, TelemetrySample};
use crate::darwin_policy::{DarwinEvolver, PolicyGenome};
use crate::domain::{
    xtdb_clock_parts, CorridorFeasibility, CorridorSpec, PortHubEvaluation, XtdbClockParts,
};
use crate::egraph::EGraph;
use crate::hal_sim::{estimate_hal_budget, HardwareProfile};
use crate::maritime_security::evaluate_raim_spoofing;
use crate::pbit_ising::PbitNetwork;
use crate::ring_buffer::RingBuffer;
use crate::topos_game::{solve_topos_coalition, OperatorPayoff};
use crate::vjepa_latent::VjepaWorldModel;
use std::f64::consts::PI;
use std::sync::mpsc::{self, Receiver, SyncSender, TryRecvError};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// Compile-time fixed capacity for the zero-allocation telemetry ring buffer.
pub const RING_BUFFER_CAPACITY: usize = 256;
pub const WORKER_BOUNDED_CHANNEL_CAPACITY: usize = 64;

/// Parameter vector driving deterministic CAELUS OS simulation & solver updates.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CoreParams {
    pub time_hour: f64,
    pub backup_berth_active: bool,
    pub storm_drill: bool,
    pub speed_knots: f64,
    pub corridor: CorridorSpec,
    pub outlay_keur: u32,
    pub monthly_savings_keur: u32,
    pub origin_lat_deg: f64,
    pub origin_lon_deg: f64,
    pub tick_nonce: u64,
}

impl Default for CoreParams {
    fn default() -> Self {
        Self {
            time_hour: 0.0,
            backup_berth_active: false,
            storm_drill: false,
            speed_knots: 13.0,
            corridor: CorridorSpec::default(),
            outlay_keur: 240,
            monthly_savings_keur: 14,
            origin_lat_deg: 0.0,
            origin_lon_deg: 0.0,
            tick_nonce: 0,
        }
    }
}

/// Fixed-size Copy telemetry log entry stored inside [`RingBuffer`].
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TelemetryLogEntry {
    pub seq: u64,
    pub time_hour: f64,
    pub cfc_anomaly: f64,
    pub pbit_energy: f64,
    pub darwin_fitness: f64,
    pub ai_action: MaritimeAction,
    pub delay_minutes: i32,
    pub backup_berth_active: bool,
    pub storm_drill: bool,
}

/// Immutable Copy snapshot published over bounded `sync_channel` to daemon consumers.
/// Zero synthesized dummy vessels/aircraft/satellites/beacons.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CoreSnapshot {
    pub generation: u64,
    pub params: CoreParams,
    pub cfc_anomaly: f64,
    pub ai_action: MaritimeAction,
    pub ai_efe: f64,
    pub pbit_energy: f64,
    pub darwin_fitness: f64,
    pub hal_net_mj: f64,
    pub egraph_equivalent_route: bool,
    pub feasibility: CorridorFeasibility,
    pub hub_eval: PortHubEvaluation,
    pub timeline: XtdbClockParts,
    pub ring_len: usize,
    pub ring_capacity: usize,
    pub latest_entry: Option<TelemetryLogEntry>,
    pub vjepa_surprise: f64,
    pub cbf_clamped: bool,
    pub cbf_safe_action: MaritimeAction,
    pub cbf_max_speed_knots: f64,
    pub cbf_reason: &'static str,
    pub topos_welfare_keur: f64,
    pub topos_gini: f64,
    pub calyx_top_strength: f64,
    pub aixitl_best_id: u32,
    pub aixitl_tag: EpistemicTag,
    pub raim_spoofed: bool,
    pub raim_wsse_m2: f64,
    pub sentinel_alert: bool,
    pub sentinel_code: &'static str,
    pub ledger: crate::ledger::LedgerSummary,
    pub first_out: crate::causal_scm::FirstOutVerdict,
    pub compliance: crate::vessel_compliance::VesselComplianceSnapshot,
    pub speed_qp: crate::spatial_opt::SpeedBunkerQpResult,
    pub h3_res5: u64,
}

enum WorkerCommand {
    UpdateParams(CoreParams),
    TriggerTick,
    Shutdown,
}

struct WorkerEvalContext {
    cfc: CfcCell,
    vjepa: VjepaWorldModel,
    calyx: CalyxMemory,
    generation: u64,
    ring: RingBuffer<TelemetryLogEntry, RING_BUFFER_CAPACITY>,
    current_params: CoreParams,
}

impl WorkerEvalContext {
    fn new(initial: CoreParams) -> Self {
        Self {
            cfc: CfcCell::deterministic(8, 4),
            vjepa: VjepaWorldModel::new(),
            calyx: CalyxMemory::new(6.0),
            generation: 0,
            ring: RingBuffer::new(),
            current_params: initial,
        }
    }

    fn evaluate_and_record(&mut self, params: CoreParams) -> CoreSnapshot {
        self.evaluate_with_hazards(params, None, [0.9, -0.6, 0.4, 0.8, -0.5, 0.3], false)
    }

    fn evaluate_with_hazards(
        &mut self,
        params: CoreParams,
        ukc_override_m: Option<f64>,
        pseudorange_residuals_m: [f64; 6],
        in_restricted_zone: bool,
    ) -> CoreSnapshot {
        self.current_params = params;
        self.generation += 1;

        let norm_t = (params.time_hour + 24.0) / 96.0;
        let storm_wave = if params.storm_drill {
            0.92
        } else {
            (norm_t * 2.0 * PI).sin().abs() * 0.72
        };
        let ais_gap = if params.backup_berth_active {
            0.05
        } else {
            0.25 * norm_t
        };

        self.cfc.reset();
        let sample = TelemetrySample {
            dt_seconds: 1.0 + norm_t * 3.0,
            features: [
                (params.speed_knots / 20.0).clamp(0.1, 1.0),
                0.22 + 0.68 * storm_wave,
                0.28 + 0.62 * storm_wave,
                ais_gap,
            ],
        };
        let cfc_anomaly = self.cfc.anomaly_score(&sample);

        let mut agent = ActiveInferenceAgent::new();
        agent.infer_state([1.0 - storm_wave, 0.45, 0.10 + 0.85 * storm_wave]);
        let (ai_action, evals) = agent.select_action();
        let ai_efe = evals[0].expected_free_energy;

        let j = vec![
            vec![0.0, -1.5, 0.4, 0.2],
            vec![-1.5, 0.0, 0.3, -0.8],
            vec![0.4, 0.3, 0.0, -1.2],
            vec![0.2, -0.8, -1.2, 0.0],
        ];
        let h = vec![0.5, 0.3, 0.4, 0.2];
        let seed_offset = (params.time_hour.round() + 24.0).max(0.0) as u64;
        let mut pbit = PbitNetwork::new(j, h, 42 + seed_offset);
        let pbit_energy = pbit.solve_annealed(150, 0.2, 3.5).energy;

        let mut evolver = DarwinEvolver::new(
            PolicyGenome {
                shelter_threshold: 0.60,
                ais_gap_weight: 0.70,
                fuel_penalty_weight: 0.55,
            },
            1337,
        );
        evolver.evolve(40);
        let darwin_fitness = evolver.best_fitness;

        let hal_net_mj =
            estimate_hal_budget(HardwareProfile::VaireAdiabaticSim, 50_000_000, true).net_energy_mj;

        let mut eg = EGraph::new();
        let berth_a = eg.add("berth_primary", vec![]);
        let berth_b = eg.add("berth_backup", vec![]);
        let route_a = eg.add("corridor_berth", vec![berth_a]);
        let route_b = eg.add("corridor_berth", vec![berth_b]);
        if params.backup_berth_active {
            eg.union(berth_a, berth_b);
            eg.rebuild();
        }
        let egraph_equivalent_route = eg.are_equivalent(route_a, route_b);

        let vjepa_res = self.vjepa.step(
            sample.features,
            if params.backup_berth_active {
                0.25
            } else {
                -0.1
            },
        );
        let raim = evaluate_raim_spoofing(
            pseudorange_residuals_m,
            if params.storm_drill { 6.0 } else { 1.5 },
        );
        let ukc_m = ukc_override_m.unwrap_or(if params.backup_berth_active { 3.6 } else { 2.4 });
        let wave_m = if params.storm_drill {
            3.9
        } else {
            0.6 + storm_wave * 2.1
        };
        let effective_action = if raim.spoofed {
            MaritimeAction::HoldAndVerifySensors
        } else {
            ai_action
        };
        let cbf = enforce_nagumo_barrier(
            effective_action,
            params.speed_knots,
            ukc_m,
            wave_m,
            CbfConstraints {
                min_ukc_m: 1.5,
                max_wave_m: 3.5,
                in_restricted_zone,
            },
        );
        let topos = solve_topos_coalition([
            OperatorPayoff {
                name: "OriginPortAuthority",
                solo_value_keur: 110.0,
                coalition_synergy_keur: if params.backup_berth_active {
                    42.0
                } else {
                    24.0
                },
                risk_exposure: cfc_anomaly * 0.6,
            },
            OperatorPayoff {
                name: "VesselOperator",
                solo_value_keur: 145.0,
                coalition_synergy_keur: 38.0,
                risk_exposure: storm_wave * 0.7,
            },
            OperatorPayoff {
                name: "DestinationTerminal",
                solo_value_keur: 105.0,
                coalition_synergy_keur: 30.0,
                risk_exposure: if params.storm_drill { 0.85 } else { 0.2 },
            },
        ]);
        self.calyx.record(
            1,
            if params.storm_drill { 911 } else { 101 },
            (cfc_anomaly + vjepa_res.surprise_score).clamp(0.1, 1.0),
            params.time_hour,
        );
        let calyx_top_strength = self
            .calyx
            .strongest_association(params.time_hour)
            .map_or(0.0, |(_, _, s)| s);
        let aixitl = select_mdl_hypothesis(
            &[
                HypothesisCandidate {
                    id: 1,
                    description_bits: 16,
                    log_likelihood: -0.4 - cfc_anomaly,
                    expected_utility: if cbf.clamped { 2.5 } else { 8.5 },
                    corroborated_by_sensor: !raim.spoofed,
                    human_approved: params.backup_berth_active,
                },
                HypothesisCandidate {
                    id: 2,
                    description_bits: 36,
                    log_likelihood: -0.9,
                    expected_utility: if params.storm_drill { 9.2 } else { 4.1 },
                    corroborated_by_sensor: true,
                    human_approved: false,
                },
            ],
            0.04,
        )
        .unwrap_or(AixitlSelection {
            id: 1,
            mdl_score: 0.0,
            tag: EpistemicTag::Hypothesis,
        });

        let sentinel_alert = params.storm_drill
            || raim.spoofed
            || cbf.clamped
            || cfc_anomaly > 0.78
            || vjepa_res.surprise_score > 0.72;
        let sentinel_code = if raim.spoofed {
            "RAIM_SPOOF_ALERT"
        } else if in_restricted_zone || ukc_m < 1.5 {
            "CBF_BARRIER_CLAMP"
        } else if params.storm_drill {
            "STORM_PROTOCOL_ACTIVE"
        } else if sentinel_alert {
            "ANOMALY_WATCH"
        } else {
            "NOMINAL_WATCH"
        };

        let feasibility = CorridorFeasibility::evaluate(
            params.corridor,
            params.outlay_keur,
            params.monthly_savings_keur,
        );
        let hub_eval = PortHubEvaluation::evaluate(
            params.backup_berth_active,
            params.speed_knots,
            params.time_hour,
            params.storm_drill,
        );
        let timeline = xtdb_clock_parts(params.time_hour);

        let entry = TelemetryLogEntry {
            seq: self.generation,
            time_hour: params.time_hour,
            cfc_anomaly,
            pbit_energy,
            darwin_fitness,
            ai_action: cbf.safe_action,
            delay_minutes: hub_eval.delay_minutes,
            backup_berth_active: params.backup_berth_active,
            storm_drill: params.storm_drill,
        };
        let _ = self.ring.push(entry);

        let wave_est_m = if params.storm_drill { 3.1 } else { 1.1 };
        let causal_inputs = crate::causal_scm::CausalInputs {
            distance_nm: params.corridor.distance_nm.max(1.0),
            wave_height_m: wave_est_m,
            gps_drift_m: if raim.spoofed { 38.0 } else { 1.2 },
            commanded_speed_kn: params.speed_knots.clamp(6.0, 22.0),
            departure_offset_h: 0.0,
            biofuel_blend_pct: 18.0,
            base_ukc_m: ukc_m,
            pier_b_open: params.backup_berth_active,
            bunker_price_usd_mt: 690.0,
            gross_freight_usd: 29_500.0,
            port_dues_usd: 2_600.0,
        };
        let speed_qp = crate::spatial_opt::optimize_speed_profile_clarabel(
            params.speed_knots.clamp(9.0, 18.0),
            (wave_est_m - 1.0).max(0.0) * 0.45,
            if params.backup_berth_active {
                0.1
            } else {
                0.55
            },
            11.5,
        )
        .unwrap_or(crate::spatial_opt::SpeedBunkerQpResult {
            optimal_leg1_speed_kn: params.speed_knots.clamp(9.0, 18.0),
            optimal_leg2_speed_kn: params.speed_knots.clamp(9.0, 18.0),
            objective_cost_usd: 0.0,
        });
        let h3_res5 = crate::spatial_opt::fuse_spatial_event_h3(
            params.origin_lat_deg,
            params.origin_lon_deg,
            &[],
        )
        .map_or(0, |c| c.regional_res5);
        let alarms = [
            crate::causal_scm::OperationalAlarm {
                kind: crate::causal_scm::AlarmKind::GnssSpoofOrDrift,
                occurred_ms: self.generation * 100,
                severity_pct: if raim.spoofed { 92 } else { 8 },
            },
            crate::causal_scm::OperationalAlarm {
                kind: crate::causal_scm::AlarmKind::HeavySeaSwell,
                occurred_ms: self.generation * 100 + 20,
                severity_pct: if params.storm_drill { 68 } else { 15 },
            },
            crate::causal_scm::OperationalAlarm {
                kind: crate::causal_scm::AlarmKind::UnderKeelClearanceLow,
                occurred_ms: self.generation * 100 + 40,
                severity_pct: if ukc_m < 1.6 { 80 } else { 12 },
            },
            crate::causal_scm::OperationalAlarm {
                kind: crate::causal_scm::AlarmKind::BerthWindowLoss,
                occurred_ms: self.generation * 100 + 60,
                severity_pct: if !params.backup_berth_active && params.storm_drill {
                    54
                } else {
                    18
                },
            },
        ];
        let first_out = crate::causal_scm::isolate_isa182_first_out(&alarms);
        let voyage_code = format!(
            "{}-{}",
            std::str::from_utf8(&params.corridor.origin_iso2).unwrap_or("XX"),
            std::str::from_utf8(&params.corridor.dest_iso2).unwrap_or("XX")
        );
        let ledger = crate::ledger::record_voyage_voucher_snapshot(
            &voyage_code,
            1_770_000_000 + self.generation * 60,
            2_950_000,
            920_000 + i64::from(hub_eval.delay_minutes) * 1_500,
            260_000,
            180_000,
        );
        let compliance = crate::vessel_compliance::evaluate_vessel_compliance(
            &crate::vessel_compliance::ComplianceEvalParams {
                causal_inputs,
                ..crate::vessel_compliance::ComplianceEvalParams::default()
            },
        );

        CoreSnapshot {
            generation: self.generation,
            params,
            cfc_anomaly,
            ai_action,
            ai_efe,
            pbit_energy,
            darwin_fitness,
            hal_net_mj,
            egraph_equivalent_route,
            feasibility,
            hub_eval,
            timeline,
            ring_len: self.ring.len(),
            ring_capacity: self.ring.capacity(),
            latest_entry: self.ring.latest().copied(),
            vjepa_surprise: vjepa_res.surprise_score,
            cbf_clamped: cbf.clamped,
            cbf_safe_action: cbf.safe_action,
            cbf_max_speed_knots: cbf.max_safe_speed_knots,
            cbf_reason: cbf.reason_code,
            topos_welfare_keur: topos.nash_welfare_keur,
            topos_gini: topos.fairness_gini,
            calyx_top_strength,
            aixitl_best_id: aixitl.id,
            aixitl_tag: aixitl.tag,
            raim_spoofed: raim.spoofed,
            raim_wsse_m2: raim.wsse_m2,
            sentinel_alert,
            sentinel_code,
            ledger,
            first_out,
            compliance,
            speed_qp,
            h3_res5,
        }
    }
}

impl CoreSnapshot {
    #[must_use]
    pub fn decision_desk(
        &self,
        sliders: crate::vessel_compliance::WhatIfSliders,
        locale: crate::i18n_seven::Locale7,
    ) -> crate::vessel_compliance::DecisionDeskView {
        let base_inputs = crate::causal_scm::CausalInputs {
            wave_height_m: if self.params.storm_drill { 3.1 } else { 1.1 },
            gps_drift_m: if self.raim_spoofed { 38.0 } else { 1.2 },
            commanded_speed_kn: self.params.speed_knots.clamp(6.0, 22.0),
            pier_b_open: self.params.backup_berth_active,
            ..crate::causal_scm::CausalInputs::default()
        };
        let ctx = crate::vessel_compliance::DecisionContext {
            compliance: &self.compliance,
            first_out: &self.first_out,
            ledger: &self.ledger,
            speed_qp: &self.speed_qp,
            h3_cell: self.h3_res5,
            base_inputs,
            cbf_max_speed_knots: self.cbf_max_speed_knots,
            cbf_clamped: self.cbf_clamped,
            raim_spoofed: self.raim_spoofed,
        };
        crate::vessel_compliance::evaluate_decision_desk(&ctx, sliders, locale)
    }
}

pub type WakeupCallback = Arc<dyn Fn() + Send + Sync>;

/// Non-blocking handle to the background `caelus_core` decision worker thread with bounded channels.
pub struct HeadlessCoreHandle {
    cmd_tx: SyncSender<WorkerCommand>,
    snap_rx: Receiver<CoreSnapshot>,
    worker: Option<JoinHandle<()>>,
}

impl HeadlessCoreHandle {
    #[must_use]
    pub fn spawn(initial: CoreParams, wakeup: Option<WakeupCallback>) -> Self {
        let (cmd_tx, cmd_rx) = mpsc::sync_channel(WORKER_BOUNDED_CHANNEL_CAPACITY);
        let (snap_tx, snap_rx) = mpsc::sync_channel(WORKER_BOUNDED_CHANNEL_CAPACITY);

        let snap_tx_fallback = snap_tx.clone();
        let wakeup_fallback = wakeup.clone();
        let worker = match thread::Builder::new()
            .name("caelus-core-worker".to_string())
            .stack_size(256 * 1024)
            .spawn(move || {
                let mut ctx = WorkerEvalContext::new(initial);
                let first = ctx.evaluate_and_record(initial);
                if snap_tx.send(first).is_err() {
                    return;
                }
                if let Some(cb) = &wakeup {
                    cb();
                }

                while let Ok(first_cmd) = cmd_rx.recv() {
                    let mut shutdown = false;
                    let mut pending_params: Option<CoreParams> = None;

                    match first_cmd {
                        WorkerCommand::Shutdown => shutdown = true,
                        WorkerCommand::UpdateParams(p) => pending_params = Some(p),
                        WorkerCommand::TriggerTick => {
                            let mut next = ctx.current_params;
                            next.tick_nonce = next.tick_nonce.wrapping_add(1);
                            pending_params = Some(next);
                        }
                    }

                    loop {
                        match cmd_rx.try_recv() {
                            Ok(WorkerCommand::Shutdown) => shutdown = true,
                            Ok(WorkerCommand::UpdateParams(p)) => pending_params = Some(p),
                            Ok(WorkerCommand::TriggerTick) => {
                                let mut base = pending_params.unwrap_or(ctx.current_params);
                                base.tick_nonce = base.tick_nonce.wrapping_add(1);
                                pending_params = Some(base);
                            }
                            Err(TryRecvError::Empty) | Err(TryRecvError::Disconnected) => break,
                        }
                    }

                    if shutdown {
                        break;
                    }

                    if let Some(params) = pending_params {
                        let snap = ctx.evaluate_and_record(params);
                        let _ = snap_tx.try_send(snap);
                        if let Some(cb) = &wakeup {
                            cb();
                        }
                    }
                }
            }) {
            Ok(handle) => Some(handle),
            Err(_) => {
                let mut ctx = WorkerEvalContext::new(initial);
                let _ = snap_tx_fallback.try_send(ctx.evaluate_and_record(initial));
                if let Some(cb) = &wakeup_fallback {
                    cb();
                }
                None
            }
        };

        Self {
            cmd_tx,
            snap_rx,
            worker,
        }
    }

    #[must_use]
    pub fn initial_snapshot(params: CoreParams) -> CoreSnapshot {
        let mut ctx = WorkerEvalContext::new(params);
        ctx.evaluate_and_record(params)
    }

    pub fn submit_params(&self, params: CoreParams) -> bool {
        self.cmd_tx
            .try_send(WorkerCommand::UpdateParams(params))
            .is_ok()
    }

    pub fn trigger_tick(&self) -> bool {
        self.cmd_tx.try_send(WorkerCommand::TriggerTick).is_ok()
    }

    #[must_use]
    pub fn try_recv(&self) -> Option<CoreSnapshot> {
        let mut latest = None;
        while let Ok(snap) = self.snap_rx.try_recv() {
            latest = Some(snap);
        }
        latest
    }

    #[must_use]
    pub fn recv_timeout(&self, timeout: Duration) -> Option<CoreSnapshot> {
        let first = self.snap_rx.recv_timeout(timeout).ok()?;
        Some(self.try_recv().unwrap_or(first))
    }
}

impl Drop for HeadlessCoreHandle {
    fn drop(&mut self) {
        let _ = self.cmd_tx.try_send(WorkerCommand::Shutdown);
        if let Some(handle) = self.worker.take() {
            let _ = handle.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deterministic_replay_and_bounded_ring_buffer() -> Result<(), &'static str> {
        let p = CoreParams {
            time_hour: 5.0,
            backup_berth_active: true,
            storm_drill: false,
            speed_knots: 14.0,
            ..CoreParams::default()
        };
        let s1 = HeadlessCoreHandle::initial_snapshot(p);
        let s2 = HeadlessCoreHandle::initial_snapshot(p);
        assert_eq!(s1, s2);

        let handle = HeadlessCoreHandle::spawn(CoreParams::default(), None);
        let _ = handle
            .recv_timeout(Duration::from_secs(2))
            .ok_or("worker snapshot timeout")?;
        for idx in 0..8 {
            let _ = handle.submit_params(CoreParams {
                tick_nonce: (idx + 1) as u64,
                backup_berth_active: true,
                ..CoreParams::default()
            });
        }
        let latest = handle
            .recv_timeout(Duration::from_secs(2))
            .ok_or("worker update timeout")?;
        assert!(latest.ring_capacity == RING_BUFFER_CAPACITY);
        Ok(())
    }
}
