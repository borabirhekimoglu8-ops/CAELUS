#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]
#![deny(dead_code, unused_imports)]

pub mod active_inference;
pub mod aixitl_prior;
pub mod calyx_trace;
pub mod causal_scm;
pub mod cbf_guard;
pub mod cfc;
pub mod commercial_intel;
pub mod darwin_policy;
pub mod diagnostics;
pub mod domain;
pub mod egraph;
pub mod fixed_point;
pub mod glb_usd_export;
pub mod hal_sim;
pub mod hydromech;
pub mod i18n_seven;
pub mod interner;
pub mod kani_harnesses;
pub mod lean4_bridge;
pub mod ledger;
pub mod maritime_regulations_2026;
pub mod maritime_security;
pub mod neuro_symbolic_gbnf;
pub mod normalization;
pub mod ontology;
pub mod passenger_hub_intermodal;
pub mod pbit_ising;
pub mod ring_buffer;
pub mod route_feasibility_math;
pub mod rule_catalog;
pub mod situation_engine;
pub mod spark_gate_bridge;
pub mod spatial_opt;
pub mod state_machine;
pub mod telemetry_parsers;
pub mod topos_game;
pub mod units;
pub mod vessel_compliance;
pub mod vessel_route_matcher;
pub mod vjepa_latent;
pub mod worker;
pub mod z3_formal;
pub mod z3_gate;
pub mod z3_maritime_gates;
#[cfg(feature = "real-z3")]
pub mod z3_real;
pub mod z3_route_feasibility;
