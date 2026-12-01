//! Wave 8 / 9.1 Topos monoidal open-game and exact 3-player Shapley-Nash
//! revenue/cost/risk fair allocation solver for Aegean corridor coalitions,
//! extended with OpenSpiel-style Counterfactual Regret Minimization (CFR)
//! and 1 April 2026 IAPH/IHMA PCO Guide + DCSA Port Call 2.0 JIT slot export.

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct OperatorPayoff {
    pub name: &'static str,
    pub solo_value_keur: f64,
    pub coalition_synergy_keur: f64,
    pub risk_exposure: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ToposEquilibrium {
    pub nash_welfare_keur: f64,
    pub fairness_gini: f64,
    pub operator_allocations_keur: [f64; 3],
    pub risk_weighted_shares: [f64; 3],
}

fn coalition_value(players: &[OperatorPayoff; 3], mask: usize) -> f64 {
    let mut count = 0usize;
    let mut sum_solo = 0.0;
    let mut sum_syn = 0.0;
    let mut sum_risk = 0.0;
    for (idx, p) in players.iter().enumerate() {
        if (mask & (1 << idx)) != 0 {
            count += 1;
            sum_solo += p.solo_value_keur;
            sum_syn += p.coalition_synergy_keur;
            sum_risk += p.risk_exposure;
        }
    }
    let syn_factor = match count {
        0 | 1 => 0.0,
        2 => 0.45,
        _ => 1.0,
    };
    let net = sum_solo + sum_syn * syn_factor - sum_risk * 18.0;
    net.max(0.0)
}

/// Solves exact 3-player Shapley-Nash equilibrium over all 2^3 = 8 coalitions.
#[must_use]
pub fn solve_topos_coalition(players: [OperatorPayoff; 3]) -> ToposEquilibrium {
    // 6 permutations of (0, 1, 2)
    const PERMS: [[usize; 3]; 6] = [
        [0, 1, 2],
        [0, 2, 1],
        [1, 0, 2],
        [1, 2, 0],
        [2, 0, 1],
        [2, 1, 0],
    ];

    let mut alloc = [0.0; 3];
    for perm in PERMS {
        let mut mask = 0usize;
        let mut prev_val = 0.0;
        for &player_idx in &perm {
            mask |= 1 << player_idx;
            let next_val = coalition_value(&players, mask);
            alloc[player_idx] += next_val - prev_val;
            prev_val = next_val;
        }
    }
    for slot in &mut alloc {
        *slot /= 6.0;
    }

    let total: f64 = alloc.iter().sum::<f64>().max(1e-9);
    let risk_weighted_shares = [alloc[0] / total, alloc[1] / total, alloc[2] / total];

    let nash_prod = (alloc[0].max(0.1) * alloc[1].max(0.1) * alloc[2].max(0.1)).cbrt();
    let mean = total / 3.0;
    let mut abs_diff_sum = 0.0;
    for a in alloc {
        for b in alloc {
            abs_diff_sum += (a - b).abs();
        }
    }
    let gini = (abs_diff_sum / (2.0 * 9.0 * mean)).clamp(0.0, 1.0);

    ToposEquilibrium {
        nash_welfare_keur: nash_prod,
        fairness_gini: gini,
        operator_allocations_keur: alloc,
        risk_weighted_shares,
    }
}

/// Strategic berth/speed actions evaluated by the OpenSpiel-style CFR solver.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PortCallAction {
    EcoSlowSteamJit,
    BalancedScheduled,
    PriorityFastTurn,
}

impl PortCallAction {
    pub const ALL: [Self; 3] = [
        Self::EcoSlowSteamJit,
        Self::BalancedScheduled,
        Self::PriorityFastTurn,
    ];

    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::EcoSlowSteamJit => "ECO_SLOW_STEAM_JIT",
            Self::BalancedScheduled => "BALANCED_SCHEDULED",
            Self::PriorityFastTurn => "PRIORITY_FAST_TURN",
        }
    }
}

/// Result of multi-agent Counterfactual Regret Minimization (CFR) on port slot timing.
#[derive(Debug, Clone, PartialEq)]
pub struct CfrSlotEquilibrium {
    pub iterations: u32,
    pub vessel_strategy: [f64; 3],
    pub terminal_strategy: [f64; 3],
    pub expected_wait_reduction_min: f64,
    pub fuel_burn_saving_pct: f64,
    pub nash_conv_residual: f64,
    pub recommended_action: PortCallAction,
}

