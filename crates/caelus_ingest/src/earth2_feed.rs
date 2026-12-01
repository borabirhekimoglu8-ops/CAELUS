//! NVIDIA Earth-2 open weather outputs (`FourCastNet` global synoptic fields +
//! `CorrDiff` kilometer-scale generative coastal downscaling).

use crate::satweave_weathernext::{WeatherNext2CycloneCone, WeatherNext2TrackStep};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Earth2ModelFamily {
    FourCastNetV2,
    CorrDiffKilometerScale,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Earth2ForecastCell {
    pub model: Earth2ModelFamily,
    pub lead_hour: u16,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub u10_ms: f64,
    pub v10_ms: f64,
    pub wind_gust_ms: f64,
    pub mslp_hpa: f64,
    pub precip_mm_hr: f64,
    pub corrdiff_uncertainty_sigma: f64,
}

impl Earth2ForecastCell {
    #[must_use]
    pub fn wind_speed_knots(&self) -> f64 {
        (self.u10_ms.hypot(self.v10_ms)) * 1.943_844_49
    }

    #[must_use]
    pub fn gust_speed_knots(&self) -> f64 {
        self.wind_gust_ms.max(self.u10_ms.hypot(self.v10_ms)) * 1.943_844_49
    }
}

/// Parses open NVIDIA Earth-2 FourCastNet / CorrDiff gridded point JSON.
pub fn parse_earth2_forecast_json(raw: &str) -> Result<Vec<Earth2ForecastCell>, String> {
    if let Ok(cells) = serde_json::from_str::<Vec<Earth2ForecastCell>>(raw) {
        return Ok(cells);
    }
    #[derive(Deserialize)]
    struct Wrapper {
        cells: Vec<Earth2ForecastCell>,
    }
    serde_json::from_str::<Wrapper>(raw)
        .map(|w| w.cells)
        .map_err(|e| format!("earth2 json parse: {e}"))
}

/// Converts a sequence of Earth-2 downscaled cells (`T0 -> T+72h`) into a `world_4d` probability cone.
#[must_use]
pub fn earth2_cells_to_72h_cone(
    storm_id: &str,
    cells: &[Earth2ForecastCell],
) -> WeatherNext2CycloneCone {
    let mut sorted = cells.to_vec();
    sorted.sort_by_key(|c| c.lead_hour);

    let steps = sorted
        .into_iter()
        .filter(|c| c.lead_hour <= 72)
        .map(|c| {
            let gust_kn = c.gust_speed_knots();
            let base_r34 = (gust_kn * 0.95).clamp(12.0, 140.0);
            let spread = base_r34 * (1.0 + c.corrdiff_uncertainty_sigma.clamp(0.05, 1.8));
            let strike_prob = (gust_kn / 65.0).clamp(0.15, 0.98);
            WeatherNext2TrackStep {
                lead_hour: c.lead_hour,
                lat_deg: c.lat_deg,
                lon_deg: c.lon_deg,
                max_sustained_wind_kn: gust_kn,
                central_pressure_hpa: c.mslp_hpa,
                radius_34kt_nm: base_r34,
                spread_radius_nm: spread,
                strike_probability: strike_prob,
            }
        })
        .collect();

    WeatherNext2CycloneCone {
        storm_id: storm_id.to_string(),
        basin: "Global / Aegean Corridor".to_string(),
        model_name: "NVIDIA-Earth2-FourCastNet-CorrDiff".to_string(),
        issued_unix_s: 0,
        steps,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn earth2_fourcastnet_and_corrdiff_parse_and_build_cone() {
        let json = r#"[
            {"model":"FourCastNetV2","lead_hour":0,"lat_deg":37.6,"lon_deg":25.9,"u10_ms":8.0,"v10_ms":6.0,"wind_gust_ms":14.0,"mslp_hpa":1006.0,"precip_mm_hr":2.5,"corrdiff_uncertainty_sigma":0.2},
            {"model":"CorrDiffKilometerScale","lead_hour":48,"lat_deg":38.1,"lon_deg":26.8,"u10_ms":-15.0,"v10_ms":12.0,"wind_gust_ms":25.0,"mslp_hpa":991.0,"precip_mm_hr":18.4,"corrdiff_uncertainty_sigma":0.45}
        ]"#;
        let cells = parse_earth2_forecast_json(json).expect("parse earth2");
        assert_eq!(cells.len(), 2);
        let cone = earth2_cells_to_72h_cone("AEGEAN-CORRDIFF-01", &cells);
        assert_eq!(cone.steps.len(), 2);
        assert!(cone.steps[1].max_sustained_wind_kn > 45.0);
        assert!(cone.steps[1].spread_radius_nm > cone.steps[1].radius_34kt_nm);
    }
}
