//! 3-Way Decision Desk, Interactive What-If Sliders, 1-Click Source Receipt,
//! WHO 3-Check gate, and Slide-to-Confirm (`0..=1000` permille) with 5s Undo.
//!
//! Strictly jargon-free operator language across all UI strings.

use super::{
    draw_button, fill_rect, stroke_rect, wrap_text, CaelusApp, HitAction, HitRegion, LINE_HEIGHT,
};
use crate::glyph_atlas::draw_text;
use crate::theme::{Palette, RectF};
use caelus_core::domain::Locale;
use caelus_core::i18n_seven::{wave1_phrase, Wave1Phrase};
use caelus_core::vessel_compliance::DecisionDeskView;
use caelus_mcp::{
    dispatch_guarded_mcp_call, evaluate_mutation_gate, load_production_connectors,
    LazyMcpToolRegistry, SlideConfirmApproval,
};
use std::time::{Duration, Instant};
use tiny_skia::PixmapMut;

const LINE_H: f32 = LINE_HEIGHT as f32;

impl CaelusApp {
    pub(super) fn draw_decision_desk(
        &mut self,
        pm: &mut PixmapMut<'_>,
        desk: &DecisionDeskView,
        x0: f32,
        y_start: f32,
        max_w: f32,
        pal: &Palette,
    ) -> f32 {
        let mut y = y_start;
        let tr = self.locale == Locale::Tr;

        // 1) 3-Way Decision Desk header & selectable cards (Mevcut / Guvenli / En Karli)
        draw_text(
            pm,
            x0 as i32,
            y as i32,
            wave1_phrase(Wave1Phrase::DecisionDeskTitle, self.locale7),
            1,
            pal.brass_accent,
            true,
        );
        y += LINE_H + 3.0;

        for (idx, opt) in desk.options.iter().enumerate() {
            let selected = self.selected_decision_idx == idx;
            let card_h = 54.0;
            let card_rect = RectF::from_xywh(x0, y, max_w, card_h);
            let bg = if selected {
                pal.brass_accent.with_alpha(44)
            } else {
                pal.canvas_bg
            };
            let border = if selected {
                pal.brass_accent
            } else if opt.safe_gate_ready {
                pal.panel_border
            } else {
                pal.alert_rust
            };
            fill_rect(pm, card_rect, bg);
            stroke_rect(pm, card_rect, if selected { 1.6 } else { 1.0 }, border);

            let badge_col = if opt.safe_gate_ready {
                pal.safe_pine
            } else {
                pal.alert_rust
            };
            draw_text(
                pm,
                (x0 + 6.0) as i32,
                (y + 4.0) as i32,
                &opt.title,
                1,
                if selected { pal.ink_primary } else { badge_col },
                true,
            );
            let line1 = opt.bullets.first().map(String::as_str).unwrap_or_default();
            let line2 = opt.bullets.get(1).map(String::as_str).unwrap_or_default();
            draw_text(
                pm,
                (x0 + 6.0) as i32,
                (y + 19.0) as i32,
                line1,
                1,
                pal.ink_primary,
                false,
            );
            draw_text(
                pm,
                (x0 + 6.0) as i32,
                (y + 34.0) as i32,
                line2,
                1,
                pal.ink_muted,
                false,
            );

            self.hits.push(HitRegion {
                rect: card_rect,
                action: HitAction::SelectDecisionOption(idx),
            });
            y += card_h + 5.0;
        }

        // 2) 3 Interactive What-If Sliders
        let reset_w = 56.0;
        draw_text(
            pm,
            x0 as i32,
            (y + 3.0) as i32,
            wave1_phrase(Wave1Phrase::WhatIfSlidersTitle, self.locale7),
            1,
            pal.brass_accent,
            true,
        );
        draw_button(
            pm,
            self,
            RectF::from_xywh(x0 + max_w - reset_w, y, reset_w, 18.0),
            if tr { "Sifirla" } else { "Reset" },
            HitAction::ResetWhatIf,
            false,
            pal,
        );
        y += 22.0;

        let slider_specs: [(&str, f64, f64, f64, &str); 3] = [
            (
                if tr { "Yakit Fiyati" } else { "Bunker" },
                self.what_if.bunker_delta_usd_mt,
                -150.0,
                250.0,
                "$",
            ),
            (
                if tr { "Dalga Artisi" } else { "Swell" },
                self.what_if.swell_delta_m,
                0.0,
                4.0,
                "m",
            ),
            (
                if tr { "Hiz Ayari" } else { "Speed" },
                self.what_if.speed_delta_kn,
                -3.5,
                3.5,
                "kn",
            ),
        ];

        for (idx, (label, val, min_v, max_v, unit)) in slider_specs.into_iter().enumerate() {
            let txt = format!("{label}: {val:+.1} {unit}");
            draw_text(pm, x0 as i32, y as i32, &txt, 1, pal.ink_primary, false);
            let track = RectF::from_xywh(x0 + 132.0, y + 3.0, (max_w - 134.0).max(60.0), 10.0);
            self.slider_rects[idx] = track;
            fill_rect(pm, track, pal.canvas_bg);
            stroke_rect(pm, track, 1.0, pal.panel_border);

            let t = ((val - min_v) / (max_v - min_v)).clamp(0.0, 1.0) as f32;
            let fill_w = (track.w * t).max(3.0);
            fill_rect(
                pm,
                RectF::from_xywh(track.x, track.y, fill_w, track.h),
                pal.brass_accent.with_alpha(150),
            );
            let knob_x = track.x + t * (track.w - 6.0);
            fill_rect(
                pm,
                RectF::from_xywh(knob_x, track.y - 2.0, 6.0, track.h + 4.0),
                pal.brass_accent,
            );
            y += 18.0;
        }
        y += 3.0;

        // 3) 1-Click Source Receipt toggle + DCSA Port Call 2.0 JIT Berth Slot JSON export
        let half_w = (max_w - 6.0) * 0.5;
        draw_button(
            pm,
            self,
            RectF::from_xywh(x0, y, half_w, 22.0),
            wave1_phrase(Wave1Phrase::SourceReceiptButton, self.locale7),
            HitAction::ToggleReceipt,
            self.receipt_open,
            pal,
        );
        draw_button(
            pm,
            self,
            RectF::from_xywh(x0 + half_w + 6.0, y, half_w, 22.0),
            if tr {
                "Yanasim Plani JSON"
            } else {
                "Export Berth Slot"
            },
            HitAction::RunSlotNashDcsa,
            false,
            pal,
        );
        y += 26.0;

        if self.receipt_open {
            let receipt_box = RectF::from_xywh(x0, y, max_w, 56.0);
            fill_rect(pm, receipt_box, pal.canvas_bg);
            stroke_rect(pm, receipt_box, 1.0, pal.brass_accent.with_alpha(160));
            let r1 = format!(
                "{} | {}",
                desk.receipt.record_ref, desk.receipt.voucher_hash_short
            );
            let r2 = desk.receipt.source_label.as_str();
            let r3 = format!(
                "{} | {}",
                desk.receipt.blue_card_summary, desk.receipt.psc_summary
            );
            draw_text(
                pm,
                (x0 + 6.0) as i32,
                (y + 4.0) as i32,
                &r1,
                1,
                pal.brass_accent,
                true,
            );
            draw_text(
                pm,
                (x0 + 6.0) as i32,
                (y + 19.0) as i32,
                r2,
                1,
                pal.ink_primary,
                false,
            );
            draw_text(
                pm,
                (x0 + 6.0) as i32,
                (y + 34.0) as i32,
                &r3,
                1,
                pal.safe_pine,
                false,
            );
            y += 61.0;
        }

        // 4) WHO 3-Check toggles + Pre-Mortem note
        let checks = [
            desk.who.q1_who_executes.as_str(),
            desk.who.q2_who_affected.as_str(),
            desk.who.q3_who_signs.as_str(),
        ];
        for (idx, qtext) in checks.into_iter().enumerate() {
            let checked = self.who_checks[idx];
            let mark = if checked { "[OK]" } else { "[  ]" };
            let btn_rect = RectF::from_xywh(x0, y, max_w, 19.0);
            fill_rect(
                pm,
                btn_rect,
                if checked {
                    pal.safe_pine.with_alpha(36)
                } else {
                    pal.canvas_bg
                },
            );
            stroke_rect(
                pm,
                btn_rect,
                1.0,
                if checked {
                    pal.safe_pine
                } else {
                    pal.panel_border
                },
            );
            let compact = format!("{mark} {qtext}");
            draw_text(
                pm,
                (x0 + 5.0) as i32,
                (y + 2.0) as i32,
                &compact,
                1,
                pal.ink_primary,
                checked,
            );
            self.hits.push(HitRegion {
                rect: btn_rect,
                action: HitAction::ToggleWhoCheck(idx),
            });
            y += 22.0;
        }

        let pm_wrapped = wrap_text(&desk.who.pre_mortem_note, 42);
        let pm_lines = pm_wrapped.lines().count().max(1) as f32;
        draw_text(
            pm,
            x0 as i32,
            y as i32,
            &pm_wrapped,
            1,
            if desk.who.readiness_ok {
                pal.ink_primary.with_alpha(190)
            } else {
                pal.alert_rust
            },
            false,
        );
        y += pm_lines * (LINE_H - 1.0) + 5.0;

        // 5) Slide-to-Confirm track (0..=1000 permille)
        let slide_rect = RectF::from_xywh(x0, y, max_w, 26.0);
        self.slide_confirm_rect = slide_rect;
        fill_rect(pm, slide_rect, pal.canvas_bg);
        let all_checked = self.who_checks == [true, true, true];
        let track_border = if all_checked || self.rehearsal_mode {
            pal.safe_pine
        } else {
            pal.brass_accent
        };
        stroke_rect(pm, slide_rect, 1.3, track_border);

        let frac = (f32::from(self.slide_confirm_permille) / 1000.0).clamp(0.0, 1.0);
        if frac > 0.01 {
            fill_rect(
                pm,
                RectF::from_xywh(
                    slide_rect.x + 1.0,
                    slide_rect.y + 1.0,
                    (slide_rect.w - 2.0) * frac,
                    slide_rect.h - 2.0,
                ),
                pal.safe_pine.with_alpha(95),
            );
        }
        let thumb_w = 24.0;
        let thumb_x = slide_rect.x + 2.0 + frac * (slide_rect.w - thumb_w - 4.0).max(0.0);
        let thumb = RectF::from_xywh(thumb_x, slide_rect.y + 2.0, thumb_w, slide_rect.h - 4.0);
        fill_rect(
            pm,
            thumb,
            if self.rehearsal_mode {
                pal.brass_accent
            } else {
                pal.safe_pine
            },
        );
        draw_text(
            pm,
            (thumb.x + 6.0) as i32,
            (thumb.y + 4.0) as i32,
            ">>",
            1,
            pal.canvas_bg,
            true,
        );
        draw_text(
            pm,
            (slide_rect.x + thumb_w + 10.0) as i32,
            (slide_rect.y + 6.0) as i32,
            wave1_phrase(Wave1Phrase::SlideToConfirmPrompt, self.locale7),
            1,
            pal.ink_primary,
            true,
        );
        y += 30.0;

        if !self.commit_status.is_empty() {
            let cs_wrapped = wrap_text(&self.commit_status, 40);
            let lines = cs_wrapped.lines().count().max(1) as f32;
            draw_text(
                pm,
                x0 as i32,
                y as i32,
                &cs_wrapped,
                1,
                pal.brass_accent,
                true,
            );
            y += lines * LINE_H + 3.0;
        }

        y
    }