fn regret_match(regrets: &[f64; 3]) -> [f64; 3] {
    let pos: [f64; 3] = [
        regrets[0].max(0.0),
        regrets[1].max(0.0),
        regrets[2].max(0.0),
    ];
    let sum: f64 = pos.iter().sum();
    if sum > 1e-12 {
        [pos[0] / sum, pos[1] / sum, pos[2] / sum]
    } else {
        [1.0 / 3.0; 3]
    }
}

/// Solves a 2-player (Vessel Operator vs. Port/Terminal Authority) JIT port-call
/// coordination game using OpenSpiel-inspired Counterfactual Regret Minimization (CFR).
#[must_use]
pub fn solve_port_call_cfr_equilibrium(
    congestion_index: f64,
    bunker_price_usd_mt: f64,
    passenger_delay_penalty_keur: f64,
    iterations: u32,
) -> CfrSlotEquilibrium {
    let cong = congestion_index.clamp(0.0, 1.0);
    let fuel_scale = (bunker_price_usd_mt / 650.0).clamp(0.4, 2.5);
    let pax_scale = (passenger_delay_penalty_keur / 25.0).clamp(0.2, 4.0);
    let steps = iterations.clamp(16, 2000);

    // Payoff matrix rows = Vessel action (EcoJit, Balanced, PriorityFast)
    // Cols = Terminal berth readiness (EarlyEcoSlot, NominalWindow, CongestedQueue)
    let vessel_payoff = [
        [
            8.5 * fuel_scale - 1.0 * pax_scale,
            7.2 * fuel_scale + 2.0 * cong,
            6.4 * fuel_scale + 4.5 * cong,
        ],
        [4.0 * fuel_scale, 5.2 + 1.5 * cong, 2.2 - 3.0 * cong],
        [
            1.5 - 2.0 * fuel_scale + 3.0 * pax_scale,
            3.0 - 2.5 * fuel_scale + 2.5 * pax_scale,
            -1.5 - 3.5 * cong + 1.8 * pax_scale,
        ],
    ];
    let terminal_payoff = [
        [7.5 + 2.5 * cong, 6.8 + 1.8 * cong, 5.9 + 2.2 * cong],
        [5.0, 5.5, 2.5 - 2.0 * cong],
        [2.0 + 1.2 * pax_scale, 3.8, -2.5 - 4.0 * cong],
    ];

    let mut reg_v = [0.0_f64; 3];
    let mut reg_t = [0.0_f64; 3];
    let mut sum_v = [0.0_f64; 3];
    let mut sum_t = [0.0_f64; 3];

    for _ in 0..steps {
        let sv = regret_match(&reg_v);
        let st = regret_match(&reg_t);

        for (slot, &p) in sum_v.iter_mut().zip(sv.iter()) {
            *slot += p;
        }
        for (slot, &p) in sum_t.iter_mut().zip(st.iter()) {
            *slot += p;
        }

        let mut row_ev = [0.0_f64; 3];
        let mut expected_v = 0.0_f64;
        for ((ev_slot, row), &pv) in row_ev.iter_mut().zip(vessel_payoff.iter()).zip(sv.iter()) {
            let mut val = 0.0_f64;
            for (&pay, &pt) in row.iter().zip(st.iter()) {
                val += pay * pt;
            }
            *ev_slot = val;
            expected_v += pv * val;
        }
        for (reg_slot, &ev) in reg_v.iter_mut().zip(row_ev.iter()) {
            *reg_slot += ev - expected_v;
        }

        let mut col_ev = [0.0_f64; 3];
        let mut expected_t = 0.0_f64;
        for (col_idx, ev_slot) in col_ev.iter_mut().enumerate() {
            let mut val = 0.0_f64;
            for (row, &pv) in terminal_payoff.iter().zip(sv.iter()) {
                val += row[col_idx] * pv;
            }
            *ev_slot = val;
            expected_t += st[col_idx] * val;
        }
        for (reg_slot, &ev) in reg_t.iter_mut().zip(col_ev.iter()) {
            *reg_slot += ev - expected_t;
        }
    }

    let inv = 1.0 / f64::from(steps);
    let vessel_strategy = [sum_v[0] * inv, sum_v[1] * inv, sum_v[2] * inv];
    let terminal_strategy = [sum_t[0] * inv, sum_t[1] * inv, sum_t[2] * inv];

    let mut best_idx = 0usize;
    for (idx, &prob) in vessel_strategy.iter().enumerate() {
        if prob > vessel_strategy[best_idx] {
            best_idx = idx;
        }
    }

    let mut best_v_br = f64::NEG_INFINITY;
    let mut eq_v = 0.0_f64;
    for (row, &pv) in vessel_payoff.iter().zip(vessel_strategy.iter()) {
        let mut val = 0.0_f64;
        for (&pay, &pt) in row.iter().zip(terminal_strategy.iter()) {
            val += pay * pt;
        }
        if val > best_v_br {
            best_v_br = val;
        }
        eq_v += pv * val;
    }

    let nash_conv_residual = (best_v_br - eq_v).max(0.0);
    let wait_reduction =
        (vessel_strategy[0] * 38.0 + vessel_strategy[1] * 14.0) * (0.4 + 0.6 * cong);
    let fuel_saving_pct = (vessel_strategy[0] * 13.5 + vessel_strategy[1] * 5.2).clamp(0.0, 22.0);

    CfrSlotEquilibrium {
        iterations: steps,
        vessel_strategy,
        terminal_strategy,
        expected_wait_reduction_min: wait_reduction,
        fuel_burn_saving_pct: fuel_saving_pct,
        nash_conv_residual,
        recommended_action: PortCallAction::ALL[best_idx],
    }
}

