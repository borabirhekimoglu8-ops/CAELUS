//! Dynamic Overlay Layer: Ports, parallel-culled live vessels/aircraft/satellites,
//! Ghost Delta Lens, Airbus Dark Cockpit Calm Top Strip, Offline/Rehearsal/5s-Undo pills,
//! right Dossier Worksheet, Bottom Timeline Bar, Radial Menu, and `/` Search/Document Bar.

use super::{
    draw_badge, draw_button, fill_circle, fill_rect, push_dirty, stroke_circle, stroke_rect,
    wrap_text, CaelusApp, DirtyRect, HitAction, HitRegion, MissionPreset, OnDemandWorkerKind,
    SelectedLivePin, BOTTOM_BAR_HEIGHT,
};
use crate::glyph_atlas::{draw_text, measure_text, LINE_HEIGHT};
use crate::radial_menu::{resolve_radial_sector, RadialSector};
use crate::spatial_cull::{cull_entities_parallel, SpatialEntity};
use crate::symbols::SymbolId;
use crate::theme::{Palette, Pos2f, RectF};
use crate::world_4d::{lat_lon_alt_to_vec3, Camera4D, Scene4DState};
use caelus_core::domain::{DomainMode, FaaLens, Locale, AEGEAN_PORTS};
use caelus_core::i18n_seven::{wave1_phrase, Wave1Phrase};
use caelus_ingest::{format_utc_timestamp, FeedKind, TelemetryHealth};
use std::time::Instant;
use tiny_skia::PixmapMut;

impl CaelusApp {
    pub(super) fn render_dynamic_overlay(
        &mut self,
        pm: &mut PixmapMut<'_>,
        w: u32,
        h: u32,
        dirty_out: &mut Vec<DirtyRect>,
    ) {
        let pal = self.theme.palette();
        let tr = self.locale == Locale::Tr;
        let desk = self.snapshot.decision_desk(self.what_if, self.locale7);

        let mut markers_dirty = DirtyRect::EMPTY;

        // 1) Interactive Aegean Port markers (real 3D perspective camera projection)
        for (idx, port) in AEGEAN_PORTS.iter().enumerate() {
            let Some(pt) = self.project_3d(port.lat_deg, port.lon_deg, 0.0) else {
                continue;
            };
            if !self.globe_rect.expand(16.0).contains(pt) {
                continue;
            }
            let selected = idx == self.route_start_idx || idx == self.route_end_idx;
            let dot_col = if selected {
                pal.safe_pine
            } else {
                pal.brass_accent
            };
            fill_circle(pm, pt.x, pt.y, if selected { 5.2 } else { 3.8 }, dot_col);
            if selected {
                stroke_circle(pm, pt.x, pt.y, 9.0, 1.3, pal.safe_pine);
            }
            let badge = draw_badge(
                pm,
                pt,
                port.unlocode,
                pal.badge_bg.with_alpha(230),
                pal.badge_text,
                dot_col,
            );
            let click_rect = RectF::from_center_size(pt, 20.0, 20.0);
            self.hits.push(HitRegion {
                rect: badge,
                action: HitAction::SelectPort(idx),
            });
            self.hits.push(HitRegion {
                rect: click_rect,
                action: HitAction::SelectPort(idx),
            });
            markers_dirty = markers_dirty
                .union(DirtyRect::from_rectf(badge.expand(6.0), w, h))
                .union(DirtyRect::from_rectf(
                    RectF::from_center_size(pt, 24.0, 24.0),
                    w,
                    h,
                ));
        }

        // 2) Parallel-culled REAL telemetry tracks from ingest_snapshot (zero synthetic entities)
        let mut entities = Vec::with_capacity(self.ingest_snapshot.pins.len());
        for (i, pin) in self.ingest_snapshot.pins.iter().enumerate() {
            let matches_domain = match self.domain {
                DomainMode::MaritimeAis => {
                    matches!(pin.feed_kind, FeedKind::DigitrafficAis | FeedKind::Nmea0183)
                }
                DomainMode::AirAdsb => pin.feed_kind == FeedKind::OpenSkyAegean,
                DomainMode::SpaceTle => pin.feed_kind == FeedKind::CelesTrak,
                DomainMode::CrisisBorder => {
                    matches!(pin.feed_kind, FeedKind::UsgsQuake | FeedKind::NasaEonet)
                }
            };
            if !matches_domain {
                continue;
            }
            let kind = match pin.feed_kind {
                FeedKind::DigitrafficAis | FeedKind::Nmea0183 => 0,
                FeedKind::OpenSkyAegean => 1,
                FeedKind::CelesTrak => 2,
                _ => 3,
            };
            entities.push(SpatialEntity {
                id: i as u64,
                lat_deg: pin.lat_deg,
                lon_deg: pin.lon_deg,
                kind,
                priority: if pin.speed_knots > 0.5 { 220 } else { 140 },
            });
        }

        let culled = cull_entities_parallel(
            &entities,
            self.yaw_deg,
            self.pitch_deg,
            self.zoom,
            self.camera_tilt_deg,
            self.camera_bearing_deg,
            self.globe_rect,
            180,
        );
        for c in culled {
            let pt = Pos2f::new(c.screen_x, c.screen_y);
            let sym_idx = (c.entity.kind as usize).min(3);
            let tint = match c.entity.kind {
                3 => pal.alert_rust,
                1 => pal.brass_accent,
                _ => pal.safe_pine,
            };
            self.symbols
                .draw_tinted(pm, SymbolId::ALL[sym_idx], pt.x, pt.y, tint);
            if let Some(pin) = self.ingest_snapshot.pins.get(c.entity.id as usize) {
                let badge = draw_badge(
                    pm,
                    pt,
                    &pin.code,
                    pal.badge_bg.with_alpha(225),
                    pal.badge_text,
                    tint,
                );
                markers_dirty = markers_dirty.union(DirtyRect::from_rectf(badge.expand(4.0), w, h));
            }
            markers_dirty = markers_dirty.union(DirtyRect::from_rectf(
                RectF::from_center_size(pt, 24.0, 24.0),
                w,
                h,
            ));
        }

        // 3) Ingested live NMEA/AIS fix marker
        if let Some(ref fix) = self.ingested_fix {
            if let Some(pt) = self.project_3d(fix.lat_deg, fix.lon_deg, 0.0) {
                stroke_circle(pm, pt.x, pt.y, 10.0, 1.8, pal.safe_pine);
                fill_circle(pm, pt.x, pt.y, 4.0, pal.safe_pine);
                let fix_txt = format!("{} | {}", fix.label, fix.summary);
                let badge = draw_badge(
                    pm,
                    pt,
                    &fix_txt,
                    pal.panel_bg.with_alpha(235),
                    pal.safe_pine,
                    pal.safe_pine,
                );
                markers_dirty = markers_dirty.union(DirtyRect::from_rectf(badge.expand(6.0), w, h));
            }
        }

        // 4) Operator Spatial Map Pins ([M])
        for spin in &self.spatial_pins {
            if let Some(pt) = self.project_3d(spin.lat_deg, spin.lon_deg, 0.0) {
                if self.globe_rect.contains(pt) {
                    self.symbols.draw_tinted(
                        pm,
                        SymbolId::Sym13HazardSeismic,
                        pt.x,
                        pt.y,
                        pal.brass_accent,
                    );
                    let badge = draw_badge(
                        pm,
                        pt,
                        &spin.label,
                        pal.panel_bg.with_alpha(235),
                        pal.brass_accent,
                        pal.brass_accent,
                    );
                    markers_dirty =
                        markers_dirty.union(DirtyRect::from_rectf(badge.expand(6.0), w, h));
                }
            }
        }
        push_dirty(dirty_out, markers_dirty);

        // 5) Live Ghost Delta Lens overlay
        self.draw_ghost_lens_overlay(pm, &desk, &pal, dirty_out, false);

        // 6) Airbus Dark Cockpit Top Strip
        self.draw_top_cockpit_strip(pm, &desk, tr, &pal, w, h, dirty_out);

        // 7) Right-hand Dossier Worksheet
        if self.lens.shows_worksheet() {
            let ws = self.draw_dossier_panel(pm, &desk, w, h, &pal);
            push_dirty(dirty_out, DirtyRect::from_rectf(ws, w, h));
        }

        // 8) Bottom dual-clock bar & quick toggles
        self.draw_bottom_bar(pm, w, h, tr, &pal, dirty_out);

        // 9) Floating overlays
        if self.toast_message.is_some() {
            self.draw_toast_banner(pm, tr, &pal, w, h, dirty_out);
        }
        if self.radial_open {
            self.draw_radial_menu(pm, tr, &pal, w, h, dirty_out);
        }
        if self.leap_open {
            self.draw_leap_overlay(pm, tr, &pal, w, h, dirty_out);
        }
    }

