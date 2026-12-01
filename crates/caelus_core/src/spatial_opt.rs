//! Pure-Rust Spatial Fusion & Mathematical Optimization Engines:
//! 1. `h3o` — `O(1)` discrete hexagonal spatial cell fusion & k-ring proximity checks
//! 2. `clarabel` — Interior-point convex QP speed/bunker optimizer
//! 3. `good_lp` (`microlp` pure-Rust backend) — Berth slot & biofuel blend LP allocator
//! 4. `vrp-core` — Multi-port feeder sequence optimizer across Aegean/Med hubs
//!
//! Strictly synchronous (`#![forbid(unsafe_code)]`, zero `.unwrap()` / `.expect()` / `panic!()`).

use clarabel::algebra::CscMatrix;
use clarabel::solver::{DefaultSettings, DefaultSolver, IPSolver, NonnegativeConeT};
use good_lp::{constraint, microlp, variable, variables, Solution, SolverModel};
use h3o::{CellIndex, LatLng, Resolution};
use std::collections::HashMap;
use std::sync::Arc;
use vrp_core::prelude::{
    CapacityFeatureBuilder, Demand, GenericError, GoalContextBuilder, MinimizeUnassignedBuilder,
    ProblemBuilder, SimpleTransportCost, SingleBuilder, SingleDimLoad, Solver,
    TransportFeatureBuilder, VehicleBuilder, VehicleDetailBuilder, VrpConfigBuilder,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct H3FusionCell {
    pub regional_res5: u64,
    pub coastal_res7: u64,
    pub neighbor_count: usize,
    pub overlapping_events: usize,
}

/// Converts `(lat_deg, lon_deg)` to H3 Res-5 & Res-7 indices in `O(1)` and counts overlapping
/// events inside the immediate `k = 1` hex neighborhood.
#[must_use]
pub fn fuse_spatial_event_h3(
    lat_deg: f64,
    lon_deg: f64,
    existing_events: &[(f64, f64)],
) -> Option<H3FusionCell> {
    let ll = LatLng::new(lat_deg, lon_deg).ok()?;
    let res5 = ll.to_cell(Resolution::Five);
    let res7 = ll.to_cell(Resolution::Seven);

    let mut counts: HashMap<CellIndex, usize> = HashMap::with_capacity(existing_events.len());
    for &(elat, elon) in existing_events {
        if let Ok(ell) = LatLng::new(elat, elon) {
            let cell = ell.to_cell(Resolution::Five);
            *counts.entry(cell).or_insert(0) += 1;
        }
    }

    let disk: Vec<CellIndex> = res5.grid_disk_safe(1).collect();
    let overlapping_events: usize = disk
        .iter()
        .map(|cell| counts.get(cell).copied().unwrap_or(0))
        .sum();

    Some(H3FusionCell {
        regional_res5: u64::from(res5),
        coastal_res7: u64::from(res7),
        neighbor_count: disk.len(),
        overlapping_events,
    })
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SpeedBunkerQpResult {
    pub optimal_leg1_speed_kn: f64,
    pub optimal_leg2_speed_kn: f64,
    pub objective_cost_usd: f64,
}

/// Solves a 2-leg convex quadratic program via `clarabel` minimizing bunker burn + schedule
/// deviation over speed adjustments `(v1, v2)` bounded to `[9.0, 18.0]` kn with mean speed >= `min_avg_kn`.
pub fn optimize_speed_profile_clarabel(
    target_speed_kn: f64,
    wave_penalty_leg1: f64,
    wave_penalty_leg2: f64,
    min_avg_kn: f64,
) -> Result<SpeedBunkerQpResult, &'static str> {
    // Objective: min 0.5 * x^T P x + q^T x
    // P = diag(2*(1 + wave_penalty_leg1), 2*(1 + wave_penalty_leg2))
    let w1 = 2.0 * (1.0 + wave_penalty_leg1.clamp(0.0, 4.0));
    let w2 = 2.0 * (1.0 + wave_penalty_leg2.clamp(0.0, 4.0));
    let t = target_speed_kn.clamp(9.0, 18.0);
    let p_mat = CscMatrix::from(&[[w1, 0.0], [0.0, w2]]);
    let q_vec = vec![-w1 * t, -w2 * t];

    // Constraints A x + s = b, s >= 0:
    //  1)  v1 <= 18.0   ->   1*v1 + 0*v2 + s0 = 18.0
    //  2)  v2 <= 18.0   ->   0*v1 + 1*v2 + s1 = 18.0
    //  3) -v1 <= -9.0   ->  -1*v1 + 0*v2 + s2 = -9.0
    //  4) -v2 <= -9.0   ->   0*v1 - 1*v2 + s3 = -9.0
    //  5) -v1 - v2 <= -2 * min_avg -> mean speed constraint
    let avg_floor = min_avg_kn.clamp(9.0, 17.5);
    let a_mat = CscMatrix::from(&[
        [1.0, 0.0],
        [0.0, 1.0],
        [-1.0, 0.0],
        [0.0, -1.0],
        [-1.0, -1.0],
    ]);
    let b_vec = vec![18.0, 18.0, -9.0, -9.0, -2.0 * avg_floor];
    let cones = [NonnegativeConeT(5)];
    let settings = DefaultSettings {
        verbose: false,
        ..DefaultSettings::default()
    };

    let mut solver = DefaultSolver::new(&p_mat, &q_vec, &a_mat, &b_vec, &cones, settings)
        .map_err(|_| "clarabel matrix init failed")?;
    solver.solve();
    if solver.solution.x.len() < 2 {
        return Err("clarabel produced incomplete primal vector");
    }
    Ok(SpeedBunkerQpResult {
        optimal_leg1_speed_kn: solver.solution.x[0].clamp(9.0, 18.0),
        optimal_leg2_speed_kn: solver.solution.x[1].clamp(9.0, 18.0),
        objective_cost_usd: solver.solution.obj_val,
    })
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FuelBlendLpPlan {
    pub mgo_mt: f64,
    pub bio_hvo_mt: f64,
    pub total_cost_eur: f64,
    pub weighted_wtw_gco2_mj: f64,
}

/// Solves a pure-Rust linear program via `good_lp` (`microlp`) choosing mineral MGO vs bio-HVO
/// fuel tonnage to meet required voyage energy while respecting FuelEU `WtW` GHG cap (`89.34 g/MJ`).
pub fn allocate_fuel_blend_lp(
    total_fuel_mt: f64,
    mgo_price_eur: f64,
    bio_price_eur: f64,
    max_wtw_cap_g_mj: f64,
) -> Result<FuelBlendLpPlan, &'static str> {
    let req_mt = total_fuel_mt.clamp(1.0, 10_000.0);
    let mgo_wtw = 91.74;
    let bio_wtw = 24.0;
    let cap = max_wtw_cap_g_mj.clamp(bio_wtw + 1.0, mgo_wtw);

    let mut vars = variables!();
    let mgo = vars.add(variable().min(0.0).max(req_mt));
    let bio = vars.add(variable().min(0.0).max(req_mt));

    let sol = vars
        .minimise(mgo * mgo_price_eur.max(100.0) + bio * bio_price_eur.max(100.0))
        .using(microlp)
        .with(constraint!(mgo + bio == req_mt))
        .with(constraint!(
            (mgo_wtw - cap) * mgo + (bio_wtw - cap) * bio <= 0.0
        ))
        .solve()
        .map_err(|_| "microlp fuel blend infeasible")?;

    let mgo_val = sol.value(mgo).max(0.0);
    let bio_val = sol.value(bio).max(0.0);
    let weighted = (mgo_val * mgo_wtw + bio_val * bio_wtw) / (mgo_val + bio_val).max(1e-6);
    let cost = mgo_val * mgo_price_eur.max(100.0) + bio_val * bio_price_eur.max(100.0);

    Ok(FuelBlendLpPlan {
        mgo_mt: mgo_val,
        bio_hvo_mt: bio_val,
        total_cost_eur: cost,
        weighted_wtw_gco2_mj: weighted,
    })
}

#[derive(Debug, Clone, PartialEq)]
pub struct FeederTourSolution {
    pub routes_count: usize,
    pub total_cost: f64,
    pub stop_indices: Vec<Vec<usize>>,
}

/// Sequences an Aegean multi-island feeder loop (Depot `0`, calls `1..=4`) using `vrp-core`.
pub fn solve_aegean_feeder_vrp(
    distance_matrix_5x5: &[f64; 25],
) -> Result<FeederTourSolution, String> {
    let data = distance_matrix_5x5.to_vec();
    let transport = Arc::new(
        SimpleTransportCost::new(data.clone(), data).map_err(|e: GenericError| e.to_string())?,
    );

    let minimize_unassigned = MinimizeUnassignedBuilder::new("min-unassigned")
        .build()
        .map_err(|e| e.to_string())?;
    let capacity_feature = CapacityFeatureBuilder::<SingleDimLoad>::new("capacity")
        .build()
        .map_err(|e| e.to_string())?;
    let transport_feature = TransportFeatureBuilder::new("min-distance")
        .set_transport_cost(transport.clone())
        .set_time_constrained(false)
        .build_minimize_distance()
        .map_err(|e| e.to_string())?;

    let goal = GoalContextBuilder::with_features(&[
        minimize_unassigned,
        transport_feature,
        capacity_feature,
    ])
    .map_err(|e| e.to_string())?
    .build()
    .map_err(|e| e.to_string())?;

    let mut jobs = Vec::with_capacity(4);
    for idx in 1..=4usize {
        let job = SingleBuilder::default()
            .id(&format!("port_{idx}"))
            .demand(Demand::delivery(1))
            .location(idx)
            .map_err(|e| e.to_string())?
            .build_as_job()
            .map_err(|e| e.to_string())?;
        jobs.push(job);
    }

    let detail = VehicleDetailBuilder::default()
        .set_start_location(0)
        .set_end_location(0)
        .build()
        .map_err(|e| e.to_string())?;
    let vehicle = VehicleBuilder::default()
        .id("feeder_ropax_1")
        .add_detail(detail)
        .capacity(SingleDimLoad::new(4))
        .build()
        .map_err(|e| e.to_string())?;

    let problem = Arc::new(
        ProblemBuilder::default()
            .add_jobs(jobs.into_iter())
            .add_vehicles([vehicle].into_iter())
            .with_goal(goal)
            .with_transport_cost(transport)
            .build()
            .map_err(|e| e.to_string())?,
    );

    let config = VrpConfigBuilder::new(problem.clone())
        .prebuild()
        .map_err(|e| e.to_string())?
        .with_max_time(Some(1))
        .with_max_generations(Some(8))
        .build()
        .map_err(|e| e.to_string())?;

    let solution = Solver::new(problem, config)
        .solve()
        .map_err(|e| e.to_string())?;

    let stop_indices: Vec<Vec<usize>> = solution
        .get_locations()
        .map(Iterator::collect::<Vec<usize>>)
        .collect();

    Ok(FeederTourSolution {
        routes_count: solution.routes.len(),
        total_cost: solution.cost,
        stop_indices,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn h3_spatial_fusion_matches_aegean_neighbors_in_o1() -> Result<(), &'static str> {
        let fused = fuse_spatial_event_h3(
            38.196,
            26.836,
            &[(38.18, 26.82), (37.754, 26.978), (51.92, 4.48)],
        )
        .ok_or("valid H3 coordinate")?;
        assert!(fused.regional_res5 != 0);
        assert!(fused.coastal_res7 != 0);
        assert_eq!(fused.neighbor_count, 7);
        assert!(fused.overlapping_events >= 1);
        Ok(())
    }

    #[test]
    fn clarabel_qp_and_good_lp_solve_cleanly_in_pure_rust() -> Result<(), &'static str> {
        let qp = optimize_speed_profile_clarabel(13.5, 1.2, 0.1, 14.5)?;
        assert!(qp.optimal_leg1_speed_kn >= 9.0 && qp.optimal_leg1_speed_kn <= 18.0);
        assert!(qp.optimal_leg2_speed_kn > qp.optimal_leg1_speed_kn);

        let lp = allocate_fuel_blend_lp(100.0, 680.0, 1_190.0, 89.34)?;
        assert!((lp.mgo_mt + lp.bio_hvo_mt - 100.0).abs() < 1e-4);
        assert!(lp.weighted_wtw_gco2_mj <= 89.34 + 1e-4);
        assert!(lp.bio_hvo_mt > 0.0);
        Ok(())
    }

    #[test]
    fn vrp_core_sequences_aegean_feeder_ports() -> Result<(), String> {
        #[rustfmt::skip]
        let matrix: [f64; 25] = [
            0.0, 27.0, 38.0, 44.0, 62.0,
            27.0, 0.0, 18.0, 31.0, 52.0,
            38.0, 18.0, 0.0, 24.0, 41.0,
            44.0, 31.0, 24.0, 0.0, 35.0,
            62.0, 52.0, 41.0, 35.0, 0.0,
        ];
        let sol = solve_aegean_feeder_vrp(&matrix)?;
        assert_eq!(sol.routes_count, 1);
        assert!(sol.total_cost > 50.0);
        assert!(!sol.stop_indices.is_empty());
        Ok(())
    }
}