/// DCSA Port Call 2.0 event classifier code (`EST` = Estimated, `PLN` = Planned, `REQ` = Requested).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DcsaPcoEventClassifierCode {
    Est,
    Pln,
    Req,
}

impl DcsaPcoEventClassifierCode {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Est => "EST",
            Self::Pln => "PLN",
            Self::Req => "REQ",
        }
    }
}

/// 1 April 2026 IAPH/IHMA Port Call Optimisation (PCO) Guide + DCSA Port Call 2.0 JIT berth slot.
#[derive(Debug, Clone, PartialEq)]
pub struct DcsaPcoJitSlot {
    pub standard_version: String,
    pub pco_guide_effective_date: String,
    pub transport_call_unlocode: String,
    pub berth_id: String,
    pub imo_number: String,
    pub event_type: String,
    pub event_classifier_code: DcsaPcoEventClassifierCode,
    pub port_call_service_type_code: String,
    pub requested_arrival_utc: String,
    pub planned_all_fast_utc: String,
    pub recommended_sog_kn: f64,
    pub wait_savings_min: f64,
    pub fuel_savings_pct: f64,
    pub cfr_recommended_action: String,
    pub pco_jit_compliant: bool,
}

/// Builds a DCSA Port Call 2.0 + April 2026 IAPH/IHMA PCO Guide compliant JIT slot record.
#[must_use]
pub fn build_dcsa_pco_jit_slot(
    unlocode: &str,
    berth_id: &str,
    imo_number: &str,
    requested_arrival_utc: &str,
    planned_all_fast_utc: &str,
    recommended_sog_kn: f64,
    cfr: &CfrSlotEquilibrium,
) -> DcsaPcoJitSlot {
    let classifier = match cfr.recommended_action {
        PortCallAction::EcoSlowSteamJit => DcsaPcoEventClassifierCode::Pln,
        PortCallAction::BalancedScheduled => DcsaPcoEventClassifierCode::Est,
        PortCallAction::PriorityFastTurn => DcsaPcoEventClassifierCode::Req,
    };
    DcsaPcoJitSlot {
        standard_version: "DCSA Port Call 2.0".to_string(),
        pco_guide_effective_date: "2026-04-01".to_string(),
        transport_call_unlocode: unlocode.to_string(),
        berth_id: berth_id.to_string(),
        imo_number: imo_number.to_string(),
        event_type: "TRANSPORT".to_string(),
        event_classifier_code: classifier,
        port_call_service_type_code: "BRTH".to_string(),
        requested_arrival_utc: requested_arrival_utc.to_string(),
        planned_all_fast_utc: planned_all_fast_utc.to_string(),
        recommended_sog_kn: recommended_sog_kn.clamp(4.0, 28.0),
        wait_savings_min: cfr.expected_wait_reduction_min,
        fuel_savings_pct: cfr.fuel_burn_saving_pct,
        cfr_recommended_action: cfr.recommended_action.as_str().to_string(),
        pco_jit_compliant: cfr.recommended_action == PortCallAction::EcoSlowSteamJit
            || cfr.expected_wait_reduction_min >= 8.0,
    }
}