    /// Transparent 2D HUD + 3D-projected pin labels + Danisman Dosyasi & 1-Click Source Receipt
    /// composited over the OpenGL 3.3 Z-buffered 3D globe.
    pub(super) fn render_3d_hud_overlay(
        &mut self,
        pm: &mut PixmapMut<'_>,
        w: u32,
        h: u32,
        cam: &Camera4D,
        scene: &Scene4DState,
    ) {
        let pal = self.theme.palette();
        let tr = self.locale == Locale::Tr;
        let desk = self.snapshot.decision_desk(self.what_if, self.locale7);
        let mut dummy_dirty = Vec::new();

        // 1) 3D-projected Aegean Port markers
        for (idx, port) in AEGEAN_PORTS.iter().enumerate() {
            let wp = lat_lon_alt_to_vec3(port.lat_deg, port.lon_deg, 1.004);
            let Some(pt) = cam.project_world_to_screen(wp, self.globe_rect) else {
                continue;
            };
            if !self.globe_rect.expand(12.0).contains(pt) {
                continue;
            }
            let selected = idx == self.route_start_idx || idx == self.route_end_idx;
            let dot_col = if selected {
                pal.safe_pine
            } else {
                pal.brass_accent
            };
            fill_circle(pm, pt.x, pt.y, if selected { 4.8 } else { 3.5 }, dot_col);
            if selected {
                stroke_circle(pm, pt.x, pt.y, 8.5, 1.3, pal.safe_pine);
            }
            let badge = draw_badge(
                pm,
                pt,
                port.unlocode,
                pal.badge_bg.with_alpha(230),
                pal.badge_text,
                dot_col,
            );
            self.hits.push(HitRegion {
                rect: badge,
                action: HitAction::SelectPort(idx),
            });
            self.hits.push(HitRegion {
                rect: RectF::from_center_size(pt, 20.0, 20.0),
                action: HitAction::SelectPort(idx),
            });
        }

        // 2) Populate 3D hit targets for ALL visible live entities + non-overlapping callouts
        let mut label_anchors: Vec<Pos2f> = Vec::with_capacity(14);
        let mut labeled_count = 0usize;
        for wp in &scene.pins_3d {
            let Some(pt) = cam.project_world_to_screen(wp.world_pos, self.globe_rect) else {
                continue;
            };
            if !self.globe_rect.contains(pt) {
                continue;
            }
            let sel_pin = SelectedLivePin {
                code: wp.pin.code.clone(),
                label: wp.pin.label.clone(),
                lat_deg: wp.lat_deg,
                lon_deg: wp.lon_deg,
                alt_m: wp.alt_m,
                speed_knots: wp.pin.speed_knots,
                heading_deg: wp.pin.heading_deg,
                source_name: wp.pin.source_name.clone(),
                observed_unix_s: wp.pin.observed_unix_s,
                feed_kind: wp.pin.feed_kind,
            };
            let is_selected = self
                .selected_live_pin
                .as_ref()
                .is_some_and(|s| s.code == sel_pin.code);
            let is_priority_domain = match self.domain {
                DomainMode::MaritimeAis => {
                    matches!(
                        sel_pin.feed_kind,
                        FeedKind::DigitrafficAis | FeedKind::Nmea0183
                    )
                }
                DomainMode::AirAdsb => sel_pin.feed_kind == FeedKind::OpenSkyAegean,
                DomainMode::SpaceTle => sel_pin.feed_kind == FeedKind::CelesTrak,
                DomainMode::CrisisBorder => {
                    matches!(sel_pin.feed_kind, FeedKind::UsgsQuake | FeedKind::NasaEonet)
                }
            };
            let too_close = label_anchors
                .iter()
                .any(|a| ((a.x - pt.x).powi(2) + (a.y - pt.y).powi(2)) < 68.0 * 68.0);
            if is_selected || (is_priority_domain && labeled_count < 10 && !too_close) {
                let border = if is_selected {
                    pal.brass_accent
                } else {
                    match sel_pin.feed_kind {
                        FeedKind::UsgsQuake | FeedKind::NasaEonet => pal.alert_rust,
                        FeedKind::OpenSkyAegean | FeedKind::CelesTrak => pal.brass_accent,
                        _ => pal.safe_pine,
                    }
                };
                if is_selected {
                    stroke_circle(pm, pt.x, pt.y, 10.0, 1.8, pal.brass_accent);
                }
                let idx_hit = self.visible_pin_hits.len();
                let badge = draw_badge(
                    pm,
                    pt,
                    &sel_pin.code,
                    pal.panel_bg.with_alpha(232),
                    pal.ink_primary,
                    border,
                );
                self.hits.push(HitRegion {
                    rect: badge,
                    action: HitAction::SelectLivePin(idx_hit),
                });
                label_anchors.push(pt);
                if !is_selected {
                    labeled_count += 1;
                }
            }
            self.visible_pin_hits.push((pt, sel_pin));
        }

        // 2b) Project active 4D weather storm cones & register clickable hit targets
        for cone in &scene.storm_cones_3d {
            let Some(pt) = cam.project_world_to_screen(cone.world_pos, self.globe_rect) else {
                continue;
            };
            if !self.globe_rect.contains(pt) {
                continue;
            }
            let is_selected = self
                .selected_storm_cone
                .as_ref()
                .is_some_and(|c| c.storm_id == cone.storm_id);
            let idx = self.visible_storm_hits.len();
            self.visible_storm_hits.push((pt, cone.clone()));
            let color = if is_selected {
                pal.brass_accent
            } else {
                pal.alert_rust
            };
            stroke_circle(
                pm,
                pt.x,
                pt.y,
                if is_selected { 14.0 } else { 11.0 },
                1.6,
                color,
            );
            let label = if is_selected {
                format!(
                    "{} {:.0}kt {:.0}hPa R{:.0}nm +{:.0}s (%{:.0})",
                    cone.name,
                    cone.max_wind_kn,
                    cone.central_pressure_hpa,
                    cone.radius_34kt_nm,
                    cone.lead_hour,
                    cone.strike_probability * 100.0
                )
            } else {
                format!("{} {:.0}kt", cone.name, cone.max_wind_kn)
            };
            let badge = draw_badge(pm, pt, &label, pal.panel_bg.with_alpha(232), color, color);
            self.hits.push(HitRegion {
                rect: badge,
                action: HitAction::SelectStormCone(idx),
            });
            self.hits.push(HitRegion {
                rect: RectF::from_center_size(pt, 24.0, 24.0),
                action: HitAction::SelectStormCone(idx),
            });
        }

        // 3) Live NMEA/AIS fix & Operator Spatial Pins ([M])
        if let Some(ref fix) = self.ingested_fix {
            let wp = lat_lon_alt_to_vec3(fix.lat_deg, fix.lon_deg, 1.005);
            if let Some(pt) = cam.project_world_to_screen(wp, self.globe_rect) {
                stroke_circle(pm, pt.x, pt.y, 10.0, 1.8, pal.safe_pine);
                fill_circle(pm, pt.x, pt.y, 4.0, pal.safe_pine);
                let fix_txt = format!("{} | {}", fix.label, fix.summary);
                let _ = draw_badge(
                    pm,
                    pt,
                    &fix_txt,
                    pal.panel_bg.with_alpha(235),
                    pal.safe_pine,
                    pal.safe_pine,
                );
            }
        }
        for spin in &self.spatial_pins {
            let wp = lat_lon_alt_to_vec3(spin.lat_deg, spin.lon_deg, 1.005);
            if let Some(pt) = cam.project_world_to_screen(wp, self.globe_rect) {
                if self.globe_rect.contains(pt) {
                    self.symbols.draw_tinted(
                        pm,
                        SymbolId::Sym13HazardSeismic,
                        pt.x,
                        pt.y,
                        pal.brass_accent,
                    );
                    let _ = draw_badge(
                        pm,
                        pt,
                        &spin.label,
                        pal.panel_bg.with_alpha(235),
                        pal.brass_accent,
                        pal.brass_accent,
                    );
                }
            }
        }

        // 4) Selected Live Pin / Storm Cone Card: Danisman Dosyasi & Cross-Domain Dossier
        if self.selected_live_pin.is_some() {
            self.draw_selected_live_pin_card(pm, tr, &pal, h);
        } else if self.selected_storm_cone.is_some() {
            self.draw_selected_storm_cone_card(pm, tr, &pal, h);
        }

        // 5) Ghost Delta summary pill (skipped 2D line drawing via hide_2d_arc=true)
        self.draw_ghost_lens_overlay(pm, &desk, &pal, &mut dummy_dirty, true);

        // 6) Top Strip, Right Dossier, Bottom 4D Timeline Bar & Floating Menus
        self.draw_top_cockpit_strip(pm, &desk, tr, &pal, w, h, &mut dummy_dirty);
        if self.lens.shows_worksheet() {
            let _ = self.draw_dossier_panel(pm, &desk, w, h, &pal);
        }
        self.draw_bottom_bar(pm, w, h, tr, &pal, &mut dummy_dirty);
        if self.toast_message.is_some() {
            self.draw_toast_banner(pm, tr, &pal, w, h, &mut dummy_dirty);
        }
        if self.radial_open {
            self.draw_radial_menu(pm, tr, &pal, w, h, &mut dummy_dirty);
        }
        if self.leap_open {
            self.draw_leap_overlay(pm, tr, &pal, w, h, &mut dummy_dirty);
        }
    }

