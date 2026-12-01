//! ESA / ECMWF Destination Earth (`DestinE`) Weather-Induced Extremes Digital Twin
//! & AI Sea Ice concentration / thickness navigation feed.

use serde::{Deserialize, Serialize};

/// Weather-induced extremes alert emitted by ESA/ECMWF DestinE Extreme DT.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DestinEExtremeCell {
    pub valid_unix_s: u64,
    pub lead_hour: u16,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub wind_gust_ms: f64,
    pub wave_max_m: f64,
    pub extreme_index_0_1: f64,
}

/// High-resolution AI Sea Ice concentration (`0..1`) & thickness assessment (Polar / Black Sea winter).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DestinESeaIceCell {
    pub valid_unix_s: u64,
    pub lat_deg: f64,
    pub lon_deg: f64,
    /// Sea ice concentration fraction in `[0.0, 1.0]`.
    pub sic_fraction: f64,
    /// Ice thickness in meters.
    pub thickness_m: f64,
    pub drift_u_ms: f64,
    pub drift_v_ms: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum IceTransitClass {
    OpenWater,
    MarginalIceCaution,
    IceClassRequired,
    EscortOrDivertMandatory,
}

impl DestinESeaIceCell {
    /// Evaluates transit classification against Polar Code / Finnish-Swedish ice class thresholds.
    #[must_use]
    pub fn classify_transit(&self) -> IceTransitClass {
        if self.sic_fraction < 0.15 && self.thickness_m < 0.10 {
            IceTransitClass::OpenWater
        } else if self.sic_fraction < 0.45 && self.thickness_m < 0.35 {
            IceTransitClass::MarginalIceCaution
        } else if self.sic_fraction < 0.80 && self.thickness_m < 0.85 {
            IceTransitClass::IceClassRequired
        } else {
            IceTransitClass::EscortOrDivertMandatory
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DestinEBundledFeed {
    pub extremes: Vec<DestinEExtremeCell>,
    pub sea_ice: Vec<DestinESeaIceCell>,
}

/// Parses ESA/ECMWF DestinE extreme weather + AI Sea Ice JSON bundle.
pub fn parse_destine_bundle_json(raw: &str) -> Result<DestinEBundledFeed, String> {
    let mut bundle: DestinEBundledFeed =
        serde_json::from_str(raw).map_err(|e| format!("destine json parse: {e}"))?;
    for ice in &mut bundle.sea_ice {
        ice.sic_fraction = ice.sic_fraction.clamp(0.0, 1.0);
        ice.thickness_m = ice.thickness_m.max(0.0);
    }
    for ex in &mut bundle.extremes {
        ex.extreme_index_0_1 = ex.extreme_index_0_1.clamp(0.0, 1.0);
    }
    Ok(bundle)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn destine_extremes_and_sea_ice_classify_correctly() {
        let json = r#"{
            "extremes": [
                {"valid_unix_s": 1794700800, "lead_hour": 36, "lat_deg": 37.8, "lon_deg": 26.5, "wind_gust_ms": 29.5, "wave_max_m": 6.4, "extreme_index_0_1": 0.91}
            ],
            "sea_ice": [
                {"valid_unix_s": 1794700800, "lat_deg": 45.2, "lon_deg": 36.4, "sic_fraction": 0.30, "thickness_m": 0.22, "drift_u_ms": 0.12, "drift_v_ms": -0.08},
                {"valid_unix_s": 1794700800, "lat_deg": 74.0, "lon_deg": 19.5, "sic_fraction": 0.92, "thickness_m": 1.35, "drift_u_ms": 0.05, "drift_v_ms": 0.02}
            ]
        }"#;
        let feed = parse_destine_bundle_json(json).expect("destine parse");
        assert_eq!(feed.extremes.len(), 1);
        assert!(feed.extremes[0].extreme_index_0_1 > 0.85);
        assert_eq!(
            feed.sea_ice[0].classify_transit(),
            IceTransitClass::MarginalIceCaution
        );
        assert_eq!(
            feed.sea_ice[1].classify_transit(),
            IceTransitClass::EscortOrDivertMandatory
        );
    }
}