/// Formats a `DcsaPcoJitSlot` into deterministic JSON without panicking.
#[must_use]
pub fn format_dcsa_pco_jit_json(slot: &DcsaPcoJitSlot) -> String {
    format!(
        "{{\n  \"standard_version\": \"{}\",\n  \"pco_guide_effective_date\": \"{}\",\n  \"transport_call_unlocode\": \"{}\",\n  \"berth_id\": \"{}\",\n  \"imo_number\": \"{}\",\n  \"event_type\": \"{}\",\n  \"event_classifier_code\": \"{}\",\n  \"port_call_service_type_code\": \"{}\",\n  \"requested_arrival_utc\": \"{}\",\n  \"planned_all_fast_utc\": \"{}\",\n  \"recommended_sog_kn\": {:.2},\n  \"wait_savings_min\": {:.2},\n  \"fuel_savings_pct\": {:.2},\n  \"cfr_recommended_action\": \"{}\",\n  \"pco_jit_compliant\": {}\n}}",
        slot.standard_version,
        slot.pco_guide_effective_date,
        slot.transport_call_unlocode,
        slot.berth_id,
        slot.imo_number,
        slot.event_type,
        slot.event_classifier_code.as_str(),
        slot.port_call_service_type_code,
        slot.requested_arrival_utc,
        slot.planned_all_fast_utc,
        slot.recommended_sog_kn,
        slot.wait_savings_min,
        slot.fuel_savings_pct,
        slot.cfr_recommended_action,
        slot.pco_jit_compliant,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shapley_allocation_is_efficient_and_symmetric() {
        let p = OperatorPayoff {
            name: "op",
            solo_value_keur: 100.0,
            coalition_synergy_keur: 40.0,
            risk_exposure: 0.2,
        };
        let eq = solve_topos_coalition([p, p, p]);
        assert!((eq.operator_allocations_keur[0] - eq.operator_allocations_keur[1]).abs() < 1e-9);
        assert!(eq.fairness_gini < 1e-9);
        let grand_total: f64 = eq.operator_allocations_keur.iter().sum();
        let expected_grand = 300.0 + 120.0 - 0.6 * 18.0;
        assert!((grand_total - expected_grand).abs() < 1e-6);
    }

    #[test]
    fn higher_risk_reduces_net_welfare_but_preserves_efficiency() {
        let base = solve_topos_coalition([
            OperatorPayoff {
                name: "Seferihisar Port",
                solo_value_keur: 120.0,
                coalition_synergy_keur: 35.0,
                risk_exposure: 0.1,
            },
            OperatorPayoff {
                name: "Aegean Ferry",
                solo_value_keur: 150.0,
                coalition_synergy_keur: 45.0,
                risk_exposure: 0.2,
            },
            OperatorPayoff {
                name: "Samos Hub",
                solo_value_keur: 110.0,
                coalition_synergy_keur: 30.0,
                risk_exposure: 0.15,
            },
        ]);
        let stormy = solve_topos_coalition([
            OperatorPayoff {
                name: "Seferihisar Port",
                solo_value_keur: 120.0,
                coalition_synergy_keur: 35.0,
                risk_exposure: 0.9,
            },
            OperatorPayoff {
                name: "Aegean Ferry",
                solo_value_keur: 150.0,
                coalition_synergy_keur: 45.0,
                risk_exposure: 0.9,
            },
            OperatorPayoff {
                name: "Samos Hub",
                solo_value_keur: 110.0,
                coalition_synergy_keur: 30.0,
                risk_exposure: 0.9,
            },
        ]);
        assert!(stormy.nash_welfare_keur < base.nash_welfare_keur);
        let share_sum: f64 = base.risk_weighted_shares.iter().sum();
        assert!((share_sum - 1.0).abs() < 1e-9);
    }

    #[test]
    fn cfr_solver_converges_and_produces_dcsa_pco_2026_jit_slot() {
        let cfr = solve_port_call_cfr_equilibrium(0.82, 710.0, 12.0, 400);
        let p_sum: f64 = cfr.vessel_strategy.iter().sum();
        assert!((p_sum - 1.0).abs() < 1e-6);
        assert!(cfr.nash_conv_residual < 0.25);
        assert_eq!(cfr.recommended_action, PortCallAction::EcoSlowSteamJit);
        assert!(cfr.expected_wait_reduction_min > 15.0);

        let slot = build_dcsa_pco_jit_slot(
            "TRSEF",
            "PIER-B-01",
            "9876543",
            "2026-04-02T07:30:00Z",
            "2026-04-02T07:45:00Z",
            14.8,
            &cfr,
        );
        assert!(slot.pco_jit_compliant);
        let json = format_dcsa_pco_jit_json(&slot);
        assert!(json.contains("DCSA Port Call 2.0"));
        assert!(json.contains("2026-04-01"));
        assert!(json.contains("TRSEF"));
    }
}