    fn draw_selected_live_pin_card(
        &mut self,
        pm: &mut PixmapMut<'_>,
        tr: bool,
        pal: &Palette,
        h: u32,
    ) {
        let Some(pin) = self.selected_live_pin.clone() else {
            return;
        };
        let dossier_lines = self.build_pin_dossier_lines(&pin, tr);
        let mut display_lines: Vec<String> = Vec::with_capacity(6);
        for line in dossier_lines.iter().take(4) {
            for wrapped_line in wrap_text(line, 54).lines() {
                if display_lines.len() < 5 {
                    display_lines.push(wrapped_line.to_string());
                }
            }
        }
        let bar_y = (h as f32 - BOTTOM_BAR_HEIGHT).max(160.0);
        let card_w = 408.0_f32.min((self.globe_rect.w - 24.0).max(260.0));
        let receipt_extra = if self.pin_receipt_open { 38.0 } else { 0.0 };
        let body_h = (display_lines.len().max(1) as f32) * (LINE_HEIGHT as f32);
        let card_h = (84.0 + body_h + receipt_extra).min((bar_y - 76.0).max(128.0));
        let x = 14.0;
        let y = (bar_y - card_h - 10.0).max(74.0);
        let rect = RectF::from_xywh(x, y, card_w, card_h);
        fill_rect(pm, rect, pal.panel_bg.with_alpha(244));
        stroke_rect(pm, rect, 1.5, pal.brass_accent);

        let header = if tr {
            format!("Danisman Dosyasi // {}", pin.code)
        } else {
            format!("Advisor Dossier // {}", pin.code)
        };
        draw_text(
            pm,
            (x + 10.0) as i32,
            (y + 8.0) as i32,
            &header,
            1,
            pal.brass_accent,
            true,
        );
        draw_button(
            pm,
            self,
            RectF::from_xywh(x + card_w - 28.0, y + 6.0, 22.0, 18.0),
            "X",
            HitAction::CloseLivePinCard,
            false,
            pal,
        );

        let title_wrapped = wrap_text(&pin.label, 52);
        let title_one: String = title_wrapped.lines().take(1).collect::<Vec<_>>().join(" ");
        draw_text(
            pm,
            (x + 10.0) as i32,
            (y + 26.0) as i32,
            &title_one,
            1,
            pal.ink_primary,
            true,
        );

        let mut text_y = y + 44.0;
        for (i, line) in display_lines.iter().enumerate() {
            let color = if i == 0 {
                pal.ink_muted
            } else {
                pal.ink_primary
            };
            draw_text(pm, (x + 10.0) as i32, text_y as i32, line, 1, color, false);
            text_y += LINE_HEIGHT as f32;
        }

        let btn_y = y + card_h - 28.0 - receipt_extra;
        let mut bx = x + 10.0;
        let btn_lbl = if tr { "Kaynak Fisi" } else { "Source Receipt" };
        let bw = measure_text(btn_lbl, 1).0 + 14.0;
        draw_button(
            pm,
            self,
            RectF::from_xywh(bx, btn_y, bw, 22.0),
            btn_lbl,
            HitAction::ToggleLivePinReceipt,
            self.pin_receipt_open,
            pal,
        );
        bx += bw + 6.0;

        let focus_lbl = if tr { "Odak [F]" } else { "Focus [F]" };
        let fw = measure_text(focus_lbl, 1).0 + 14.0;
        if bx + fw < x + card_w - 8.0 {
            draw_button(
                pm,
                self,
                RectF::from_xywh(bx, btn_y, fw, 22.0),
                focus_lbl,
                HitAction::FocusTarget,
                false,
                pal,
            );
            bx += fw + 6.0;
        }

        let twin_lbl = if tr { "3D Ikize Dal" } else { "Dive 3D Twin" };
        let tw = measure_text(twin_lbl, 1).0 + 14.0;
        if bx + tw < x + card_w - 6.0 {
            draw_button(
                pm,
                self,
                RectF::from_xywh(bx, btn_y, tw, 22.0),
                twin_lbl,
                HitAction::DiveTwin3D,
                false,
                pal,
            );
        }

        if self.pin_receipt_open {
            let utc_txt = format_utc_timestamp(pin.observed_unix_s);
            let receipt_line = format!("Kaynak: {} | {}", pin.source_name, utc_txt);
            draw_text(
                pm,
                (x + 10.0) as i32,
                (btn_y + 26.0) as i32,
                &wrap_text(&receipt_line, 52),
                1,
                pal.safe_pine,
                false,
            );
        }
    }

