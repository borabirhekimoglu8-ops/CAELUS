//! Kani Rust Model-Checking Harnesses & Bounded Arithmetic Safety (`03_VERIFICATION_AND_DST_SPEC.md` §2).
//!
//! Targets unsafe-free arithmetic and boundary invariants:
//! - `kani_verify_imo_check_digit`: Modulo-10 IMO validator never panics or overflows on any `u32`.
//! - `kani_verify_ukc_no_nan_inf`: UKC calculation rejects `NaN`, `Inf`, and negative depths cleanly.
//! - `kani_verify_ring_buffer_no_oob`: Telemetry ring buffer indices wrap safely without panic.

use crate::ring_buffer::RingBuffer;
use crate::units::validate_imo_number;

/// Computes effective Under Keel Clearance (`min_port_depth_m - draft_m - squat_m - wave_heave_m`),
/// returning `None` cleanly on any `NaN`, `Inf`, negative input, or non-positive port depth.
#[must_use]
pub fn compute_effective_ukc_m(
    min_port_depth_m: f64,
    vessel_draft_m: f64,
    squat_m: f64,
    wave_heave_m: f64,
) -> Option<f64> {
    if !min_port_depth_m.is_finite()
        || !vessel_draft_m.is_finite()
        || !squat_m.is_finite()
        || !wave_heave_m.is_finite()
    {
        return None;
    }
    if min_port_depth_m <= 0.0
        || vessel_draft_m < 0.0
        || squat_m < 0.0
        || wave_heave_m < 0.0
        || min_port_depth_m > 12_000.0
        || vessel_draft_m > 100.0
        || squat_m > 25.0
        || wave_heave_m > 50.0
    {
        return None;
    }
    let ukc = min_port_depth_m - vessel_draft_m - squat_m - wave_heave_m;
    if ukc.is_finite() {
        Some(ukc)
    } else {
        None
    }
}

/// Predicate verified both under `#[kani::proof]` symbolic execution and bounded exhaustive test harnesses.
#[must_use]
pub fn proof_predicate_imo_check_digit(imo: u32) -> bool {
    match validate_imo_number(imo) {
        Ok(valid) => (1_000_000..=9_999_999).contains(&valid) && valid == imo,
        Err(_) => true,
    }
}

/// Predicate verifying UKC rejects `NaN`, `Inf`, and negative inputs without panic.
#[must_use]
pub fn proof_predicate_ukc_no_nan_inf(depth: f64, draft: f64, squat: f64, heave: f64) -> bool {
    match compute_effective_ukc_m(depth, draft, squat, heave) {
        Some(ukc) => {
            ukc.is_finite()
                && depth.is_finite()
                && depth > 0.0
                && draft >= 0.0
                && squat >= 0.0
                && heave >= 0.0
        }
        None => true,
    }
}

/// Predicate verifying `RingBuffer<u64, 8>` never panics or goes out-of-bounds across arbitrary push/get sequences.
#[must_use]
pub fn proof_predicate_ring_buffer_no_oob(ops_count: u8, query_idx: usize) -> bool {
    let mut ring: RingBuffer<u64, 8> = RingBuffer::new();
    let bounded = ops_count % 24;
    for step in 0..bounded {
        let _ = ring.push(u64::from(step));
    }
    if ring.len() > 8 {
        return false;
    }
    match ring.get(query_idx) {
        Some(&val) => query_idx < ring.len() && val < 24,
        None => query_idx >= ring.len(),
    }
}

#[cfg(kani)]
mod kani_proofs {
    use super::*;

    #[kani::proof]
    fn kani_verify_imo_check_digit() {
        let imo: u32 = kani::any();
        assert!(proof_predicate_imo_check_digit(imo));
    }

    #[kani::proof]
    fn kani_verify_ukc_no_nan_inf() {
        let depth: f64 = kani::any();
        let draft: f64 = kani::any();
        let squat: f64 = kani::any();
        let heave: f64 = kani::any();
        assert!(proof_predicate_ukc_no_nan_inf(depth, draft, squat, heave));
    }

    #[kani::proof]
    #[kani::unwind(26)]
    fn kani_verify_ring_buffer_no_oob() {
        let ops_count: u8 = kani::any();
        let query_idx: usize = kani::any();
        assert!(proof_predicate_ring_buffer_no_oob(ops_count, query_idx));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn ukc_rejects_nan_inf_and_negative_depths_cleanly() {
        assert_eq!(compute_effective_ukc_m(f64::NAN, 5.0, 0.2, 0.1), None);
        assert_eq!(compute_effective_ukc_m(f64::INFINITY, 5.0, 0.2, 0.1), None);
        assert_eq!(
            compute_effective_ukc_m(f64::NEG_INFINITY, 5.0, 0.2, 0.1),
            None
        );
        assert_eq!(compute_effective_ukc_m(-4.0, 5.0, 0.2, 0.1), None);
        assert_eq!(compute_effective_ukc_m(10.0, -1.0, 0.2, 0.1), None);
        let ok = compute_effective_ukc_m(10.0, 6.0, 0.5, 0.3);
        assert!(ok.is_some_and(|v| (v - 3.2).abs() < 1e-9));
    }

    proptest! {
        #[test]
        fn prop_kani_predicates_hold_across_arbitrary_domains(
            imo in any::<u32>(),
            depth in prop::num::f64::ANY,
            draft in prop::num::f64::ANY,
            squat in prop::num::f64::ANY,
            heave in prop::num::f64::ANY,
            ops_count in any::<u8>(),
            query_idx in 0usize..32usize,
        ) {
            prop_assert!(proof_predicate_imo_check_digit(imo));
            prop_assert!(proof_predicate_ukc_no_nan_inf(depth, draft, squat, heave));
            prop_assert!(proof_predicate_ring_buffer_no_oob(ops_count, query_idx));
        }
    }
}
