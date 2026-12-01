//! Static base-layer Earth globe, solar terminator, coastlines & corridor arcs
//! cached in `base_pixmap` (`DirtyRect` skips full re-render on overlay-only ticks).

use super::{
    draw_caelus_emblem, fill_circle, stroke_polyline, BaseGlobeKey, CaelusApp, AEGEAN_PORTS,
    COASTLINE_POLYLINES,
};
use crate::theme::{Palette, Pos2f, ThemeMode};
use caelus_core::domain::{great_circle_arc, XtdbClockParts};
use tiny_skia::PixmapMut;

impl CaelusApp {
    pub(super) fn build_base_globe_key(
        &self,
        w: u32,
        h: u32,
        worksheet_open: bool,
        timeline: &XtdbClockParts,
    ) -> BaseGlobeKey {
        let solar_slot = (timeline.utc_hour as u32) * 4 + (timeline.utc_minute as u32) / 15;
        BaseGlobeKey {
            width: w,
            height: h,
            yaw_milli: (self.yaw_deg * 1000.0).round() as i64,
            pitch_milli: (self.pitch_deg * 1000.0).round() as i64,
            zoom_milli: (self.zoom * 1000.0).round() as i64,
            theme: self.theme,
            worksheet_open,
            route_start_idx: self.route_start_idx,
            route_end_idx: self.route_end_idx,
            solar_slot,
        }
    }

    pub(super) fn render_base_globe(
        &self,
        pm: &mut PixmapMut<'_>,
        w: u32,
        h: u32,
        timeline: &XtdbClockParts,
    ) {
        let pal = self.theme.palette();
        pm.fill(pal.canvas_bg.to_skia());

        let cam = self.camera_4d();
        let vp = self.globe_rect;

        // 3D perspective limb horizon loop projected directly through Camera4D (Mat4::perspective_rh_gl * look_at_rh)
        let mut horizon_pts = Vec::with_capacity(73);
        let lat0 = self.pitch_deg.to_radians();
        let lon0 = self.yaw_deg.to_radians();
        let angular_radius = (1.0_f64 / f64::from(cam.distance.max(1.0055)))
            .acos()
            .min(1.48);
        for k in 0..=72 {
            let az = (k as f64 / 72.0) * std::f64::consts::TAU;
            let lat_r = (lat0.sin() * angular_radius.cos()
                + lat0.cos() * angular_radius.sin() * az.cos())
            .clamp(-1.0, 1.0)
            .asin();
            let lon_r = lon0
                + (az.sin() * angular_radius.sin() * lat0.cos())
                    .atan2(angular_radius.cos() - lat0.sin() * lat_r.sin());
            if let Some(p) = self.project_3d(lat_r.to_degrees(), lon_r.to_degrees(), 0.0) {
                horizon_pts.push(p);
            }
        }
        if horizon_pts.len() >= 2 {
            stroke_polyline(pm, &horizon_pts, 1.8, pal.brass_accent.with_alpha(135));
        }

        // Day/Night astronomical solar terminator shading via 3D perspective projection
        draw_solar_terminator(self, pm, vp, timeline, &pal);

        // Graticules (30 deg global + 10 deg regional when zoomed in)
        let step = if self.zoom >= 1.8 { 10 } else { 30 };
        for lat_step in (-60..=60).step_by(step) {
            let mut seg = Vec::with_capacity(92);
            for lon_step in (-180..=180).step_by(4) {
                if let Some(p) = self.project_3d(lat_step as f64, lon_step as f64, 0.0) {
                    seg.push(p);
                } else if seg.len() >= 2 {
                    stroke_polyline(pm, &seg, 0.8, pal.globe_grid);
                    seg.clear();
                } else {
                    seg.clear();
                }
            }
            if seg.len() >= 2 {
                stroke_polyline(pm, &seg, 0.8, pal.globe_grid);
            }
        }
        for lon_step in (-180..180).step_by(step) {
            let mut seg = Vec::with_capacity(48);
            for lat_step in (-84..=84).step_by(4) {
                if let Some(p) = self.project_3d(lat_step as f64, lon_step as f64, 0.0) {
                    seg.push(p);
                } else if seg.len() >= 2 {
                    stroke_polyline(pm, &seg, 0.8, pal.globe_grid);
                    seg.clear();
                } else {
                    seg.clear();
                }
            }
            if seg.len() >= 2 {
                stroke_polyline(pm, &seg, 0.8, pal.globe_grid);
            }
        }

        // Offline Aegean & Mediterranean cartographic coastlines via 3D perspective
        for poly in COASTLINE_POLYLINES {
            let mut seg = Vec::with_capacity(poly.len());
            for &(lat, lon) in *poly {
                if let Some(p) = self.project_3d(lat, lon, 0.0) {
                    seg.push(p);
                } else if seg.len() >= 2 {
                    stroke_polyline(pm, &seg, 1.25, pal.globe_coast);
                    seg.clear();
                } else {
                    seg.clear();
                }
            }
            if seg.len() >= 2 {
                stroke_polyline(pm, &seg, 1.25, pal.globe_coast);
            }
        }

        // Reference corridor arcs
        let corridors = [(0usize, 1usize), (1usize, 2usize), (3usize, 1usize)];
        for &(a_idx, b_idx) in &corridors {
            let pa = &AEGEAN_PORTS[a_idx];
            let pb = &AEGEAN_PORTS[b_idx];
            let arc = great_circle_arc(pa.lat_deg, pa.lon_deg, pb.lat_deg, pb.lon_deg, 16);
            let pts: Vec<Pos2f> = arc
                .into_iter()
                .filter_map(|(lat, lon)| self.project_3d(lat, lon, 0.0))
                .collect();
            if pts.len() >= 2 {
                stroke_polyline(pm, &pts, 1.8, pal.brass_accent);
            }
        }

        // Interactive two-port Haversine ruler arc
        if self.route_start_idx != self.route_end_idx {
            let rs = &AEGEAN_PORTS[self.route_start_idx];
            let re = &AEGEAN_PORTS[self.route_end_idx];
            let arc = great_circle_arc(rs.lat_deg, rs.lon_deg, re.lat_deg, re.lon_deg, 18);
            let pts: Vec<Pos2f> = arc
                .into_iter()
                .filter_map(|(lat, lon)| self.project_3d(lat, lon, 0.0))
                .collect();
            if pts.len() >= 2 {
                stroke_polyline(pm, &pts, 2.3, pal.safe_pine);
            }
        }

        // Official CAELUS OS emblem anchored softly in top-left corner
        draw_caelus_emblem(pm, 26.0, 24.0, 30.0, &pal);
        let _ = (self.theme == ThemeMode::OpenBridgeNight, w, h, vp);
    }
}