    fn draw_selected_storm_cone_card(
        &mut self,
        pm: &mut PixmapMut<'_>,
        tr: bool,
        pal: &Palette,
        h: u32,
    ) {
        let Some(cone) = self.selected_storm_cone.clone() else {
            return;
        };
        let bar_y = (h as f32 - BOTTOM_BAR_HEIGHT).max(160.0);
        let card_w = 376.0_f32.min((self.globe_rect.w - 24.0).max(250.0));
        let card_h = 122.0;
        let x = 14.0;
        let y = (bar_y - card_h - 10.0).max(74.0);
        let rect = RectF::from_xywh(x, y, card_w, card_h);
        fill_rect(pm, rect, pal.panel_bg.with_alpha(244));
        stroke_rect(pm, rect, 1.5, pal.alert_rust);

        let header = if tr {
            format!("Firtina Konisi // {}", cone.storm_id)
        } else {
            format!("Storm Probability Cone // {}", cone.storm_id)
        };
        draw_text(
            pm,
            (x + 10.0) as i32,
            (y + 8.0) as i32,
            &header,
            1,
            pal.alert_rust,
            true,
        );
        draw_button(
            pm,
            self,
            RectF::from_xywh(x + card_w - 28.0, y + 6.0, 22.0, 18.0),
            "X",
            HitAction::CloseLivePinCard,
            false,
            pal,
        );

        let l1 = if tr {
            format!(
                "{} | T+{:.0}h | Ruzgar {:.0} kn | Basinc {:.0} hPa",
                cone.name, cone.lead_hour, cone.max_wind_kn, cone.central_pressure_hpa
            )
        } else {
            format!(
                "{} | T+{:.0}h | Wind {:.0} kn | Pressure {:.0} hPa",
                cone.name, cone.lead_hour, cone.max_wind_kn, cone.central_pressure_hpa
            )
        };
        let l2 = if tr {
            format!(
                "Yaricap {:.0} nm | Etki %{:.0} | Kp {:.1} | Konum {:.2}N {:.2}E",
                cone.radius_34kt_nm,
                cone.strike_probability * 100.0,
                self.swpc_kp,
                cone.lat_deg,
                cone.lon_deg
            )
        } else {
            format!(
                "Radius {:.0} nm | Strike %{:.0} | Kp {:.1} | Pos {:.2}N {:.2}E",
                cone.radius_34kt_nm,
                cone.strike_probability * 100.0,
                self.swpc_kp,
                cone.lat_deg,
                cone.lon_deg
            )
        };
        draw_text(
            pm,
            (x + 10.0) as i32,
            (y + 30.0) as i32,
            &l1,
            1,
            pal.ink_primary,
            false,
        );
        draw_text(
            pm,
            (x + 10.0) as i32,
            (y + 50.0) as i32,
            &l2,
            1,
            pal.ink_muted,
            false,
        );

        let focus_lbl = if tr {
            "Konuma Odaklan [F]"
        } else {
            "Focus Cone [F]"
        };
        let fw = measure_text(focus_lbl, 1).0 + 16.0;
        draw_button(
            pm,
            self,
            RectF::from_xywh(x + 10.0, y + 86.0, fw, 22.0),
            focus_lbl,
            HitAction::FocusTarget,
            false,
            pal,
        );
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_top_cockpit_strip(
        &mut self,
        pm: &mut PixmapMut<'_>,
        desk: &caelus_core::vessel_compliance::DecisionDeskView,
        tr: bool,
        pal: &Palette,
        w: u32,
        h: u32,
        dirty_out: &mut Vec<DirtyRect>,
    ) {
        let mut x = 62.0;
        let y = 12.0;
        let max_x = (self.globe_rect.w - 12.0).max(260.0);

        // Lens buttons [1..4]
        let lenses = [
            ("1 Kopru", "1 Bridge", FaaLens::Globe01),
            ("2 Karar", "2 Desk", FaaLens::DealFeasibility02),
            ("3 Liman", "3 Hub", FaaLens::PortHub03),
            ("4 Uyum", "4 Safe", FaaLens::SentinelCrisis04),
        ];
        for (l_tr, l_en, lens) in lenses {
            let label = if tr { l_tr } else { l_en };
            let bw = measure_text(label, 1).0 + 16.0;
            if x + bw < max_x {
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x, y, bw, 22.0),
                    label,
                    HitAction::SelectLens(lens),
                    self.lens == lens,
                    pal,
                );
                x += bw + 4.0;
            }
        }

