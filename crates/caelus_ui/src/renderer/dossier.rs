//! Right-hand Dossier Worksheet Panels (Lenses 02 Commercial/Decision Desk,
//! 03 Port/Hub & Zero-Form Ledger, 04 Compliance, 60s Handover & 7-Lang Captain Brief).

use super::{
    draw_button, fill_rect, stroke_rect, wrap_text, CaelusApp, FocusField, HitAction,
    BOTTOM_BAR_HEIGHT, LINE_HEIGHT, WORKSHEET_WIDTH,
};
use crate::glyph_atlas::draw_text;
use crate::on_demand_workers::OnDemandWorkerKind;
use crate::theme::{Palette, RectF};
use caelus_atlas::alphaearth_coastal::{
    evaluate_port_coastal_change_default, format_coastal_change_summary,
};
use caelus_core::domain::{haversine_distance_nm_km, CorridorKind, FaaLens, Locale, AEGEAN_PORTS};
use caelus_core::i18n_seven::{wave1_phrase, GlassWallStage, Wave1Phrase};
use caelus_core::vessel_compliance::{
    format_captain_agent_briefing, DecisionDeskView, PscPriorityTier,
};
use caelus_mcp::generate_proof_to_prose_60s;
use tiny_skia::PixmapMut;

const LINE_H: f32 = LINE_HEIGHT as f32;