fn draw_solar_terminator(
    app: &CaelusApp,
    pm: &mut PixmapMut<'_>,
    _vp: super::RectF,
    timeline: &XtdbClockParts,
    pal: &Palette,
) {
    let utc_hours = f64::from(timeline.utc_hour) + f64::from(timeline.utc_minute) / 60.0;
    let subsolar_lon = 180.0 - (utc_hours / 24.0) * 360.0;
    let sun_lat = 18.0_f64.to_radians();
    let sun_lon = subsolar_lon.to_radians();
    let sun_vec = [
        sun_lat.cos() * sun_lon.cos(),
        sun_lat.cos() * sun_lon.sin(),
        sun_lat.sin(),
    ];

    let mut term_pts = Vec::with_capacity(48);
    for deg in (-180..=180).step_by(8) {
        let lon_d = deg as f64;
        let dlon = (lon_d - subsolar_lon).to_radians();
        let lat_r = (-dlon.cos() / sun_lat.tan().max(0.05)).atan();
        let lat_d = lat_r.to_degrees();
        if let Some(p) = app.project_3d(lat_d, lon_d, 0.0) {
            term_pts.push(p);
        } else if term_pts.len() >= 2 {
            stroke_polyline(pm, &term_pts, 1.2, pal.brass_accent.with_alpha(150));
            term_pts.clear();
        } else {
            term_pts.clear();
        }
    }
    if term_pts.len() >= 2 {
        stroke_polyline(pm, &term_pts, 1.2, pal.brass_accent.with_alpha(150));
    }

    for lat_d in (-60..=60).step_by(15) {
        for lon_d in (-170..=170).step_by(15) {
            let lat = (lat_d as f64).to_radians();
            let lon = (lon_d as f64).to_radians();
            let pvec = [lat.cos() * lon.cos(), lat.cos() * lon.sin(), lat.sin()];
            let dot = pvec[0] * sun_vec[0] + pvec[1] * sun_vec[1] + pvec[2] * sun_vec[2];
            if dot < -0.05 {
                if let Some(p) = app.project_3d(lat_d as f64, lon_d as f64, 0.0) {
                    fill_circle(pm, p.x, p.y, 4.5, pal.globe_night_tint);
                }
            }
        }
    }
}