        // Mission Presets [P1..P4]
        for preset in MissionPreset::ALL {
            let lbl = preset.label(self.locale);
            let bw = measure_text(lbl, 1).0 + 14.0;
            if x + bw < max_x {
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x, y, bw, 22.0),
                    lbl,
                    HitAction::ApplyPreset(preset),
                    self.active_preset == preset,
                    pal,
                );
                x += bw + 4.0;
            }
        }

        // Row 2: Airbus Dark Cockpit Calm Banner vs First-Out Alert + Offline/Rehearsal/Undo pills
        let mut row2_x = 62.0;
        let row2_y = 40.0;
        let suppressed = self.snapshot.first_out.suppressed_secondary_count;
        let calm_text = if desk.calm_status {
            wave1_phrase(Wave1Phrase::CalmCockpitHeader, self.locale7).to_string()
        } else if suppressed > 0 {
            if tr {
                format!(
                    "{} (+{} ikincil uyari gizlendi)",
                    desk.calm_banner, suppressed
                )
            } else {
                format!("{} (+{} secondary hidden)", desk.calm_banner, suppressed)
            }
        } else {
            desk.calm_banner.clone()
        };
        let calm_col = if desk.calm_status {
            pal.safe_pine
        } else {
            pal.alert_rust
        };
        let cw = (measure_text(&calm_text, 1).0 + 18.0).min((max_x - row2_x).max(120.0));
        let calm_rect = RectF::from_xywh(row2_x, row2_y, cw, 22.0);
        fill_rect(pm, calm_rect, pal.panel_bg.with_alpha(236));
        stroke_rect(pm, calm_rect, 1.3, calm_col);
        draw_text(
            pm,
            (calm_rect.x + 8.0) as i32,
            (calm_rect.y + 5.0) as i32,
            &calm_text,
            1,
            calm_col,
            true,
        );
        row2_x += cw + 6.0;

        let (health, status_txt) = self.telemetry_status_pill(tr);
        if row2_x + 170.0 < max_x {
            let status_col = match health {
                TelemetryHealth::Live => pal.safe_pine,
                TelemetryHealth::Cached => pal.brass_accent,
                TelemetryHealth::Offline => pal.alert_rust,
            };
            let sw = (measure_text(&status_txt, 1).0 + 14.0).min(max_x - row2_x);
            let status_rect = RectF::from_xywh(row2_x, row2_y, sw, 22.0);
            fill_rect(pm, status_rect, pal.panel_bg.with_alpha(232));
            stroke_rect(pm, status_rect, 1.2, status_col);
            draw_text(
                pm,
                (status_rect.x + 6.0) as i32,
                (status_rect.y + 5.0) as i32,
                &status_txt,
                1,
                status_col,
                false,
            );
            row2_x += sw + 6.0;
        }

        if matches!(health, TelemetryHealth::Cached | TelemetryHealth::Offline)
            && row2_x + 190.0 < max_x
        {
            let utc_s = self
                .ingest_snapshot
                .last_live_utc_s
                .max(self.ingest_snapshot.epoch_unix_s);
            let tod_m = ((utc_s % 86_400) / 60) as u32;
            let hh = tod_m / 60;
            let mm = tod_m % 60;
            let offline_banner = if tr {
                format!("Cevrimdisi Kayit Modu - Son Guncelleme {hh:02}:{mm:02} UTC")
            } else {
                format!("Offline Record Mode - Last Update {hh:02}:{mm:02} UTC")
            };
            let ow = (measure_text(&offline_banner, 1).0 + 14.0).min(max_x - row2_x);
            let orect = RectF::from_xywh(row2_x, row2_y, ow, 22.0);
            fill_rect(pm, orect, pal.panel_bg.with_alpha(232));
            stroke_rect(pm, orect, 1.2, pal.brass_accent);
            draw_text(
                pm,
                (orect.x + 6.0) as i32,
                (orect.y + 5.0) as i32,
                &offline_banner,
                1,
                pal.brass_accent,
                false,
            );
            row2_x += ow + 6.0;
        }

        if self.rehearsal_mode && row2_x + 150.0 < max_x {
            let reh_txt = wave1_phrase(Wave1Phrase::RehearsalActiveBanner, self.locale7);
            let rw = (measure_text(reh_txt, 1).0 + 14.0).min(max_x - row2_x);
            let reh_rect = RectF::from_xywh(row2_x, row2_y, rw, 22.0);
            fill_rect(pm, reh_rect, pal.panel_bg.with_alpha(236));
            stroke_rect(pm, reh_rect, 1.3, pal.brass_accent);
            draw_text(
                pm,
                (reh_rect.x + 6.0) as i32,
                (reh_rect.y + 5.0) as i32,
                reh_txt,
                1,
                pal.brass_accent,
                true,
            );
            row2_x += rw + 6.0;
        }

        if let Some(secs) = self.undo_remaining_secs(Instant::now()) {
            let u_txt = format!(
                "{} ({secs}s)",
                wave1_phrase(Wave1Phrase::UndoCountdownLabel, self.locale7)
            );
            let uw = measure_text(&u_txt, 1).0 + 16.0;
            if row2_x + uw < max_x {
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(row2_x, row2_y, uw, 22.0),
                    &u_txt,
                    HitAction::TriggerUndo,
                    true,
                    pal,
                );
            }
        }

        let top_band = RectF::from_xywh(0.0, 0.0, max_x + 12.0, 72.0);
        push_dirty(dirty_out, DirtyRect::from_rectf(top_band, w, h));
    }

    fn draw_bottom_bar(
        &mut self,
        pm: &mut PixmapMut<'_>,
        w: u32,
        h: u32,
        tr: bool,
        pal: &Palette,
        dirty_out: &mut Vec<DirtyRect>,
    ) {
        let bar_y = (h as f32 - BOTTOM_BAR_HEIGHT).max(0.0);
        let bar_rect = RectF::from_xywh(0.0, bar_y, w as f32, BOTTOM_BAR_HEIGHT);
        fill_rect(pm, bar_rect, pal.panel_bg);
        stroke_rect(pm, bar_rect, 1.2, pal.panel_border);

        let tl = *self.timeline();
        let mode_word = if self.time_hour.abs() < 0.25 {
            if tr {
                "CANLI"
            } else {
                "LIVE"
            }
        } else if self.time_hour < 0.0 {
            if tr {
                "GECMIS"
            } else {
                "PAST"
            }
        } else if tr {
            "TAHMIN"
        } else {
            "FORECAST"
        };
        let clock_txt = format!(
            "{mode_word} {:02}:{:02}Z | +3 {:02}:{:02} ({:+.0}s) | {}p",
            tl.utc_hour,
            tl.utc_minute,
            tl.local_hour,
            tl.local_minute,
            self.time_hour,
            self.live_pin_count
        );
        draw_text(
            pm,
            10,
            (bar_y + 13.0) as i32,
            &clock_txt,
            1,
            pal.ink_primary,
            true,
        );

        let mut x = measure_text(&clock_txt, 1).0 + 18.0;
        let dive_lbl = if self.dive_active {
            if tr {
                "[D] Yuzey"
            } else {
                "[D] Orbit"
            }
        } else if tr {
            "[D] Dalis"
        } else {
            "[D] Dive"
        };
        for (lbl, act, active) in [
            (
                if tr { "Oynat" } else { "Play" },
                HitAction::TimePlay,
                self.time_playing,
            ),
            (
                if tr { "Duraklat" } else { "Pause" },
                HitAction::TimePause,
                !self.time_playing,
            ),
            ("1x", HitAction::SetTimeSpeed(0), self.time_speed_idx == 0),
            ("10x", HitAction::SetTimeSpeed(1), self.time_speed_idx == 1),
            ("60x", HitAction::SetTimeSpeed(2), self.time_speed_idx == 2),
            (
                if tr { "Canli (T0)" } else { "Live (T0)" },
                HitAction::JumpLiveT0,
                self.time_hour.abs() < 0.25,
            ),
        ] {
            let bw = measure_text(lbl, 1).0 + 8.0;
            draw_button(
                pm,
                self,
                RectF::from_xywh(x, bar_y + 9.0, bw, 24.0),
                lbl,
                act,
                active,
                pal,
            );
            x += bw + 3.0;
        }

        let track_w = ((w as f32) - x - 640.0).clamp(64.0, 175.0);
        let track = RectF::from_xywh(x, bar_y + 15.0, track_w, 12.0);
        self.timeline_bar_rect = track;
        fill_rect(pm, track, pal.canvas_bg);
        stroke_rect(pm, track, 1.0, pal.panel_border);
        let norm_t = ((self.time_hour + 24.0) / 96.0).clamp(0.0, 1.0) as f32;
        fill_rect(
            pm,
            RectF::from_xywh(
                track.x + norm_t * (track.w - 8.0),
                track.y - 2.0,
                8.0,
                track.h + 4.0,
            ),
            pal.brass_accent,
        );
        x += track_w + 8.0;

        let btns = [
            ("Eg-", HitAction::AdjustTilt(-8.0), false),
            (
                "Eg+",
                HitAction::AdjustTilt(8.0),
                self.camera_tilt_deg > 1.0,
            ),
            (
                if tr { "Odak [F]" } else { "Focus [F]" },
                HitAction::FocusTarget,
                false,
            ),
            (dive_lbl, HitAction::ToggleWorldDive, self.dive_active),
            (
                if tr { "3D Ikize Dal" } else { "Dive 3D Twin" },
                HitAction::DiveTwin3D,
                self.workers.is_running(OnDemandWorkerKind::RerunBrush4d),
            ),
            (
                if tr { "[R] Prova" } else { "[R] Drill" },
                HitAction::ToggleRehearsal,
                self.rehearsal_mode,
            ),
            (
                if tr { "[M] Not" } else { "[M] Pin" },
                HitAction::DropSpatialPin,
                !self.spatial_pins.is_empty(),
            ),
            ("Iskele B [B]", HitAction::TogglePierB, self.backup_pier_b),
            (
                if tr { "Firtina [X]" } else { "Storm [X]" },
                HitAction::ToggleStormDrill,
                self.storm_drill,
            ),
            (
                if tr { "Tema" } else { "Theme" },
                HitAction::ToggleTheme,
                false,
            ),
        ];
        for (lbl, act, active) in btns {
            let bw = measure_text(lbl, 1).0 + 8.0;
            if x + bw + 54.0 <= w as f32 {
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x, bar_y + 9.0, bw, 24.0),
                    lbl,
                    act,
                    active,
                    pal,
                );
                x += bw + 3.0;
            }
        }
        let lang_lbl = format!("[L] {}", self.locale7.code());
        let lw = measure_text(&lang_lbl, 1).0 + 14.0;
        draw_button(
            pm,
            self,
            RectF::from_xywh((w as f32 - lw - 10.0).max(x), bar_y + 9.0, lw, 24.0),
            &lang_lbl,
            HitAction::ToggleLocale,
            false,
            pal,
        );

        push_dirty(dirty_out, DirtyRect::from_rectf(bar_rect, w, h));
    }

    fn draw_radial_menu(
        &mut self,
        pm: &mut PixmapMut<'_>,
        _tr: bool,
        pal: &Palette,
        w: u32,
        h: u32,
        dirty_out: &mut Vec<DirtyRect>,
    ) {
        let c = self.radial_center;
        let hovered = resolve_radial_sector(self.pointer_pos - c, 24.0);
        stroke_circle(pm, c.x, c.y, 82.0, 1.4, pal.brass_accent.with_alpha(180));
        fill_circle(pm, c.x, c.y, 16.0, pal.panel_bg.with_alpha(230));
        stroke_circle(pm, c.x, c.y, 16.0, 1.2, pal.panel_border);

        for sec in [
            RadialSector::NorthMaritimeAis,
            RadialSector::NorthEastAirAdsb,
            RadialSector::EastSpaceTle,
            RadialSector::SouthEastCrisis,
            RadialSector::SouthDealLens,
            RadialSector::SouthWestHubLens,
            RadialSector::WestTogglePierB,
            RadialSector::NorthWestToggleTheme,
        ] {
            let angle = sec.screen_angle_rad();
            let radius = 78.0 + ((sec.index() % 2) as f32) * 2.0;
            let dx = angle.cos() * radius;
            let dy = angle.sin() * radius;
            let lbl = sec.label(self.locale);
            let pw = measure_text(lbl, 1).0 + 14.0;
            let rect = RectF::from_center_size(Pos2f::new(c.x + dx, c.y + dy), pw, 22.0);
            let is_hov = hovered == Some(sec);
            draw_button(
                pm,
                self,
                rect,
                lbl,
                HitAction::RadialSector(sec),
                is_hov,
                pal,
            );
        }

        let radial_box = RectF::from_center_size(c, 250.0, 210.0);
        push_dirty(dirty_out, DirtyRect::from_rectf(radial_box, w, h));
    }

    fn draw_leap_overlay(
        &mut self,
        pm: &mut PixmapMut<'_>,
        tr: bool,
        pal: &Palette,
        w: u32,
        h: u32,
        dirty_out: &mut Vec<DirtyRect>,
    ) {
        let results = self.leap_results.clone();
        let row_count = results.len().min(6);
        let box_w = 560.0_f32.min((self.globe_rect.w - 40.0).max(260.0));
        let box_h = 72.0 + (row_count as f32) * 24.0;
        let x = self.globe_rect.center().x - box_w * 0.5;
        let y = 78.0;
        let rect = RectF::from_xywh(x, y, box_w, box_h);
        fill_rect(pm, rect, pal.panel_bg.with_alpha(246));
        stroke_rect(pm, rect, 1.5, pal.brass_accent);

        let title = if tr {
            "Hizli Arama / Belge Yapistirma (Liman, Gemi, NMEA veya Sozlesme Metni)"
        } else {
            "Quick Search / Paste Document (Port, Vessel, NMEA or Charterparty Text)"
        };
        draw_text(
            pm,
            (x + 10.0) as i32,
            (y + 7.0) as i32,
            title,
            1,
            pal.brass_accent,
            true,
        );
        let q_line = format!("> {}_", self.leap_query);
        draw_text(
            pm,
            (x + 10.0) as i32,
            (y + 27.0) as i32,
            &q_line,
            1,
            pal.ink_primary,
            false,
        );
        let status_txt = wrap_text(&self.leap_status, 68);
        draw_text(
            pm,
            (x + 10.0) as i32,
            (y + 46.0) as i32,
            &status_txt,
            1,
            pal.safe_pine,
            false,
        );

        for (idx, item) in results.iter().take(6).enumerate() {
            let ry = y + 70.0 + (idx as f32) * 24.0;
            let row_rect = RectF::from_xywh(x + 8.0, ry, box_w - 16.0, 21.0);
            let selected = idx == self.leap_selected_idx.min(row_count.saturating_sub(1));
            let row_lbl = format!("{} [{} us]", item.primary_label, item.elapsed_us);
            let truncated: String = row_lbl.chars().take(64).collect();
            draw_button(
                pm,
                self,
                row_rect,
                &truncated,
                HitAction::SelectLeapResult(idx),
                selected,
                pal,
            );
        }

        push_dirty(dirty_out, DirtyRect::from_rectf(rect.expand(6.0), w, h));
    }

    fn draw_toast_banner(
        &mut self,
        pm: &mut PixmapMut<'_>,
        _tr: bool,
        pal: &Palette,
        w: u32,
        h: u32,
        dirty_out: &mut Vec<DirtyRect>,
    ) {
        let Some(ref msg) = self.toast_message.clone() else {
            return;
        };
        let wrapped = wrap_text(msg, 64);
        let lines: Vec<&str> = wrapped.lines().take(3).collect();
        let max_line_w = lines
            .iter()
            .map(|l| measure_text(l, 1).0)
            .fold(180.0_f32, f32::max);
        let box_w = (max_line_w + 54.0).min((self.globe_rect.w - 32.0).max(240.0));
        let box_h = (lines.len().max(1) as f32) * (LINE_HEIGHT as f32) + 16.0;
        let x = self.globe_rect.center().x - box_w * 0.5;
        let y = if self.leap_open {
            158.0 + (self.leap_results.len().min(6) as f32) * 24.0
        } else {
            64.0
        };
        let rect = RectF::from_xywh(x, y, box_w, box_h);
        let border = if self.toast_is_warning {
            pal.alert_rust
        } else {
            pal.safe_pine
        };
        fill_rect(pm, rect, pal.panel_bg.with_alpha(244));
        stroke_rect(pm, rect, 1.5, border);
        for (i, line) in lines.iter().enumerate() {
            draw_text(
                pm,
                (x + 12.0) as i32,
                (y + 8.0 + (i as f32) * (LINE_HEIGHT as f32)) as i32,
                line,
                1,
                pal.ink_primary,
                i == 0,
            );
        }
        draw_button(
            pm,
            self,
            RectF::from_xywh(x + box_w - 28.0, y + 6.0, 22.0, 18.0),
            "X",
            HitAction::DismissToast,
            false,
            pal,
        );
        push_dirty(dirty_out, DirtyRect::from_rectf(rect.expand(6.0), w, h));
    }
}