    pub(super) fn handle_whatif_slider_drag(&mut self, idx: usize, x: f32) {
        if idx >= self.slider_rects.len() {
            return;
        }
        let r = self.slider_rects[idx];
        if r.w <= 1.0 {
            return;
        }
        let t = ((x - r.x) / r.w).clamp(0.0, 1.0) as f64;
        match idx {
            0 => self.what_if.bunker_delta_usd_mt = (-150.0 + t * 400.0).round(),
            1 => self.what_if.swell_delta_m = ((t * 4.0) * 10.0).round() / 10.0,
            2 => self.what_if.speed_delta_kn = (((-3.5 + t * 7.0) * 10.0).round()) / 10.0,
            _ => {}
        }
        self.needs_redraw = true;
    }

    pub(super) fn handle_slide_confirm_drag(&mut self, x: f32) {
        let r = self.slide_confirm_rect;
        if r.w <= 1.0 {
            return;
        }
        let frac = ((x - r.x) / r.w).clamp(0.0, 1.0);
        let permille = (frac * 1000.0).round() as u16;
        self.slide_confirm_permille = permille;
        if permille >= 980 {
            self.slide_confirm_permille = 1000;
            self.commit_slide_action();
        } else {
            self.needs_redraw = true;
        }
    }

    pub(crate) fn commit_slide_action(&mut self) {
        let approval = SlideConfirmApproval {
            slide_permille: 1000,
            who_three_checked: self.who_checks == [true, true, true],
            rehearsal_mode: self.rehearsal_mode,
        };
        let ts = self.snapshot.generation.max(1) * 60;

        if approval.rehearsal_mode {
            let entry = self.mcp_audit.append(
                ts,
                "port-erp-tos",
                "berth_slots:read",
                false,
                true,
                true,
                "rehearsal",
            );
            let short_hex: String = entry.entry_hash_hex.chars().take(8).collect();
            self.commit_status = if self.locale == Locale::Tr {
                format!("Prova kaydedildi #{short_hex} | Dis islem durduruldu")
            } else {
                format!("Rehearsal logged #{short_hex} | No live dispatch")
            };
        } else if !approval.who_three_checked {
            let _ = self.mcp_audit.append(
                ts,
                "port-erp-tos",
                "tariff_envelope:simulate",
                true,
                false,
                false,
                "who_unchecked",
            );
            self.commit_status = if self.locale == Locale::Tr {
                "Once 3 kontrol maddesini isaretleyin".to_string()
            } else {
                "Complete all 3 checks before sliding".to_string()
            };
        } else {
            self.prev_params_for_undo = Some(self.current_params());
            let desk = self.snapshot.decision_desk(self.what_if, self.locale7);
            if let Some(opt) = desk.options.get(self.selected_decision_idx.min(2)) {
                self.speed_knots = opt.target_speed_kn.clamp(8.0, 22.0);
            }
            self.submit_params_if_changed();

            let specs = load_production_connectors(None);
            let registry = LazyMcpToolRegistry::from_connectors_lazy(&specs);
            let _tos_tool = registry.materialize_tool_on_demand("port-erp-tos");

            let read_gate = evaluate_mutation_gate(
                false,
                self.glass_stage,
                self.shisa_kanko_signed,
                self.snapshot.cbf_clamped,
                self.snapshot.raim_spoofed,
            );
            let _ = dispatch_guarded_mcp_call(
                "nmea2000-ais-vhf",
                "nmea:read",
                self.snapshot.generation as i64,
                read_gate,
            );

            let write_gate = evaluate_mutation_gate(
                true,
                self.glass_stage,
                self.shisa_kanko_signed,
                self.snapshot.cbf_clamped,
                self.snapshot.raim_spoofed,
            );
            if write_gate.allowed {
                let _ = dispatch_guarded_mcp_call(
                    "port-erp-tos",
                    "tariff_envelope:simulate",
                    self.snapshot.generation as i64,
                    write_gate.clone(),
                );
            }
            let entry = self.mcp_audit.append(
                ts,
                "port-erp-tos",
                "tariff_envelope:simulate",
                true,
                false,
                write_gate.allowed,
                if write_gate.allowed {
                    "slide_commit"
                } else {
                    "local_plan_applied"
                },
            );
            self.undo_deadline = Some(Instant::now() + Duration::from_secs(5));
            let short_hex: String = entry.entry_hash_hex.chars().take(10).collect();
            self.commit_status = if self.locale == Locale::Tr {
                format!("Plan uygulandi #{short_hex} | 5s Geri Al (Alt+Z)")
            } else {
                format!("Plan applied #{short_hex} | 5s Undo (Alt+Z)")
            };
        }

        self.slide_confirm_permille = 0;
        self.slide_confirm_dragging = false;
        self.needs_redraw = true;
    }
}
