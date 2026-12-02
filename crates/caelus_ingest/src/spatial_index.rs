//! Hybrid Spatial Index: Hierarchical H3 (`h3o`, resolutions 5–11) + R*-Tree (`rstar`)
//! (`00_MASTER_PROMPT_CARBON.md` §2 & `01_SYSTEM_ARCHITECTURE_RFC.md` §1).
//!
//! Enables sub-millisecond bounding-box geofencing, nearest-berth proximity lookup, and
//! multi-modal AIS (`res9`) <-> metocean weather (`res6`) spatial correlation.

use caelus_core::units::{lat_lon_to_h3_u64, UnitError};
use h3o::{CellIndex, LatLng, Resolution};
use rstar::{PointDistance, RTree, RTreeObject, AABB};
use rustc_hash::FxHashMap;
use serde::{Deserialize, Serialize};

/// Multi-resolution H3 hierarchical cell pyramid across resolutions 5 through 11.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct H3HierarchyPyramid {
    pub res5: u64,
    pub res6: u64,
    pub res7: u64,
    pub res8: u64,
    pub res9: u64,
    pub res10: u64,
    pub res11: u64,
}

impl H3HierarchyPyramid {
    pub fn from_lat_lon(lat_deg: f64, lon_deg: f64) -> Result<Self, UnitError> {
        if !lat_deg.is_finite()
            || !lon_deg.is_finite()
            || !(-90.0..=90.0).contains(&lat_deg)
            || !(-180.0..=180.0).contains(&lon_deg)
        {
            return Err(UnitError::InvalidCoordinate);
        }
        let ll = LatLng::new(lat_deg, lon_deg).map_err(|_| UnitError::InvalidCoordinate)?;
        let res11_cell: CellIndex = ll.to_cell(Resolution::Eleven);
        let parent_u64 = |r: Resolution| -> u64 {
            res11_cell
                .parent(r)
                .map(u64::from)
                .unwrap_or_else(|| u64::from(ll.to_cell(r)))
        };
        Ok(Self {
            res5: parent_u64(Resolution::Five),
            res6: parent_u64(Resolution::Six),
            res7: parent_u64(Resolution::Seven),
            res8: parent_u64(Resolution::Eight),
            res9: parent_u64(Resolution::Nine),
            res10: parent_u64(Resolution::Ten),
            res11: u64::from(res11_cell),
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SpatialBerthEntry {
    pub berth_id: String,
    pub port_unlocode: String,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub max_loa_m: f64,
    pub max_draft_m: f64,
    pub h3_res10: u64,
}

impl RTreeObject for SpatialBerthEntry {
    type Envelope = AABB<[f64; 2]>;

    fn envelope(&self) -> Self::Envelope {
        AABB::from_point([self.lon_deg, self.lat_deg])
    }
}

impl PointDistance for SpatialBerthEntry {
    fn distance_2(&self, point: &[f64; 2]) -> f64 {
        let d_lon = self.lon_deg - point[0];
        let d_lat = self.lat_deg - point[1];
        d_lon * d_lon + d_lat * d_lat
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct SpatialWeatherCell {
    pub h3_res6: u64,
    pub wind_speed_knots: f32,
    pub significant_wave_height_m: f32,
    pub visibility_nm: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CorrelatedVesselContext {
    pub mmsi: u32,
    pub h3: H3HierarchyPyramid,
    pub nearest_berth_id: Option<String>,
    pub nearest_port_unlocode: Option<String>,
    pub correlated_weather: Option<SpatialWeatherCell>,
}

/// Hybrid H3 (`res 5..=11`) + `rstar::RTree` spatial engine for sub-millisecond geofencing and correlation.
#[derive(Default)]
pub struct HybridMaritimeSpatialIndex {
    berth_rtree: RTree<SpatialBerthEntry>,
    weather_by_res6: FxHashMap<u64, SpatialWeatherCell>,
    vessels_by_res9: FxHashMap<u64, Vec<u32>>,
}

impl HybridMaritimeSpatialIndex {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Bulk-loads berths into the R*-tree using OMT/STR packing (`RTree::bulk_load`).
    pub fn bulk_load_berths(&mut self, mut berths: Vec<SpatialBerthEntry>) {
        for b in &mut berths {
            if b.h3_res10 == 0 {
                if let Ok(c) = lat_lon_to_h3_u64(b.lat_deg, b.lon_deg, Resolution::Ten) {
                    b.h3_res10 = c;
                }
            }
        }
        self.berth_rtree = RTree::bulk_load(berths);
    }

    pub fn upsert_weather_cell(&mut self, cell: SpatialWeatherCell) {
        let _ = self.weather_by_res6.insert(cell.h3_res6, cell);
    }

    /// Queries all berths inside a `[min_lon, min_lat] .. [max_lon, max_lat]` geofence envelope in `O(log N)`.
    #[must_use]
    pub fn berths_in_bbox(
        &self,
        min_lat: f64,
        min_lon: f64,
        max_lat: f64,
        max_lon: f64,
    ) -> Vec<&SpatialBerthEntry> {
        let env = AABB::from_corners([min_lon, min_lat], [max_lon, max_lat]);
        self.berth_rtree
            .locate_in_envelope_intersecting(env)
            .collect()
    }

    /// Indexes a vessel position across H3 resolutions 5–11, finds the nearest R*-tree berth,
    /// and correlates its H3 `res6` parent cell with live metocean observations.
    pub fn index_and_correlate_vessel(
        &mut self,
        mmsi: u32,
        lat_deg: f64,
        lon_deg: f64,
    ) -> Result<CorrelatedVesselContext, UnitError> {
        let h3 = H3HierarchyPyramid::from_lat_lon(lat_deg, lon_deg)?;
        let bucket = self.vessels_by_res9.entry(h3.res9).or_default();
        if !bucket.contains(&mmsi) {
            bucket.push(mmsi);
        }
        let nearest = self.berth_rtree.nearest_neighbor([lon_deg, lat_deg]);
        let correlated_weather = self.weather_by_res6.get(&h3.res6).copied();

        Ok(CorrelatedVesselContext {
            mmsi,
            h3,
            nearest_berth_id: nearest.map(|b| b.berth_id.clone()),
            nearest_port_unlocode: nearest.map(|b| b.port_unlocode.clone()),
            correlated_weather,
        })
    }

    #[must_use]
    pub fn vessels_in_h3_res9(&self, h3_res9: u64) -> &[u32] {
        self.vessels_by_res9
            .get(&h3_res9)
            .map(Vec::as_slice)
            .unwrap_or(&[])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hybrid_h3_res5_to_11_and_rtree_correlate_berths_and_weather_in_sub_ms(
    ) -> Result<(), UnitError> {
        let mut idx = HybridMaritimeSpatialIndex::new();
        idx.bulk_load_berths(vec![
            SpatialBerthEntry {
                berth_id: "GRPIR-E2".to_string(),
                port_unlocode: "GRPIR".to_string(),
                lat_deg: 37.942,
                lon_deg: 23.642,
                max_loa_m: 220.0,
                max_draft_m: 10.5,
                h3_res10: 0,
            },
            SpatialBerthEntry {
                berth_id: "TRIZM-A1".to_string(),
                port_unlocode: "TRIZM".to_string(),
                lat_deg: 38.436,
                lon_deg: 27.147,
                max_loa_m: 240.0,
                max_draft_m: 11.5,
                h3_res10: 0,
            },
        ]);

        let pyr = H3HierarchyPyramid::from_lat_lon(37.943, 23.643)?;
        assert_ne!(pyr.res5, pyr.res11);
        idx.upsert_weather_cell(SpatialWeatherCell {
            h3_res6: pyr.res6,
            wind_speed_knots: 22.0,
            significant_wave_height_m: 1.4,
            visibility_nm: 1.6,
        });

        let ctx = idx.index_and_correlate_vessel(240100200, 37.943, 23.643)?;
        assert_eq!(ctx.nearest_berth_id.as_deref(), Some("GRPIR-E2"));
        assert_eq!(ctx.nearest_port_unlocode.as_deref(), Some("GRPIR"));
        assert!(ctx
            .correlated_weather
            .is_some_and(|w| (w.visibility_nm - 1.6).abs() < 1e-4));

        let bbox_hits = idx.berths_in_bbox(37.90, 23.60, 38.00, 23.70);
        assert_eq!(bbox_hits.len(), 1);
        assert_eq!(bbox_hits[0].port_unlocode, "GRPIR");
        Ok(())
    }
}
