//! Wave 7 Control Barrier Function (CBF-QP / Nagumo) deterministic safety barrier.
//! Validates or clamps autonomous maritime actions against keel clearance (UKC),
//! storm wave limits, and restricted navigational corridors.

use crate::active_inference::MaritimeAction;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CbfConstraints {
    pub min_ukc_m: f64,
    pub max_wave_m: f64,
    pub in_restricted_zone: bool,
}

impl Default for CbfConstraints {
    fn default() -> Self {
        Self {
            min_ukc_m: 1.5,
            max_wave_m: 3.5,
            in_restricted_zone: false,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CbfDecision {
    pub input_action: MaritimeAction,
    pub safe_action: MaritimeAction,
    pub clamped: bool,
    pub barrier_margin: f64,
    pub max_safe_speed_knots: f64,
    pub reason_code: &'static str,
}

/// Evaluates the Nagumo forward-invariance barrier `h(x) >= 0` and clamps unsafe commands.
#[must_use]
pub fn enforce_nagumo_barrier(
    action: MaritimeAction,
    requested_speed_knots: f64,
    ukc_m: f64,
    wave_height_m: f64,
    constraints: CbfConstraints,
) -> CbfDecision {
    let ukc_margin = ukc_m - constraints.min_ukc_m;
    let wave_margin = constraints.max_wave_m - wave_height_m;
    let mut barrier_margin = ukc_margin.min(wave_margin);
    if constraints.in_restricted_zone {
        barrier_margin = barrier_margin.min(-1.0);
    }

    if constraints.in_restricted_zone {
        return CbfDecision {
            input_action: action,
            safe_action: MaritimeAction::HoldAndVerifySensors,
            clamped: true,
            barrier_margin,
            max_safe_speed_knots: 0.0,
            reason_code: "RESTRICTED_ZONE_HOLD",
        };
    }

    if ukc_m < constraints.min_ukc_m {
        let clamped_action = if action == MaritimeAction::ProceedDirect {
            MaritimeAction::DivertToShelterPort
        } else {
            action
        };
        return CbfDecision {
            input_action: action,
            safe_action: clamped_action,
            clamped: true,
            barrier_margin,
            max_safe_speed_knots: requested_speed_knots.clamp(0.0, 6.0),
            reason_code: "UKC_BARRIER_CLAMP",
        };
    }

    if wave_height_m > constraints.max_wave_m {
        let clamped_action = if action == MaritimeAction::ProceedDirect {
            MaritimeAction::DivertToShelterPort
        } else {
            action
        };
        return CbfDecision {
            input_action: action,
            safe_action: clamped_action,
            clamped: true,
            barrier_margin,
            max_safe_speed_knots: requested_speed_knots.clamp(0.0, 8.5),
            reason_code: "STORM_BARRIER_CLAMP",
        };
    }

    let safe_speed = requested_speed_knots.clamp(0.0, 22.0);
    CbfDecision {
        input_action: action,
        safe_action: action,
        clamped: (safe_speed - requested_speed_knots).abs() > 1e-6,
        barrier_margin,
        max_safe_speed_knots: safe_speed,
        reason_code: "CBF_SAFE",
    }
}

/// Navigational prohibition / hazard polygon from `IHO S-124` (Digital NAVTEX/NAVDAT).
#[derive(Debug, Clone, PartialEq)]
pub struct S124RestrictedPolygon {
    pub warning_id: String,
    pub active: bool,
    pub prohibits_entry: bool,
    /// Ordered vertices `(lat_deg, lon_deg)`.
    pub vertices: Vec<(f64, f64)>,
}

/// Ray-casting point-in-polygon check against an `IHO S-124` polygon.
#[must_use]
pub fn point_in_s124_polygon(lat_deg: f64, lon_deg: f64, poly: &[(f64, f64)]) -> bool {
    if poly.len() < 3 {
        return false;
    }
    let mut inside = false;
    let mut j = poly.len() - 1;
    for (i, &(yi, xi)) in poly.iter().enumerate() {
        let (yj, xj) = poly[j];
        let crosses = (yi > lat_deg) != (yj > lat_deg);
        if crosses {
            let x_inter = (xj - xi) * (lat_deg - yi) / ((yj - yi) + 1e-12) + xi;
            if lon_deg < x_inter {
                inside = !inside;
            }
        }
        j = i;
    }
    inside
}

/// Evaluates `enforce_nagumo_barrier` while automatically setting `in_restricted_zone = true`
/// whenever the vessel falls inside any active `IHO S-124` prohibited polygon.
#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn enforce_nagumo_barrier_with_s124(
    action: MaritimeAction,
    requested_speed_knots: f64,
    ukc_m: f64,
    wave_height_m: f64,
    vessel_lat_deg: f64,
    vessel_lon_deg: f64,
    s124_warnings: &[S124RestrictedPolygon],
    mut constraints: CbfConstraints,
) -> CbfDecision {
    let s124_hit = s124_warnings.iter().any(|w| {
        w.active
            && w.prohibits_entry
            && point_in_s124_polygon(vessel_lat_deg, vessel_lon_deg, &w.vertices)
    });
    if s124_hit {
        constraints.in_restricted_zone = true;
    }
    enforce_nagumo_barrier(
        action,
        requested_speed_knots,
        ukc_m,
        wave_height_m,
        constraints,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nominal_conditions_pass_without_clamp() {
        let d = enforce_nagumo_barrier(
            MaritimeAction::ProceedDirect,
            13.0,
            3.2,
            1.4,
            CbfConstraints::default(),
        );
        assert!(!d.clamped);
        assert_eq!(d.safe_action, MaritimeAction::ProceedDirect);
        assert_eq!(d.reason_code, "CBF_SAFE");
        assert!(d.barrier_margin > 0.0);
    }

    #[test]
    fn ukc_violation_and_restricted_zone_clamp_action() {
        let ukc_bad = enforce_nagumo_barrier(
            MaritimeAction::ProceedDirect,
            16.0,
            0.9,
            1.2,
            CbfConstraints::default(),
        );
        assert!(ukc_bad.clamped);
        assert_eq!(ukc_bad.safe_action, MaritimeAction::DivertToShelterPort);
        assert!(ukc_bad.max_safe_speed_knots <= 6.0);
        assert_eq!(ukc_bad.reason_code, "UKC_BARRIER_CLAMP");

        let zone_bad = enforce_nagumo_barrier(
            MaritimeAction::ProceedDirect,
            12.0,
            4.0,
            1.0,
            CbfConstraints {
                in_restricted_zone: true,
                ..CbfConstraints::default()
            },
        );
        assert!(zone_bad.clamped);
        assert_eq!(zone_bad.safe_action, MaritimeAction::HoldAndVerifySensors);
        assert_eq!(zone_bad.max_safe_speed_knots, 0.0);
    }

    #[test]
    fn s124_prohibited_polygon_triggers_cbf_restricted_hold() {
        let s124 = vec![S124RestrictedPolygon {
            warning_id: "NAVTEX-AEGEAN-124-07".to_string(),
            active: true,
            prohibits_entry: true,
            vertices: vec![(37.8, 26.4), (37.8, 26.9), (38.2, 26.9), (38.2, 26.4)],
        }];
        let inside = enforce_nagumo_barrier_with_s124(
            MaritimeAction::ProceedDirect,
            14.0,
            5.0,
            1.1,
            38.0,
            26.6,
            &s124,
            CbfConstraints::default(),
        );
        assert!(inside.clamped);
        assert_eq!(inside.safe_action, MaritimeAction::HoldAndVerifySensors);
        assert_eq!(inside.reason_code, "RESTRICTED_ZONE_HOLD");

        let outside = enforce_nagumo_barrier_with_s124(
            MaritimeAction::ProceedDirect,
            14.0,
            5.0,
            1.1,
            37.2,
            26.6,
            &s124,
            CbfConstraints::default(),
        );
        assert!(!outside.clamped);
        assert_eq!(outside.safe_action, MaritimeAction::ProceedDirect);
    }
}
