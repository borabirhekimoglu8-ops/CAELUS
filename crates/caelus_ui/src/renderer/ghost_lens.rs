//! Live Counterfactual `Ghost Delta Lens` rendered cleanly over the globe
//! whenever any What-If slider or A/B branch comparison is active.

use super::{
    fill_rect, push_dirty, stroke_circle, stroke_polyline, stroke_rect, CaelusApp, DirtyRect,
    AEGEAN_PORTS,
};
use crate::glyph_atlas::{draw_text, measure_text};
use crate::theme::{Palette, Pos2f, RectF};
use caelus_core::domain::{great_circle_arc, Locale};
use caelus_core::vessel_compliance::DecisionDeskView;
use caelus_core::worker::CoreParams;
use caelus_graph::compare_branches;
use tiny_skia::PixmapMut;

impl CaelusApp {
    pub(super) fn draw_ghost_lens_overlay(
        &self,
        pm: &mut PixmapMut<'_>,
        desk: &DecisionDeskView,
        pal: &Palette,
        dirty_out: &mut Vec<DirtyRect>,
        hide_2d_arc: bool,
    ) {
        let sliders_active = self.what_if.bunker_delta_usd_mt.abs() > 0.5
            || self.what_if.swell_delta_m.abs() > 0.05
            || self.what_if.speed_delta_kn.abs() > 0.05;

        if !sliders_active && !self.xtdb_compare_active {
            return;
        }
        let (w, h) = (pm.width(), pm.height());

        if !hide_2d_arc {
            let rs = &AEGEAN_PORTS[self.route_start_idx];
            let re = &AEGEAN_PORTS[self.route_end_idx];

            // Project subtle northern ghost deflection track across active leg
            let mid_offset = (self.what_if.swell_delta_m * 0.08
                + if self.backup_pier_b { 0.05 } else { 0.09 })
            .min(0.45);
            let ghost_pts: Vec<Pos2f> = great_circle_arc(
                rs.lat_deg,
                rs.lon_deg,
                re.lat_deg + mid_offset * 0.4,
                re.lon_deg - mid_offset * 0.3,
                14,
            )
            .into_iter()
            .filter_map(|(lat, lon)| self.project_3d(lat, lon, 0.0))
            .collect();

            if ghost_pts.len() >= 2 {
                let ghost_col = if desk.ghost_delta.delta_tce_usd_day >= 0.0 {
                    pal.safe_pine.with_alpha(190)
                } else {
                    pal.brass_accent.with_alpha(200)
                };
                for seg in ghost_pts.chunks(2) {
                    if seg.len() == 2 {
                        stroke_polyline(pm, seg, 2.2, ghost_col);
                    }
                }
                if let Some(end) = ghost_pts.last() {
                    stroke_circle(pm, end.x, end.y, 9.0, 1.4, ghost_col);
                }
                for pt in ghost_pts {
                    push_dirty(
                        dirty_out,
                        DirtyRect::from_rectf(RectF::from_center_size(pt, 22.0, 22.0), w, h),
                    );
                }
            }
        }

        // Compact floating Ghost Delta summary pill in bottom-left of globe
        let tr = self.locale == Locale::Tr;
        let gd = &desk.ghost_delta;
        let branch_cmp_line = if self.xtdb_compare_active {
            let branch_a = self.current_params();
            let branch_b = CoreParams {
                backup_pier_b: !branch_a.backup_pier_b,
                ..branch_a
            };
            let cmp = compare_branches(&branch_a, &branch_b);
            format!(
                " | A/B Gecikme {:+}dk UKC {:+}cm",
                cmp.delta_delay_min, cmp.delta_ukc_cm
            )
        } else {
            String::new()
        };

        let title = if tr {
            "Hayalet Senaryo Etkisi"
        } else {
            "Ghost Delta Preview"
        };
        let metrics = format!(
            "TCE {:+.0} USD/g | ETA {:+.1} sa | Risk {:+.1}%{}",
            gd.delta_tce_usd_day, gd.delta_eta_h, gd.delta_berth_risk_pct, branch_cmp_line
        );

        let (w1, _) = measure_text(&gd.headline, 1);
        let (w2, _) = measure_text(&metrics, 1);
        let box_w = w1.max(w2).max(210.0) + 20.0;
        let card = RectF::from_xywh(16.0, self.globe_rect.h - 74.0, box_w, 58.0);
        fill_rect(pm, card, pal.panel_bg.with_alpha(236));
        stroke_rect(pm, card, 1.4, pal.brass_accent);

        draw_text(
            pm,
            (card.x + 10.0) as i32,
            (card.y + 7.0) as i32,
            title,
            1,
            pal.brass_accent,
            true,
        );
        draw_text(
            pm,
            (card.x + 10.0) as i32,
            (card.y + 23.0) as i32,
            &gd.headline,
            1,
            pal.ink_primary,
            false,
        );
        draw_text(
            pm,
            (card.x + 10.0) as i32,
            (card.y + 39.0) as i32,
            &metrics,
            1,
            if gd.delta_tce_usd_day >= 0.0 {
                pal.safe_pine
            } else {
                pal.alert_rust
            },
            true,
        );

        push_dirty(dirty_out, DirtyRect::from_rectf(card.expand(6.0), w, h));
    }
}