impl CaelusApp {
    pub(super) fn draw_dossier_panel(
        &mut self,
        pm: &mut PixmapMut<'_>,
        desk: &DecisionDeskView,
        w: u32,
        h: u32,
        pal: &Palette,
    ) -> RectF {
        let panel_h = (h as f32 - BOTTOM_BAR_HEIGHT).max(200.0);
        let ws = RectF::from_xywh(
            (w as f32 - WORKSHEET_WIDTH).max(0.0),
            0.0,
            WORKSHEET_WIDTH,
            panel_h,
        );
        fill_rect(pm, ws, pal.panel_bg);
        stroke_rect(pm, ws, 1.4, pal.panel_border);

        let tr = self.locale == Locale::Tr;
        let x0 = ws.x + 12.0;
        let max_w = ws.w - 24.0;
        let mut y = 12.0;

        // Top lens header + Close [1]
        draw_text(
            pm,
            x0 as i32,
            y as i32,
            self.lens.label(self.locale),
            1,
            pal.brass_accent,
            true,
        );
        let close_w = 54.0;
        draw_button(
            pm,
            self,
            RectF::from_xywh(x0 + max_w - close_w, y - 2.0, close_w, 20.0),
            if tr { "Kapat" } else { "Close" },
            HitAction::SelectLens(FaaLens::Globe01),
            false,
            pal,
        );
        y += 24.0;

        let advisor_reserve = 74.0;
        let max_body_y = (ws.y + ws.h - advisor_reserve).max(160.0);

        match self.lens {
            FaaLens::Globe01 => {}
            FaaLens::DealFeasibility02 => {
                // Corridor toggle pills
                let c_w = (max_w - 6.0) * 0.5;
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0, y, c_w, 20.0),
                    "SEF -> SMI",
                    HitAction::SelectCorridor(CorridorKind::SeferihisarSamos),
                    self.corridor == CorridorKind::SeferihisarSamos,
                    pal,
                );
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0 + c_w + 6.0, y, c_w, 20.0),
                    "IZM -> SMI",
                    HitAction::SelectCorridor(CorridorKind::IzmirSamos),
                    self.corridor == CorridorKind::IzmirSamos,
                    pal,
                );
                y += 25.0;

                // Compact commercial feasibility strip
                let feas = *self.feasibility();
                let feas_line = if tr {
                    format!(
                        "Tarife {:.1}-{:.1} EUR (tavan {:.0}) | Geri Odeme {} ay",
                        feas.fare_min_eur,
                        feas.fare_max_eur,
                        feas.anti_gouging_ceiling_eur,
                        feas.payback_months
                    )
                } else {
                    format!(
                        "Fare {:.1}-{:.1} EUR (cap {:.0}) | Payback {} mo",
                        feas.fare_min_eur,
                        feas.fare_max_eur,
                        feas.anti_gouging_ceiling_eur,
                        feas.payback_months
                    )
                };
                draw_text(
                    pm,
                    x0 as i32,
                    y as i32,
                    &feas_line,
                    1,
                    pal.ink_primary,
                    false,
                );
                y += LINE_H + 3.0;

                // Compact CAPEX & savings micro-adjusters (4 tiny buttons in 1 row)
                let q_w = (max_w - 12.0) * 0.25;
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0, y, q_w, 18.0),
                    &format!("Yat-{}k", self.outlay_keur),
                    HitAction::AdjustOutlay(-20),
                    false,
                    pal,
                );
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0 + q_w + 4.0, y, q_w, 18.0),
                    "Yat +20k",
                    HitAction::AdjustOutlay(20),
                    false,
                    pal,
                );
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0 + (q_w + 4.0) * 2.0, y, q_w, 18.0),
                    &format!("Tas-{}k", self.monthly_savings_keur),
                    HitAction::AdjustSavings(-2),
                    false,
                    pal,
                );
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0 + (q_w + 4.0) * 3.0, y, q_w, 18.0),
                    "Tas +2k",
                    HitAction::AdjustSavings(2),
                    false,
                    pal,
                );
                y += 22.0;

                // Full interactive 3-Way Decision Desk + Sliders + Receipt + WHO + Slide-to-Confirm
                y = self.draw_decision_desk(pm, desk, x0, y, max_w, pal);

                // A/B Compare & Pin Dossier buttons
                if y + 26.0 < max_body_y {
                    let half_w = (max_w - 6.0) * 0.5;
                    draw_button(
                        pm,
                        self,
                        RectF::from_xywh(x0, y, half_w, 22.0),
                        if tr {
                            "Karsilastir A/B [A]"
                        } else {
                            "Compare A/B [A]"
                        },
                        HitAction::ToggleXtdbCompare,
                        self.xtdb_compare_active,
                        pal,
                    );
                    draw_button(
                        pm,
                        self,
                        RectF::from_xywh(x0 + half_w + 6.0, y, half_w, 22.0),
                        &format!(
                            "{} ({}) [P]",
                            if tr { "Sabitle" } else { "Pin" },
                            self.pinned_dossiers.len()
                        ),
                        HitAction::PinDossier,
                        !self.pinned_dossiers.is_empty(),
                        pal,
                    );
                    y += 28.0;
                }
            }
            FaaLens::PortHub03 => {
                let rs = &AEGEAN_PORTS[self.route_start_idx];
                let re = &AEGEAN_PORTS[self.route_end_idx];
                let (dist_nm, dist_km) =
                    haversine_distance_nm_km(rs.lat_deg, rs.lon_deg, re.lat_deg, re.lon_deg);
                let route_line = format!(
                    "{} -> {}: {:.1} nm ({:.1} km)",
                    rs.unlocode, re.unlocode, dist_nm, dist_km
                );
                draw_text(pm, x0 as i32, y as i32, &route_line, 1, pal.safe_pine, true);
                y += LINE_H + 3.0;

                // AlphaEarth 10m coastal structure embedding summary (zero-jargon)
                let coastal = evaluate_port_coastal_change_default(re.unlocode, re.name);
                let coastal_line =
                    wrap_text(&format_coastal_change_summary(&coastal, self.locale), 44);
                draw_text(
                    pm,
                    x0 as i32,
                    y as i32,
                    &coastal_line,
                    1,
                    pal.ink_primary,
                    false,
                );
                y += LINE_H * 2.0 + 3.0;

                // Speed & berth controls
                let q_w = (max_w - 18.0) / 4.0;
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0, y, q_w, 22.0),
                    "Hiz -",
                    HitAction::AdjustSpeed(-1.0),
                    false,
                    pal,
                );
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0 + q_w + 6.0, y, q_w, 22.0),
                    &format!("Hiz {:.0} +", self.speed_knots),
                    HitAction::AdjustSpeed(1.0),
                    false,
                    pal,
                );
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0 + (q_w + 6.0) * 2.0, y, q_w, 22.0),
                    "Iskele B [B]",
                    HitAction::TogglePierB,
                    self.backup_pier_b,
                    pal,
                );
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0 + (q_w + 6.0) * 3.0, y, q_w, 22.0),
                    if tr { "Firtina [X]" } else { "Storm [X]" },
                    HitAction::ToggleStormDrill,
                    self.storm_drill,
                    pal,
                );
                y += 26.0;

                let hub = *self.hub_eval();
                let hub_lines = if tr {
                    format!(
                        "Yanasim gecikmesi: {} dk | Omurga alti: {} cm\nDenge GM: {} cm | Dalga: {} cm | EU Yolcu Hakki: {} EUR",
                        hub.delay_minutes,
                        hub.ukc_margin_cm,
                        hub.baplie_gm_cm,
                        hub.wave_exposure_cm,
                        hub.eu1177_hotel_cap_eur
                    )
                } else {
                    format!(
                        "Berth delay: {} min | UKC margin: {} cm\nStability GM: {} cm | Wave: {} cm | EU 1177 cap: {} EUR",
                        hub.delay_minutes,
                        hub.ukc_margin_cm,
                        hub.baplie_gm_cm,
                        hub.wave_exposure_cm,
                        hub.eu1177_hotel_cap_eur
                    )
                };
                draw_text(
                    pm,
                    x0 as i32,
                    y as i32,
                    &hub_lines,
                    1,
                    pal.ink_primary,
                    false,
                );
                y += LINE_H * 2.0 + 6.0;

                // Terminal Flow Queue Simulator (<1 ms discrete-event simulation)
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0, y, q_w, 20.0),
                    if tr { "Yolcu -50" } else { "Pax -50" },
                    HitAction::AdjustHubPax(-50),
                    false,
                    pal,
                );
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0 + q_w + 6.0, y, q_w, 20.0),
                    if tr { "Yolcu +50" } else { "Pax +50" },
                    HitAction::AdjustHubPax(50),
                    false,
                    pal,
                );
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0 + (q_w + 6.0) * 2.0, y, q_w, 20.0),
                    &format!("Kiosk {}", self.hub_sim_cfg.biometric_kiosks),
                    HitAction::AdjustHubKiosks(1),
                    self.hub_sim_cfg.biometric_kiosks > 6,
                    pal,
                );
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0 + (q_w + 6.0) * 3.0, y, q_w, 20.0),
                    if tr { "Hizli Gecis" } else { "Fast Lane" },
                    HitAction::ToggleHubDtc,
                    self.hub_sim_cfg.dtc_fast_lane_share > 0.45,
                    pal,
                );
                y += 24.0;
                let sim = &self.last_hub_sim;
                let sim_lines = if tr {
                    format!(
                        "Terminal Akis ({} yolcu): Ort {:.1} dk | En yuksek %.5 {:.1} dk\nIskele cikisi {:.1} dk | Max kuyruk {} kisi ({} us)",
                        sim.passengers_simulated,
                        sim.p50_wait_min,
                        sim.p95_wait_min,
                        sim.gangway_clearance_min,
                        sim.peak_queue_depth,
                        sim.elapsed_us
                    )
                } else {
                    format!(
                        "Terminal Flow ({} pax): P50 {:.1} m | P95 {:.1} m\nGangway {:.1} m | Peak queue {} ({} us)",
                        sim.passengers_simulated,
                        sim.p50_wait_min,
                        sim.p95_wait_min,
                        sim.gangway_clearance_min,
                        sim.peak_queue_depth,
                        sim.elapsed_us
                    )
                };
                draw_text(
                    pm,
                    x0 as i32,
                    y as i32,
                    &sim_lines,
                    1,
                    pal.brass_accent,
                    false,
                );
                y += LINE_H * 2.0 + 6.0;

                // Ledger + Carbon balance card
                let leg = self.snapshot.ledger;
                let comp = self.snapshot.compliance;
                let ledger_box = RectF::from_xywh(x0, y, max_w, 56.0);
                fill_rect(pm, ledger_box, pal.canvas_bg);
                stroke_rect(pm, ledger_box, 1.0, pal.panel_border);
                let net_usd = leg.net_voyage_result_cents / 100;
                let l1 = if tr {
                    format!(
                        "Sefer Muhasebe ({} kayit): Net {:+} EUR | Zincir {}",
                        leg.entry_count,
                        net_usd,
                        if leg.chain_valid { "Gecerli" } else { "Hata" }
                    )
                } else {
                    format!(
                        "Voyage Ledger ({} entries): Net {:+} EUR | Chain {}",
                        leg.entry_count,
                        net_usd,
                        if leg.chain_valid { "Valid" } else { "Alert" }
                    )
                };
                let l2 = format!(
                    "TCE {:.0} USD/g | ETS {:.0} EUR | FuelEU {:+.0} EUR",
                    comp.voyage_tce_usd_day, comp.eu_ets_cost_eur, comp.fueleu_balance_eur
                );
                draw_text(
                    pm,
                    (x0 + 6.0) as i32,
                    (y + 6.0) as i32,
                    &l1,
                    1,
                    pal.brass_accent,
                    true,
                );
                draw_text(
                    pm,
                    (x0 + 6.0) as i32,
                    (y + 26.0) as i32,
                    &l2,
                    1,
                    pal.ink_primary,
                    false,
                );
                y += 64.0;

                // Zero-Form ingested document card
                let doc_box = RectF::from_xywh(x0, y, max_w, 64.0);
                fill_rect(pm, doc_box, pal.canvas_bg);
                stroke_rect(pm, doc_box, 1.0, pal.brass_accent.with_alpha(150));
                let doc_title = wave1_phrase(Wave1Phrase::ZeroFormIngestPrompt, self.locale7);
                let doc_body = self
                    .last_doc_ingest
                    .as_ref()
                    .map(|d| wrap_text(&d.plain_summary, 40))
                    .unwrap_or_else(|| {
                        if tr {
                            "Otomatik belge ayristirma hazir (/ ile yapistirin veya dosya birakin)"
                                .to_string()
                        } else {
                            "Ready for pasted manifest, charterparty or log via /".to_string()
                        }
                    });
                draw_text(
                    pm,
                    (x0 + 6.0) as i32,
                    (y + 5.0) as i32,
                    doc_title,
                    1,
                    pal.brass_accent,
                    true,
                );
                draw_text(
                    pm,
                    (x0 + 6.0) as i32,
                    (y + 22.0) as i32,
                    &doc_body,
                    1,
                    pal.ink_primary,
                    false,
                );
                y += 72.0;

                // Spatial map pin action
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0, y, max_w, 24.0),
                    &format!(
                        "{} ({})",
                        wave1_phrase(Wave1Phrase::SpatialPinPrompt, self.locale7),
                        self.spatial_pins.len()
                    ),
                    HitAction::DropSpatialPin,
                    !self.spatial_pins.is_empty(),
                    pal,
                );
                y += 30.0;
            }
            FaaLens::SentinelCrisis04 => {
                let comp = self.snapshot.compliance;
                let psc_label = match (comp.psc_tier, tr) {
                    (PscPriorityTier::LowRisk, true) => "Dusuk Risk",
                    (PscPriorityTier::StandardPriorityII, true) => "Standart Oncelik",
                    (PscPriorityTier::HighPriorityI, true) => "Yuksek Oncelik",
                    (PscPriorityTier::LowRisk, false) => "Low Risk",
                    (PscPriorityTier::StandardPriorityII, false) => "Standard Priority",
                    (PscPriorityTier::HighPriorityI, false) => "High Priority",
                };

                // Maritime Compliance Card (12 IACS + 12 IG P&I + Feb 20 Blue Cards + FuelEU WtW)
                let comp_box = RectF::from_xywh(x0, y, max_w, 86.0);
                fill_rect(pm, comp_box, pal.canvas_bg);
                stroke_rect(
                    pm,
                    comp_box,
                    1.2,
                    if comp.feb20_urgent && !comp.blue_cards.mandatory_satisfied() {
                        pal.alert_rust
                    } else {
                        pal.safe_pine
                    },
                );
                let c1 = format!("Klas: {}", comp.iacs.full_name());
                let c2 = format!("P&I: {}", comp.ig_pi.label());
                let c3 = if tr {
                    format!(
                        "Mavi Kartlar: {}/4 | 20 Subat Yenileme: {} gun",
                        comp.blue_cards.valid_count(),
                        comp.days_to_feb20
                    )
                } else {
                    format!(
                        "Blue Cards: {}/4 | Feb 20 Renewal: {} days",
                        comp.blue_cards.valid_count(),
                        comp.days_to_feb20
                    )
                };
                let c4 = if tr {
                    format!(
                        "Liman Denetim Skoru: {} ({psc_label}) | WtW {:.1} gCO2/MJ",
                        comp.psc_risk_score, comp.wtw_intensity_gco2_mj
                    )
                } else {
                    format!(
                        "PSC Risk Score: {} ({psc_label}) | WtW {:.1} gCO2/MJ",
                        comp.psc_risk_score, comp.wtw_intensity_gco2_mj
                    )
                };
                draw_text(
                    pm,
                    (x0 + 6.0) as i32,
                    (y + 5.0) as i32,
                    &c1,
                    1,
                    pal.brass_accent,
                    true,
                );
                draw_text(
                    pm,
                    (x0 + 6.0) as i32,
                    (y + 23.0) as i32,
                    &c2,
                    1,
                    pal.ink_primary,
                    false,
                );
                draw_text(
                    pm,
                    (x0 + 6.0) as i32,
                    (y + 41.0) as i32,
                    &c3,
                    1,
                    if comp.feb20_urgent {
                        pal.brass_accent
                    } else {
                        pal.safe_pine
                    },
                    true,
                );
                draw_text(
                    pm,
                    (x0 + 6.0) as i32,
                    (y + 59.0) as i32,
                    &c4,
                    1,
                    pal.ink_primary,
                    false,
                );
                y += 92.0;

                // Permission Stage & Captain Sign-off (zero jargon)
                let stage_w = max_w - 64.0;
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0, y, stage_w, 22.0),
                    &format!("Asama: {}", self.glass_stage.label(self.locale7)),
                    HitAction::PromoteGlassWall,
                    self.glass_stage == GlassWallStage::FieldMission,
                    pal,
                );
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0 + stage_w + 4.0, y, 60.0, 22.0),
                    if self.shisa_kanko_signed {
                        "Onay [OK]"
                    } else {
                        "Onay [K]"
                    },
                    HitAction::ToggleShisaSign,
                    self.shisa_kanko_signed,
                    pal,
                );
                y += 28.0;

                // Weather Shelter Diversion & Port Clearance Compliance Export
                let half_w = (max_w - 6.0) * 0.5;
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0, y, half_w, 22.0),
                    if tr {
                        "Siginma Limani"
                    } else {
                        "Divert Shelter"
                    },
                    HitAction::TriggerDivertShelter,
                    false,
                    pal,
                );
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0 + half_w + 6.0, y, half_w, 22.0),
                    if tr {
                        "Bildirim JSON"
                    } else {
                        "Clearance JSON"
                    },
                    HitAction::ExportComplianceMswJson,
                    false,
                    pal,
                );
                y += 26.0;

                // 60-Second Shift Handover [H] & 7-Language Captain/Agent Brief [C]
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0, y, half_w, 22.0),
                    wave1_phrase(Wave1Phrase::ShiftHandoverButton, self.locale7),
                    HitAction::ToggleHandover,
                    self.handover_open,
                    pal,
                );
                draw_button(
                    pm,
                    self,
                    RectF::from_xywh(x0 + half_w + 6.0, y, half_w, 22.0),
                    wave1_phrase(Wave1Phrase::CaptainBriefButton, self.locale7),
                    HitAction::ToggleCaptainBrief,
                    self.captain_brief_open,
                    pal,
                );
                y += 27.0;

                if self.handover_open && y + 70.0 < max_body_y {
                    let brief = generate_proof_to_prose_60s(
                        &self.snapshot,
                        self.locale7,
                        self.pinned_dossiers.len(),
                        self.shisa_kanko_signed,
                        self.glass_stage,
                    );
                    let wrapped = wrap_text(&brief.prose_60s, 42);
                    let h_box = RectF::from_xywh(x0, y, max_w, 72.0);
                    fill_rect(pm, h_box, pal.canvas_bg);
                    stroke_rect(pm, h_box, 1.0, pal.brass_accent.with_alpha(150));
                    draw_text(
                        pm,
                        (x0 + 6.0) as i32,
                        (y + 5.0) as i32,
                        &wrapped,
                        1,
                        pal.ink_primary,
                        false,
                    );
                    y += 77.0;
                }

                if self.captain_brief_open && y + 76.0 < max_body_y {
                    let re = &AEGEAN_PORTS[self.route_end_idx];
                    let msg = format_captain_agent_briefing(
                        "M/V EGE STAR",
                        re.name,
                        desk,
                        &self.snapshot.compliance,
                        self.locale7,
                    );
                    let wrapped = wrap_text(&msg, 42);
                    let c_box = RectF::from_xywh(x0, y, max_w, 78.0);
                    fill_rect(pm, c_box, pal.canvas_bg);
                    stroke_rect(pm, c_box, 1.0, pal.safe_pine);
                    draw_text(
                        pm,
                        (x0 + 6.0) as i32,
                        (y + 5.0) as i32,
                        &wrapped,
                        1,
                        pal.ink_primary,
                        false,
                    );
                    y += 83.0;
                }

                // 4 On-Demand Operator Modules (zero-jargon names & statuses)
                for kind in OnDemandWorkerKind::ALL {
                    if y + 24.0 > max_body_y {
                        break;
                    }
                    let running = self.workers.is_running(kind);
                    let status_txt = if running {
                        if tr {
                            "Aktif"
                        } else {
                            "Active"
                        }
                    } else if tr {
                        "Hazir"
                    } else {
                        "Standby"
                    };
                    let label = format!("{}: {}", kind.label(self.locale), status_txt);
                    draw_button(
                        pm,
                        self,
                        RectF::from_xywh(x0, y, max_w, 20.0),
                        &label,
                        HitAction::ToggleWorker(kind),
                        running,
                        pal,
                    );
                    y += 23.0;
                }
            }
        }

        // Bottom Deterministic Operations Advisor input + reply box
        let adv_y = (ws.y + ws.h - advisor_reserve + 4.0).max(y + 4.0);
        if adv_y + 60.0 <= ws.y + ws.h {
            let adv_box = RectF::from_xywh(x0, adv_y, max_w, 62.0);
            fill_rect(pm, adv_box, pal.canvas_bg);
            stroke_rect(
                pm,
                adv_box,
                1.2,
                if self.focus_field == FocusField::Briefing {
                    pal.brass_accent
                } else {
                    pal.panel_border
                },
            );
            let prompt_line = format!(
                "{}: {}_",
                if tr { "Danisman" } else { "Advisor" },
                self.briefing_query
            );
            draw_text(
                pm,
                (x0 + 6.0) as i32,
                (adv_y + 5.0) as i32,
                &prompt_line,
                1,
                pal.brass_accent,
                true,
            );
            let rep = wrap_text(&self.briefing_reply, 42);
            draw_text(
                pm,
                (x0 + 6.0) as i32,
                (adv_y + 22.0) as i32,
                &rep,
                1,
                pal.ink_primary,
                false,
            );
            self.hits.push(crate::renderer::HitRegion {
                rect: adv_box,
                action: HitAction::FocusBriefing,
            });
            draw_button(
                pm,
                self,
                RectF::from_xywh(x0 + max_w - 94.0, adv_y + 3.0, 44.0, 18.0),
                if tr { "Sor" } else { "Ask" },
                HitAction::SubmitBriefingQuery,
                false,
                pal,
            );
            draw_button(
                pm,
                self,
                RectF::from_xywh(x0 + max_w - 46.0, adv_y + 3.0, 44.0, 18.0),
                if tr { "Ses" } else { "Voice" },
                HitAction::RunVoiceBriefing,
                false,
                pal,
            );
        }

        ws
    }
}
