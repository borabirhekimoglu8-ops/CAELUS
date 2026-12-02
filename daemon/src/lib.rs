#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]
#![deny(dead_code, unused_imports)]

//! `daemon/` — CAELUS OS CARBON Deterministic Local Service Core (`127.0.0.1:8787`).

pub mod coalesced_snapshot;
pub mod m38_contracts;
pub mod m45_voyages;
