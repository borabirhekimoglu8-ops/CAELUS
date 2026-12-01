use caelus_core::causal_scm::{
    counterfactual, evaluate_observational, isolate_isa182_first_out, AlarmKind, CausalInputs,
    CausalIntervention, CausalNode, OperationalAlarm,
};
use caelus_core::i18n_seven::Locale7;
use caelus_core::ledger::record_voyage_voucher_snapshot;
use caelus_core::spatial_opt::{
    allocate_fuel_blend_lp, fuse_spatial_event_h3, optimize_speed_profile_clarabel,
    solve_aegean_feeder_vrp,
};
use caelus_core::vessel_compliance::{
    evaluate_decision_desk, evaluate_vessel_compliance, ComplianceEvalParams, DecisionContext,
    WhatIfSliders,
};
use criterion::{criterion_group, criterion_main, Criterion};
use std::hint::black_box;

fn bench_wave1_engines(c: &mut Criterion) {
    c.bench_function("ledger_blake3_voucher", |b| {
        b.iter(|| {
            record_voyage_voucher_snapshot(
                black_box("AEGEAN-01"),
                black_box(1_770_000_000),
                black_box(2_950_000),
                black_box(920_000),
                black_box(260_000),
                black_box(180_000),
            )
        });
    });

    let inputs = CausalInputs::default();
    let iv = [CausalIntervention {
        node: CausalNode::CommandedSpeedKn,
        value: 12.2,
    }];
    c.bench_function("causal_scm_counterfactual", |b| {
        b.iter(|| counterfactual(black_box(&inputs), black_box(1.4), black_box(&iv)));
    });

    let alarms = [
        OperationalAlarm {
            kind: AlarmKind::BerthWindowLoss,
            occurred_ms: 90,
            severity_pct: 60,
        },
        OperationalAlarm {
            kind: AlarmKind::HeavySeaSwell,
            occurred_ms: 100,
            severity_pct: 72,
        },
    ];
    c.bench_function("isa182_first_out_isolation", |b| {
        b.iter(|| isolate_isa182_first_out(black_box(&alarms)));
    });

    let events = [(38.4192, 27.1287), (37.9420, 23.6465)];
    c.bench_function("h3o_spatial_fusion", |b| {
        b.iter(|| fuse_spatial_event_h3(black_box(38.42), black_box(27.13), black_box(&events)));
    });

    c.bench_function("clarabel_speed_bunker_qp", |b| {
        b.iter(|| {
            optimize_speed_profile_clarabel(
                black_box(13.2),
                black_box(0.6),
                black_box(0.9),
                black_box(12.0),
            )
        });
    });

    c.bench_function("good_lp_microlp_biofuel", |b| {
        b.iter(|| {
            allocate_fuel_blend_lp(
                black_box(42.0),
                black_box(660.0),
                black_box(1180.0),
                black_box(86.0),
            )
        });
    });

    let dist = [
        0.0, 45.0, 92.0, 120.0, 145.0, 45.0, 0.0, 58.0, 88.0, 118.0, 92.0, 58.0, 0.0, 40.0, 72.0,
        120.0, 88.0, 40.0, 0.0, 48.0, 145.0, 118.0, 72.0, 48.0, 0.0,
    ];
    c.bench_function("vrp_core_aegean_feeder", |b| {
        b.iter(|| solve_aegean_feeder_vrp(black_box(&dist)));
    });

    let comp_params = ComplianceEvalParams::default();
    let comp = evaluate_vessel_compliance(&comp_params);
    let first_out = isolate_isa182_first_out(&alarms);
    let ledger =
        record_voyage_voucher_snapshot("AEGEAN-01", 1770000000, 2950000, 920000, 260000, 180000);
    let speed_qp = match optimize_speed_profile_clarabel(13.2, 0.6, 0.9, 12.0) {
        Ok(res) => res,
        Err(_) => return,
    };
    let obs = evaluate_observational(&inputs);
    let ctx = DecisionContext {
        compliance: &comp,
        first_out: &first_out,
        ledger: &ledger,
        speed_qp: &speed_qp,
        h3_cell: 0x851e341bfffffff,
        base_inputs: inputs,
        cbf_max_speed_knots: 14.5,
        cbf_clamped: false,
        raim_spoofed: false,
    };
    c.bench_function("decision_desk_evaluation", |b| {
        b.iter(|| {
            black_box(obs.voyage_tce_usd_per_day);
            evaluate_decision_desk(
                black_box(&ctx),
                black_box(WhatIfSliders::default()),
                Locale7::Tr,
            )
        });
    });
}

criterion_group!(benches, bench_wave1_engines);
criterion_main!(benches);
