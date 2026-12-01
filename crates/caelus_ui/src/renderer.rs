//! Two-layer software renderer (`base_globe_cache` + `overlay` + `DirtyRect` compositing)
//! powered by `tiny-skia` for zero-WDDM memory (< 45 MiB, 0% idle GPU).
//!
//! Modularized into clean submodules:
//! - [`globe`]: cached base Earth sphere, solar terminator, coastlines & corridor arcs
//! - [`ghost_lens`]: live counterfactual `Ghost Delta Lens` & A/B delta preview
//! - [`decision_desk`]: 3-Way Decision Desk, What-If sliders, Source Receipt, WHO & Slide-to-Confirm
//! - [`dossier`]: right-hand Lenses 02/03/04, Compliance, 60s Handover & 7-lang Captain Brief
//! - [`overlay`]: dynamic ports/tracks/spatial pins, Airbus Dark Cockpit strip & bottom bar

mod decision_desk;
mod dossier;
mod ghost_lens;
mod globe;
mod overlay;

use crate::coastline::COASTLINE_POLYLINES;
use crate::glyph_atlas::{draw_text, measure_text, LINE_HEIGHT};
use crate::on_demand_workers::{OnDemandWorkerKind, OnDemandWorkerManager};
use crate::radial_menu::{resolve_radial_sector, RadialSector};
use crate::spatial_cull::{cull_entities_parallel, SpatialEntity};
use crate::symbols::{draw_caelus_emblem, SymbolAtlas};
use crate::theme::{Palette, Pos2f, RectF, RgbaColor, ThemeMode};
use crate::world_4d::{lat_lon_alt_to_vec3, Camera4D, Scene4DState, WorldStormCone3D};
use caelus_atlas::bitemporal_xtdb::BitemporalEventLog;
use caelus_atlas::fleet_schema::EpistemicStatus;
use caelus_atlas::{ensure_atlas_bootstrapped, LeapEntityKind, LivingAtlas};
use caelus_core::domain::{
    advisor_briefing, find_port_by_query, CorridorFeasibility, CorridorKind, DomainMode, FaaLens,
    Locale, PortHubEvaluation, XtdbClockParts, AEGEAN_PORTS,
};
use caelus_core::i18n_seven::{wave1_phrase, GlassWallStage, Locale7, Wave1Phrase};
use caelus_core::telemetry_parsers::{
    parse_aivdm_position, parse_nmea_rmc, parse_opensky_adsb, AdsbTrackFix, AisVesselFix,
    NmeaRmcFix,
};
use caelus_core::vessel_compliance::{
    ingest_raw_maritime_document, DocumentIngestResult, WhatIfSliders,
};
use caelus_core::worker::{CoreParams, CoreSnapshot, HeadlessCoreHandle, WakeupCallback};
use caelus_graph::{
    default_desk_snapshot_path, load_desk_snapshot, save_desk_snapshot, search_smdg_streaming,
    search_unlocode_streaming, PinnedDossier, XtdbDeskStateSnapshot,
};
use caelus_ingest::{
    compute_telemetry_health, default_cache_dir, default_ring_path,
    ensure_offline_ring_bootstrapped, format_utc_hm, load_cached_marine_wave_m,
    load_cached_swpc_kp, load_celestrak_elements, load_or_init_offline_ring,
    ArchivedIngestSnapshot, CelestrakElements, DeltaStreamEvent, FeedKind, TelemetryHealth,
};
use caelus_mcp::Blake3AuditLog;
use std::path::Path;
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};
use tiny_skia::{
    Color, FillRule, LineCap, LineJoin, Paint, PathBuilder, Pixmap, PixmapMut, Rect as SkiaRect,
    Stroke, Transform,
};

pub const BOTTOM_BAR_HEIGHT: f32 = 42.0;
pub const WORKSHEET_WIDTH: f32 = 342.0;
pub const LEAP_FLIGHT_DURATION_MS: f64 = 600.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DirtyRect {
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
}

impl DirtyRect {
    pub const EMPTY: Self = Self {
        x: 0,
        y: 0,
        w: 0,
        h: 0,
    };

    #[inline]
    pub fn full(w: u32, h: u32) -> Self {
        Self { x: 0, y: 0, w, h }
    }

    #[inline]
    pub fn is_empty(self) -> bool {
        self.w == 0 || self.h == 0
    }

    #[inline]
    pub fn pixel_count(self) -> u64 {
        (self.w as u64) * (self.h as u64)
    }

    pub fn from_rectf(r: RectF, max_w: u32, max_h: u32) -> Self {
        if r.w <= 0.0 || r.h <= 0.0 || max_w == 0 || max_h == 0 {
            return Self::EMPTY;
        }
        let x0 = (r.x.floor() as i32).clamp(0, max_w as i32) as u32;
        let y0 = (r.y.floor() as i32).clamp(0, max_h as i32) as u32;
        let x1 = ((r.x + r.w).ceil() as i32).clamp(0, max_w as i32) as u32;
        let y1 = ((r.y + r.h).ceil() as i32).clamp(0, max_h as i32) as u32;
        if x1 <= x0 || y1 <= y0 {
            Self::EMPTY
        } else {
            Self {
                x: x0,
                y: y0,
                w: x1 - x0,
                h: y1 - y0,
            }
        }
    }

    pub fn union(self, other: Self) -> Self {
        if self.is_empty() {
            return other;
        }
        if other.is_empty() {
            return self;
        }
        let x0 = self.x.min(other.x);
        let y0 = self.y.min(other.y);
        let x1 = (self.x + self.w).max(other.x + other.w);
        let y1 = (self.y + self.h).max(other.y + other.h);
        Self {
            x: x0,
            y: y0,
            w: x1 - x0,
            h: y1 - y0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MissionPreset {
    Bridge = 0,
    PortHub = 1,
    Feasibility = 2,
    CrisisRoom = 3,
}

impl MissionPreset {
    pub const ALL: [Self; 4] = [
        Self::Bridge,
        Self::PortHub,
        Self::Feasibility,
        Self::CrisisRoom,
    ];

    pub fn label(self, locale: Locale) -> &'static str {
        match (self, locale) {
            (Self::Bridge, Locale::Tr) => "P1 Kopru",
            (Self::Bridge, Locale::En) => "P1 Bridge",
            (Self::PortHub, Locale::Tr) => "P2 Liman",
            (Self::PortHub, Locale::En) => "P2 Hub",
            (Self::Feasibility, Locale::Tr) => "P3 Karar",
            (Self::Feasibility, Locale::En) => "P3 Desk",
            (Self::CrisisRoom, Locale::Tr) => "P4 Kriz",
            (Self::CrisisRoom, Locale::En) => "P4 Crisis",
        }
    }
}

#[derive(Debug, Clone)]
pub struct IngestedTelemetry {
    pub label: String,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub summary: String,
}

#[derive(Debug, Clone)]
pub struct SpatialPin {
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub label: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct BaseGlobeKey {
    width: u32,
    height: u32,
    yaw_milli: i64,
    pitch_milli: i64,
    zoom_milli: i64,
    theme: ThemeMode,
    worksheet_open: bool,
    route_start_idx: usize,
    route_end_idx: usize,
    solar_slot: u32,
}

#[derive(Debug, Clone)]
pub struct SelectedLivePin {
    pub code: String,
    pub label: String,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub alt_m: f64,
    pub speed_knots: f64,
    pub heading_deg: f64,
    pub source_name: String,
    pub observed_unix_s: u64,
    pub feed_kind: FeedKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FocusField {
    None,
    Leap,
    Briefing,
}

#[derive(Debug, Clone)]
pub enum HitAction {
    SelectLens(FaaLens),
    ApplyPreset(MissionPreset),
    TogglePierB,
    ToggleStormDrill,
    ToggleTheme,
    ToggleLocale,
    SelectCorridor(CorridorKind),
    AdjustOutlay(i32),
    AdjustSavings(i32),
    AdjustSpeed(f64),
    ToggleWorker(OnDemandWorkerKind),
    FocusBriefing,
    SelectPort(usize),
    RadialSector(RadialSector),
    PromoteGlassWall,
    PinDossier,
    ToggleXtdbCompare,
    ToggleShisaSign,
    SelectDecisionOption(usize),
    ResetWhatIf,
    ToggleReceipt,
    ToggleWhoCheck(usize),
    ToggleRehearsal,
    ToggleHandover,
    ToggleCaptainBrief,
    DropSpatialPin,
    TriggerUndo,
    TimePlay,
    TimePause,
    SetTimeSpeed(usize),
    JumpLiveT0,
    AdjustTilt(f32),
    FocusTarget,
    DiveTwin3D,
    DismissToast,
    ToggleWorldDive,
    SelectLivePin(usize),
    SelectStormCone(usize),
    SelectLeapResult(usize),
    ToggleLivePinReceipt,
    CloseLivePinCard,
    TriggerDivertShelter,
    RunSlotNashDcsa,
    ExportComplianceMswJson,
    AdjustHubPax(i16),
    AdjustHubKiosks(i8),
    ToggleHubDtc,
    SubmitBriefingQuery,
    RunVoiceBriefing,
}

#[derive(Debug, Clone)]
pub struct HitRegion {
    pub rect: RectF,
    pub action: HitAction,
}

pub struct CaelusApp {
    // Camera & projection + 600 ms LEAP spring flight
    pub yaw_deg: f64,
    pub pitch_deg: f64,
    pub start_yaw_deg: f64,
    pub start_pitch_deg: f64,
    pub target_yaw_deg: f64,
    pub target_pitch_deg: f64,
    pub flight_started_at: Option<Instant>,
    pub zoom: f32,
    // 3D Camera tilt/orbit & Desk-to-World Dive
    pub camera_tilt_deg: f32,
    pub camera_bearing_deg: f32,
    pub dive_active: bool,
    pub dive_anim_started: Option<Instant>,
    pub dive_from: (f64, f64, f32, f32, f32),
    pub dive_to: (f64, f64, f32, f32, f32),
    // Modes & Lenses
    pub lens: FaaLens,
    pub domain: DomainMode,
    pub locale: Locale,
    pub locale7: Locale7,
    pub glass_stage: GlassWallStage,
    pub theme: ThemeMode,
    pub active_preset: MissionPreset,
    // Route selection (two-port Haversine arc)
    pub route_start_idx: usize,
    pub route_end_idx: usize,
    // 8-way Radial Marking Menu
    pub radial_open: bool,
    pub radial_center: Pos2f,
    pub radial_drag_active: bool,
    // Jef Raskin LEAP (/) or Ctrl+K + Zero-Form Document Bar
    pub leap_open: bool,
    pub leap_query: String,
    pub leap_status: String,
    pub leap_results: Vec<caelus_atlas::LeapLookupResult>,
    pub leap_selected_idx: usize,
    pub focus_field: FocusField,
    gleif_entities_cache: Option<Vec<caelus_graph::gleif_shadow_graph::GleifEntityNode>>,
    // Time Dial [-24.0 .. +72.0 hours] + 4D playback
    pub time_hour: f64,
    pub timeline_drag_active: bool,
    pub timeline_bar_rect: RectF,
    pub time_playing: bool,
    pub time_speed_idx: usize,
    pub last_playback_tick: Option<Instant>,
    // Operational parameters
    pub backup_pier_b: bool,
    pub storm_drill: bool,
    pub speed_knots: f64,
    pub corridor: CorridorKind,
    pub outlay_keur: u32,
    pub monthly_savings_keur: u32,
    // Deterministic briefing prompt
    pub briefing_query: String,
    pub briefing_reply: String,
    // Wave 1 Decision Desk, What-If Sliders, Receipt, WHO, Slide-to-Confirm & Undo
    pub what_if: WhatIfSliders,
    pub active_slider_drag: Option<usize>,
    pub slider_rects: [RectF; 3],
    pub slide_confirm_permille: u16,
    pub slide_confirm_dragging: bool,
    pub slide_confirm_rect: RectF,
    pub who_checks: [bool; 3],
    pub selected_decision_idx: usize,
    pub receipt_open: bool,
    pub rehearsal_mode: bool,
    pub handover_open: bool,
    pub captain_brief_open: bool,
    pub offline_cache_active: bool,
    pub telemetry_health: TelemetryHealth,
    pub swpc_kp: f64,
    pub marine_wave_m: Option<f64>,
    delta_rx: Option<Receiver<DeltaStreamEvent>>,
    pub undo_deadline: Option<Instant>,
    pub prev_params_for_undo: Option<CoreParams>,
    pub spatial_pins: Vec<SpatialPin>,
    pub last_doc_ingest: Option<DocumentIngestResult>,
    pub commit_status: String,
    pub mcp_audit: Blake3AuditLog,
    // Off-thread headless worker handle & latest immutable Copy snapshot
    pub core_handle: HeadlessCoreHandle,
    pub last_submitted_params: CoreParams,
    pub snapshot: CoreSnapshot,
    pub ingested_fix: Option<IngestedTelemetry>,
    pub ingest_snapshot: ArchivedIngestSnapshot,
    pub celestrak_elements: Vec<CelestrakElements>,
    pub selected_live_pin: Option<SelectedLivePin>,
    pub pin_receipt_open: bool,
    pub visible_pin_hits: Vec<(Pos2f, SelectedLivePin)>,
    pub visible_storm_hits: Vec<(Pos2f, WorldStormCone3D)>,
    pub selected_storm_cone: Option<WorldStormCone3D>,
    pub toast_message: Option<String>,
    pub toast_expires_at: Option<Instant>,
    pub toast_is_warning: bool,
    pub atlas: Option<LivingAtlas>,
    pub live_pin_count: usize,
    pub pinned_dossiers: Vec<PinnedDossier>,
    pub xtdb_compare_active: bool,
    pub shisa_kanko_signed: bool,
    pub hub_sim_cfg: caelus_core::passenger_hub_intermodal::TerminalFlowSimConfig,
    pub last_hub_sim: caelus_core::passenger_hub_intermodal::TerminalFlowTwinResult,
    // On-demand isolated child process launcher
    pub workers: OnDemandWorkerManager,
    // Pointer state & hit targets
    pub pointer_pos: Pos2f,
    pub modifiers_shift: bool,
    pub primary_drag_globe: bool,
    pub orbit_drag_globe: bool,
    pub primary_drag_moved: bool,
    pub drag_origin: Pos2f,
    pub last_primary_click_at: Option<Instant>,
    pub last_primary_click_pos: Pos2f,
    pub secondary_drag_origin: Pos2f,
    pub secondary_dragging_tilt: bool,
    pub secondary_drag_moved: bool,
    pub hits: Vec<HitRegion>,
    pub globe_rect: RectF,
    // Two-layer software rendering caches + GPU overlay buffer
    pub(super) symbols: SymbolAtlas,
    base_cache_key: Option<BaseGlobeKey>,
    base_pixmap: Option<Pixmap>,
    frame_pixmap: Option<Pixmap>,
    pub(super) overlay_pixmap: Option<Pixmap>,
    prev_overlay_rects: Vec<DirtyRect>,
    pub needs_redraw: bool,
    pub last_base_cache_hit: bool,
    pub last_damage_pixels: u64,
}

impl CaelusApp {
    pub fn new_with_wakeup(wakeup: Option<WakeupCallback>) -> Self {
        let initial_params = CoreParams::default();
        let initial_snapshot = HeadlessCoreHandle::initial_snapshot(initial_params);
        let core_handle = HeadlessCoreHandle::spawn(initial_params, wakeup);

        let ring_path = default_ring_path();
        let _ = ensure_offline_ring_bootstrapped(&ring_path);
        let ingest_snapshot = load_or_init_offline_ring(&ring_path)
            .ok()
            .and_then(|v| v.to_owned_snapshot().ok())
            .unwrap_or_default();
        let celestrak_elements = load_celestrak_elements(&default_cache_dir());

        let atlas = None;

        let live_pin_count = ingest_snapshot.pins.len();
        let offline_cache_active =
            ingest_snapshot.cached_fallback_used || ingest_snapshot.live_source_count == 0;
        let telemetry_health =
            compute_telemetry_health(false, offline_cache_active, &ingest_snapshot);
        let swpc_kp = load_cached_swpc_kp(&default_cache_dir())
            .map(|(_, kp)| kp)
            .unwrap_or(3.4);
        let marine_wave_m = load_cached_marine_wave_m(&default_cache_dir());

        let pinned_dossiers = load_desk_snapshot(&default_desk_snapshot_path())
            .map(|s| s.pinned_dossiers)
            .unwrap_or_default();

        Self {
            yaw_deg: 26.8,
            pitch_deg: 37.9,
            start_yaw_deg: 26.8,
            start_pitch_deg: 37.9,
            target_yaw_deg: 26.8,
            target_pitch_deg: 37.9,
            flight_started_at: None,
            zoom: 1.55,
            camera_tilt_deg: 22.0,
            camera_bearing_deg: 0.0,
            dive_active: false,
            dive_anim_started: None,
            dive_from: (26.8, 37.9, 1.55, 22.0, 0.0),
            dive_to: (26.836, 38.196, 11.2, 52.0, 18.0),
            lens: FaaLens::Globe01,
            domain: DomainMode::MaritimeAis,
            locale: Locale::Tr,
            locale7: Locale7::Tr,
            glass_stage: GlassWallStage::PersonalWorkspace,
            theme: ThemeMode::SwissDay,
            active_preset: MissionPreset::Bridge,
            route_start_idx: 0,
            route_end_idx: 1,
            radial_open: false,
            radial_center: Pos2f::ZERO,
            radial_drag_active: false,
            leap_open: false,
            leap_query: String::new(),
            leap_status: String::new(),
            leap_results: Vec::new(),
            leap_selected_idx: 0,
            focus_field: FocusField::None,
            gleif_entities_cache: None,
            time_hour: initial_params.time_hour,
            timeline_drag_active: false,
            timeline_bar_rect: RectF::default(),
            time_playing: false,
            time_speed_idx: 0,
            last_playback_tick: None,
            backup_pier_b: initial_params.backup_pier_b,
            storm_drill: initial_params.storm_drill,
            speed_knots: initial_params.speed_knots,
            corridor: initial_params.corridor,
            outlay_keur: initial_params.outlay_keur,
            monthly_savings_keur: initial_params.monthly_savings_keur,
            briefing_query: String::new(),
            briefing_reply: advisor_briefing(Locale::Tr, "ozet").to_string(),
            what_if: WhatIfSliders::default(),
            active_slider_drag: None,
            slider_rects: [RectF::default(); 3],
            slide_confirm_permille: 0,
            slide_confirm_dragging: false,
            slide_confirm_rect: RectF::default(),
            who_checks: [false; 3],
            selected_decision_idx: 1,
            receipt_open: false,
            rehearsal_mode: false,
            handover_open: false,
            captain_brief_open: false,
            offline_cache_active,
            telemetry_health,
            swpc_kp,
            marine_wave_m,
            delta_rx: None,
            undo_deadline: None,
            prev_params_for_undo: None,
            spatial_pins: Vec::new(),
            last_doc_ingest: None,
            commit_status: String::new(),
            mcp_audit: Blake3AuditLog::new(),
            core_handle,
            last_submitted_params: initial_params,
            snapshot: initial_snapshot,
            ingested_fix: None,
            ingest_snapshot,
            celestrak_elements,
            selected_live_pin: None,
            pin_receipt_open: false,
            visible_pin_hits: Vec::with_capacity(256),
            visible_storm_hits: Vec::with_capacity(16),
            selected_storm_cone: None,
            toast_message: None,
            toast_expires_at: None,
            toast_is_warning: false,
            atlas,
            live_pin_count,
            pinned_dossiers,
            xtdb_compare_active: false,
            shisa_kanko_signed: false,
            hub_sim_cfg: caelus_core::passenger_hub_intermodal::TerminalFlowSimConfig::default(),
            last_hub_sim: caelus_core::passenger_hub_intermodal::simulate_terminal_flow_twin_des(
                &caelus_core::passenger_hub_intermodal::TerminalFlowSimConfig::default(),
            ),
            workers: OnDemandWorkerManager::new(),
            pointer_pos: Pos2f::ZERO,
            modifiers_shift: false,
            primary_drag_globe: false,
            orbit_drag_globe: false,
            primary_drag_moved: false,
            drag_origin: Pos2f::ZERO,
            last_primary_click_at: None,
            last_primary_click_pos: Pos2f::ZERO,
            secondary_drag_origin: Pos2f::ZERO,
            secondary_dragging_tilt: false,
            secondary_drag_moved: false,
            hits: Vec::with_capacity(64),
            globe_rect: RectF::default(),
            symbols: SymbolAtlas::build(),
            base_cache_key: None,
            base_pixmap: None,
            frame_pixmap: None,
            overlay_pixmap: None,
            prev_overlay_rects: Vec::new(),
            needs_redraw: true,
            last_base_cache_hit: false,
            last_damage_pixels: 0,
        }
    }

    pub fn current_params(&self) -> CoreParams {
        CoreParams {
            time_hour: self.time_hour,
            backup_pier_b: self.backup_pier_b,
            storm_drill: self.storm_drill,
            speed_knots: self.speed_knots,
            corridor: self.corridor,
            outlay_keur: self.outlay_keur,
            monthly_savings_keur: self.monthly_savings_keur,
            tick_nonce: self.last_submitted_params.tick_nonce,
        }
    }

    pub fn submit_params_if_changed(&mut self) {
        let params = self.current_params();
        if params != self.last_submitted_params {
            self.last_submitted_params = params;
            self.core_handle.submit_params(params);
        }
        self.needs_redraw = true;
    }

    pub fn attach_delta_receiver(&mut self, rx: Receiver<DeltaStreamEvent>) {
        self.delta_rx = Some(rx);
    }

    pub fn poll_delta_stream(&mut self) -> bool {
        let mut drained_any = false;
        let mut latest_event: Option<DeltaStreamEvent> = None;
        if let Some(ref rx) = self.delta_rx {
            while let Ok(ev) = rx.try_recv() {
                latest_event = Some(ev);
                drained_any = true;
            }
        }
        if let Some(ev) = latest_event {
            let pin_delta = ev.snapshot.pins.len() != self.ingest_snapshot.pins.len()
                || ev.snapshot.epoch_unix_s != self.ingest_snapshot.epoch_unix_s
                || ev.outcome.snapshot_written;
            self.live_pin_count = ev.snapshot.pins.len();
            self.ingest_snapshot = ev.snapshot;
            self.telemetry_health = ev.health;
            self.offline_cache_active = ev.health != TelemetryHealth::Live;
            self.swpc_kp = ev.swpc_kp;
            self.marine_wave_m = ev.marine_wave_m;
            if pin_delta {
                self.celestrak_elements = load_celestrak_elements(&default_cache_dir());
                self.record_ingest_xtdb_transition();
                let mut params = self.current_params();
                params.tick_nonce = params.tick_nonce.wrapping_add(1);
                self.last_submitted_params = params;
                self.core_handle.submit_params(params);
            }
            self.needs_redraw = true;
        }
        drained_any
    }

    pub fn poll_snapshot(&mut self) -> bool {
        let mut changed = self.poll_delta_stream();
        if caelus_ingest::take_osm_3d_tile_completed_flag() {
            crate::world_4d::invalidate_osm_3d_lru();
            self.needs_redraw = true;
            changed = true;
        }
        if let Some(snap) = self.core_handle.try_recv() {
            self.snapshot = snap;
            self.needs_redraw = true;
            changed = true;
        }
        changed
    }

    fn record_ingest_xtdb_transition(&self) {
        let xtdb_path =
            caelus_atlas::leap_search::resolve_atlas_data_path("atlas_mmap/xtdb_bitemporal.rkyv");
        let mut xtdb = BitemporalEventLog::load_or_new(&xtdb_path).unwrap_or_default();
        xtdb.record_transition(
            "WORLD_4D_STREAM",
            "live_pin_count",
            &format!(
                "total={} ais={} air={} space={} usgs={} eonet={} kp={:.1}",
                self.ingest_snapshot.pins.len(),
                self.ingest_snapshot.ais_count,
                self.ingest_snapshot.opensky_count,
                self.ingest_snapshot.celestrak_count,
                self.ingest_snapshot.usgs_count,
                self.ingest_snapshot.eonet_count,
                self.swpc_kp,
            ),
            self.ingest_snapshot.epoch_unix_s,
            self.ingest_snapshot.epoch_unix_s,
            "caelus_ingest_r2",
            EpistemicStatus::Observation,
        );
        let _ = xtdb.save_atomic(&xtdb_path);
    }

    pub fn refresh_after_delta(&mut self) {
        if self.poll_delta_stream() {
            return;
        }
        let ring_path = default_ring_path();
        if let Ok(ring) = load_or_init_offline_ring(&ring_path) {
            if let Ok(owned) = ring.to_owned_snapshot() {
                self.live_pin_count = owned.pins.len();
                self.offline_cache_active =
                    owned.cached_fallback_used || owned.live_source_count == 0;
                self.telemetry_health =
                    compute_telemetry_health(true, self.offline_cache_active, &owned);
                self.ingest_snapshot = owned;
            }
        }
        let cache_dir = default_cache_dir();
        self.celestrak_elements = load_celestrak_elements(&cache_dir);
        self.swpc_kp = load_cached_swpc_kp(&cache_dir)
            .map(|(_, kp)| kp)
            .unwrap_or(3.4);
        self.marine_wave_m = load_cached_marine_wave_m(&cache_dir);

        self.record_ingest_xtdb_transition();

        let mut params = self.current_params();
        params.tick_nonce = params.tick_nonce.wrapping_add(1);
        self.last_submitted_params = params;
        self.core_handle.submit_params(params);
        self.needs_redraw = true;
    }

    pub fn ensure_atlas_loaded(&mut self) {
        if self.atlas.is_none() {
            self.atlas = LivingAtlas::open_default_readonly().ok().or_else(|| {
                let cache_dir = caelus_atlas::leap_search::resolve_atlas_data_path("offline_cache");
                let mmap_dir = caelus_atlas::leap_search::resolve_atlas_data_path("atlas_mmap");
                let _ = ensure_atlas_bootstrapped(&cache_dir, &mmap_dir);
                LivingAtlas::open_default_readonly().ok()
            });
        }
    }

    pub fn show_toast(&mut self, message: impl Into<String>, is_warning: bool) {
        self.toast_message = Some(message.into());
        self.toast_is_warning = is_warning;
        self.toast_expires_at = Some(Instant::now() + std::time::Duration::from_secs(8));
        self.needs_redraw = true;
    }

    pub fn dismiss_toast(&mut self) {
        self.toast_message = None;
        self.toast_expires_at = None;
        self.needs_redraw = true;
    }

    #[inline]
    fn shortest_wrapped_target_lon(current_lon: f64, target_lon: f64) -> f64 {
        let delta = (target_lon - current_lon + 180.0).rem_euclid(360.0) - 180.0;
        current_lon + delta
    }

    #[inline]
    fn wrap_lon_180(lon: f64) -> f64 {
        let mut w = (lon + 180.0).rem_euclid(360.0) - 180.0;
        if w <= -180.0 {
            w += 360.0;
        }
        w
    }

    pub fn fly_to_target(
        &mut self,
        target_lat: f64,
        target_lon: f64,
        target_zoom: f32,
        target_tilt: f32,
    ) {
        let wrapped_lon = Self::shortest_wrapped_target_lon(self.yaw_deg, target_lon);
        self.dive_from = (
            self.yaw_deg,
            self.pitch_deg,
            self.zoom,
            self.camera_tilt_deg,
            self.camera_bearing_deg,
        );
        self.dive_to = (
            wrapped_lon,
            target_lat.clamp(-85.0, 85.0),
            target_zoom.clamp(0.55, 32.0),
            target_tilt.clamp(0.0, 72.0),
            self.camera_bearing_deg,
        );
        self.dive_anim_started = Some(Instant::now());
        self.needs_redraw = true;
    }

    pub fn focus_active_target(&mut self) {
        if let Some(ref pin) = self.selected_live_pin {
            let (lat, lon) = (pin.lat_deg, pin.lon_deg);
            self.fly_to_target(lat, lon, self.zoom.max(8.5), 48.0);
        } else if let Some(ref cone) = self.selected_storm_cone {
            let (lat, lon) = (cone.lat_deg, cone.lon_deg);
            self.fly_to_target(lat, lon, self.zoom.max(4.5), 36.0);
        } else {
            let port = &AEGEAN_PORTS[self.route_end_idx % AEGEAN_PORTS.len()];
            self.fly_to_target(port.lat_deg, port.lon_deg, self.zoom.max(7.2), 42.0);
        }
    }

    pub fn trigger_dive_twin_3d(&mut self) {
        let (code, lat, lon) = if let Some(ref pin) = self.selected_live_pin {
            (pin.code.clone(), pin.lat_deg, pin.lon_deg)
        } else {
            let port = &AEGEAN_PORTS[self.route_end_idx % AEGEAN_PORTS.len()];
            (port.unlocode.to_string(), port.lat_deg, port.lon_deg)
        };
        self.dive_active = true;
        self.dive_from = (
            self.yaw_deg,
            self.pitch_deg,
            self.zoom,
            self.camera_tilt_deg,
            self.camera_bearing_deg,
        );
        self.dive_to = (
            Self::shortest_wrapped_target_lon(self.yaw_deg, lon),
            lat.clamp(-85.0, 85.0),
            18.5,
            64.0,
            22.0,
        );
        self.dive_anim_started = Some(Instant::now());
        let outcome = self.workers.launch_brush_3d_twin(&code, self.locale);
        self.show_toast(outcome.status_message, !outcome.launched_external_window);
    }

    pub fn camera_4d(&self) -> Camera4D {
        Camera4D::from_app_params(
            self.pitch_deg,
            self.yaw_deg,
            self.zoom,
            self.camera_tilt_deg,
            self.camera_bearing_deg,
        )
    }

    pub fn toggle_world_dive(&mut self) {
        self.dive_active = !self.dive_active;
        self.dive_from = (
            self.yaw_deg,
            self.pitch_deg,
            self.zoom,
            self.camera_tilt_deg,
            self.camera_bearing_deg,
        );
        if self.dive_active {
            let dest = &AEGEAN_PORTS[self.route_end_idx % AEGEAN_PORTS.len()];
            self.dive_to = (
                Self::shortest_wrapped_target_lon(self.yaw_deg, dest.lon_deg),
                dest.lat_deg,
                16.0,
                60.0,
                20.0,
            );
        } else {
            self.dive_to = (
                Self::shortest_wrapped_target_lon(self.yaw_deg, 26.8),
                37.9,
                1.55,
                22.0,
                0.0,
            );
        }
        self.dive_anim_started = Some(Instant::now());
        self.needs_redraw = true;
    }

    pub fn step_animations(&mut self, now: Instant) -> bool {
        if let Some(exp) = self.toast_expires_at {
            if now >= exp {
                self.toast_message = None;
                self.toast_expires_at = None;
                self.needs_redraw = true;
            }
        }
        let flight = self.step_camera_flight(now);
        let mut dive_anim = false;
        if let Some(started) = self.dive_anim_started {
            let t = (now.saturating_duration_since(started).as_secs_f64() / 0.95).clamp(0.0, 1.0);
            let s = t * t * (3.0 - 2.0 * t);
            let lerp_f64 = |a: f64, b: f64| a + (b - a) * s;
            let lerp_f32 = |a: f32, b: f32| a + (b - a) * (s as f32);
            self.yaw_deg = lerp_f64(self.dive_from.0, self.dive_to.0);
            self.pitch_deg = lerp_f64(self.dive_from.1, self.dive_to.1);
            self.zoom = lerp_f32(self.dive_from.2, self.dive_to.2);
            self.camera_tilt_deg = lerp_f32(self.dive_from.3, self.dive_to.3);
            self.camera_bearing_deg = lerp_f32(self.dive_from.4, self.dive_to.4);
            self.needs_redraw = true;
            if t >= 1.0 {
                self.yaw_deg = Self::wrap_lon_180(self.yaw_deg);
                self.dive_anim_started = None;
            } else {
                dive_anim = true;
            }
        }
        if self.time_playing {
            let dt = self.last_playback_tick.map_or(0.016, |prev| {
                now.saturating_duration_since(prev).as_secs_f64().min(0.2)
            });
            self.last_playback_tick = Some(now);
            let rate_hr_per_s = match self.time_speed_idx % 3 {
                0 => 1.0,
                1 => 10.0,
                _ => 60.0,
            };
            self.time_hour += dt * rate_hr_per_s;
            if self.time_hour > 72.0 {
                self.time_hour = -24.0;
            }
            self.submit_params_if_changed();
            self.needs_redraw = true;
        } else {
            self.last_playback_tick = None;
        }
        flight || dive_anim || self.time_playing
    }

    /// Advances active 600 ms LEAP damped-spring camera flight. Returns `true` if still animating.
    pub fn step_camera_flight(&mut self, now: Instant) -> bool {
        let Some(started) = self.flight_started_at else {
            return false;
        };
        let elapsed_ms = now.saturating_duration_since(started).as_secs_f64() * 1000.0;
        let t = (elapsed_ms / LEAP_FLIGHT_DURATION_MS).clamp(0.0, 1.0);
        let inv = 1.0 - t;
        let ease = 1.0 - inv * inv * inv;
        self.yaw_deg = self.start_yaw_deg + (self.target_yaw_deg - self.start_yaw_deg) * ease;
        self.pitch_deg =
            self.start_pitch_deg + (self.target_pitch_deg - self.start_pitch_deg) * ease;
        self.needs_redraw = true;

        if t >= 1.0 {
            self.yaw_deg = Self::wrap_lon_180(self.target_yaw_deg);
            self.pitch_deg = self.target_pitch_deg;
            self.flight_started_at = None;
            false
        } else {
            true
        }
    }

    fn begin_camera_flight(&mut self, target_lat: f64, target_lon: f64, instant_snap: bool) {
        self.target_pitch_deg = target_lat.clamp(-85.0, 85.0);
        self.target_yaw_deg = Self::shortest_wrapped_target_lon(self.yaw_deg, target_lon);
        if instant_snap {
            self.pitch_deg = self.target_pitch_deg;
            self.yaw_deg = Self::wrap_lon_180(self.target_yaw_deg);
            self.flight_started_at = None;
        } else {
            self.start_pitch_deg = self.pitch_deg;
            self.start_yaw_deg = self.yaw_deg;
            self.flight_started_at = Some(Instant::now());
        }
        self.needs_redraw = true;
    }

    #[inline]
    pub fn feasibility(&self) -> &CorridorFeasibility {
        &self.snapshot.feasibility
    }

    #[inline]
    pub fn hub_eval(&self) -> &PortHubEvaluation {
        &self.snapshot.hub_eval
    }

    #[inline]
    pub fn timeline(&self) -> &XtdbClockParts {
        &self.snapshot.timeline
    }

    pub fn undo_remaining_secs(&self, now: Instant) -> Option<u64> {
        let deadline = self.undo_deadline?;
        let rem = deadline.saturating_duration_since(now);
        if rem.is_zero() {
            None
        } else {
            Some(rem.as_secs().saturating_add(1).min(5))
        }
    }

    pub fn trigger_undo(&mut self) -> bool {
        if self.undo_remaining_secs(Instant::now()).is_none() {
            return false;
        }
        let Some(prev) = self.prev_params_for_undo.take() else {
            self.undo_deadline = None;
            return false;
        };
        self.time_hour = prev.time_hour;
        self.backup_pier_b = prev.backup_pier_b;
        self.storm_drill = prev.storm_drill;
        self.speed_knots = prev.speed_knots;
        self.corridor = prev.corridor;
        self.outlay_keur = prev.outlay_keur;
        self.monthly_savings_keur = prev.monthly_savings_keur;
        self.undo_deadline = None;
        self.submit_params_if_changed();
        self.commit_status = if self.locale == Locale::Tr {
            "Son karar geri alindi (Alt+Z)".to_string()
        } else {
            "Last decision reverted (Alt+Z)".to_string()
        };
        self.needs_redraw = true;
        true
    }

    pub fn toggle_rehearsal_mode(&mut self) {
        self.rehearsal_mode = !self.rehearsal_mode;
        self.commit_status = if self.rehearsal_mode {
            wave1_phrase(Wave1Phrase::RehearsalActiveBanner, self.locale7).to_string()
        } else if self.locale == Locale::Tr {
            "Canli vardiya modu etkin".to_string()
        } else {
            "Live watch mode active".to_string()
        };
        self.needs_redraw = true;
    }

    pub fn drop_spatial_pin_at_center(&mut self) {
        if self.spatial_pins.len() >= 24 {
            self.spatial_pins.remove(0);
        }
        let idx = self.spatial_pins.len() + 1;
        let prefix = if self.locale == Locale::Tr {
            "Not"
        } else {
            "Pin"
        };
        self.spatial_pins.push(SpatialPin {
            lat_deg: self.pitch_deg,
            lon_deg: self.yaw_deg,
            label: format!(
                "{prefix} #{idx} ({:.2}N {:.2}E)",
                self.pitch_deg, self.yaw_deg
            ),
        });
        self.needs_redraw = true;
    }

    pub fn ingest_dropped_file(&mut self, path: &Path) {
        if let Ok(raw) = std::fs::read_to_string(path) {
            let trimmed: String = raw.chars().take(65_536).collect();
            self.apply_zero_form_document(&trimmed);
        }
    }

    fn apply_zero_form_document(&mut self, raw: &str) {
        let doc = ingest_raw_maritime_document(raw, self.locale7);
        self.leap_status = doc.plain_summary.clone();
        self.briefing_reply = doc.plain_summary.clone();
        self.last_doc_ingest = Some(doc);
        if !self.lens.shows_worksheet() {
            self.lens = FaaLens::PortHub03;
        }
        self.needs_redraw = true;
    }

    pub fn apply_preset(&mut self, preset: MissionPreset) {
        self.active_preset = preset;
        match preset {
            MissionPreset::Bridge => {
                self.lens = FaaLens::Globe01;
                self.domain = DomainMode::MaritimeAis;
                self.storm_drill = false;
            }
            MissionPreset::PortHub => {
                self.lens = FaaLens::PortHub03;
                self.domain = DomainMode::MaritimeAis;
                self.backup_pier_b = true;
            }
            MissionPreset::Feasibility => {
                self.lens = FaaLens::DealFeasibility02;
                self.domain = DomainMode::MaritimeAis;
            }
            MissionPreset::CrisisRoom => {
                self.lens = FaaLens::SentinelCrisis04;
                self.domain = DomainMode::CrisisBorder;
                self.storm_drill = true;
            }
        }
        self.submit_params_if_changed();
    }

    pub fn apply_radial_sector(&mut self, sector: RadialSector) {
        match sector {
            RadialSector::NorthMaritimeAis => self.domain = DomainMode::MaritimeAis,
            RadialSector::NorthEastAirAdsb => self.domain = DomainMode::AirAdsb,
            RadialSector::EastSpaceTle => self.domain = DomainMode::SpaceTle,
            RadialSector::SouthEastCrisis => self.domain = DomainMode::CrisisBorder,
            RadialSector::SouthDealLens => {
                self.lens = if self.lens == FaaLens::DealFeasibility02 {
                    FaaLens::Globe01
                } else {
                    FaaLens::DealFeasibility02
                };
            }
            RadialSector::SouthWestHubLens => {
                self.lens = if self.lens == FaaLens::PortHub03 {
                    FaaLens::Globe01
                } else {
                    FaaLens::PortHub03
                };
            }
            RadialSector::WestTogglePierB => {
                self.backup_pier_b = !self.backup_pier_b;
                self.submit_params_if_changed();
            }
            RadialSector::NorthWestToggleTheme => {
                self.theme = self.theme.toggled();
            }
        }
        self.needs_redraw = true;
    }

    /// Evaluates LEAP query: populates top-6 interactive dropdown candidates and jumps camera
    /// to ports/tracks or ingests raw NMEA/AIS/ADS-B telemetry.
    pub fn apply_leap_query(&mut self, query: &str, instant_snap: bool) {
        let q = query.trim();
        self.leap_results.clear();
        self.leap_selected_idx = 0;
        if q.is_empty() {
            self.leap_status.clear();
            self.needs_redraw = true;
            return;
        }
        if q.starts_with("$GPRMC") || q.starts_with("$GNRMC") {
            match parse_nmea_rmc(q) {
                Ok(NmeaRmcFix {
                    lat_deg,
                    lon_deg,
                    sog_knots,
                    cog_deg,
                    ..
                }) => {
                    self.begin_camera_flight(lat_deg, lon_deg, instant_snap);
                    self.domain = DomainMode::MaritimeAis;
                    self.leap_status = format!("NMEA OK ({lat_deg:.3}, {lon_deg:.3})");
                    self.ingested_fix = Some(IngestedTelemetry {
                        label: format!("NMEA {:.1}kn {:.0}deg", sog_knots, cog_deg),
                        lat_deg,
                        lon_deg,
                        summary: format!("{sog_knots:.1} kn / {cog_deg:.0} deg"),
                    });
                }
                Err(e) => {
                    self.leap_status = format!("NMEA ERR: {e}");
                }
            }
            self.needs_redraw = true;
            return;
        }
        if q.starts_with("!AIVDM") || q.starts_with("!AIVDO") {
            match parse_aivdm_position(q) {
                Ok(AisVesselFix {
                    mmsi,
                    lat_deg,
                    lon_deg,
                    sog_knots,
                    ..
                }) => {
                    self.begin_camera_flight(lat_deg, lon_deg, instant_snap);
                    self.domain = DomainMode::MaritimeAis;
                    self.leap_status = format!("Gemi {mmsi} ({lat_deg:.3}, {lon_deg:.3})");
                    self.ingested_fix = Some(IngestedTelemetry {
                        label: format!("AIS {mmsi}"),
                        lat_deg,
                        lon_deg,
                        summary: format!("MMSI {mmsi} @ {sog_knots:.1} kn"),
                    });
                }
                Err(e) => {
                    self.leap_status = format!("AIS ERR: {e}");
                }
            }
            self.needs_redraw = true;
            return;
        }
        if q.starts_with('[') || q.starts_with('{') {
            match parse_opensky_adsb(q) {
                Ok(AdsbTrackFix {
                    icao24,
                    callsign,
                    lat_deg,
                    lon_deg,
                    alt_m,
                    ..
                }) => {
                    self.begin_camera_flight(lat_deg, lon_deg, instant_snap);
                    self.domain = DomainMode::AirAdsb;
                    self.leap_status = format!("Ucak {callsign} ({alt_m:.0} m)");
                    self.ingested_fix = Some(IngestedTelemetry {
                        label: callsign.clone(),
                        lat_deg,
                        lon_deg,
                        summary: format!("{icao24} @ {alt_m:.0} m"),
                    });
                }
                Err(e) => {
                    self.leap_status = format!("ADSB ERR: {e}");
                }
            }
            self.needs_redraw = true;
            return;
        }

        let q_lower = q.to_ascii_lowercase();
        let mut candidates: Vec<caelus_atlas::LeapLookupResult> = Vec::with_capacity(6);
        let push_cand = |out: &mut Vec<caelus_atlas::LeapLookupResult>,
                         item: caelus_atlas::LeapLookupResult| {
            if out.len() < 6 && !out.iter().any(|x| x.entity_key == item.entity_key) {
                out.push(item);
            }
        };

        // 1) Active live telemetry pins matching code or label
        for pin in &self.ingest_snapshot.pins {
            if candidates.len() >= 6 {
                break;
            }
            if pin.code.to_ascii_lowercase().contains(&q_lower)
                || pin.label.to_ascii_lowercase().contains(&q_lower)
            {
                let digits: String = pin
                    .code
                    .chars()
                    .skip_while(|c| !c.is_ascii_digit())
                    .take_while(|c| c.is_ascii_digit())
                    .collect();
                let maybe_imo = if digits.len() >= 6 && digits.len() <= 8 {
                    digits.parse::<u32>().ok()
                } else {
                    None
                };
                push_cand(
                    &mut candidates,
                    caelus_atlas::LeapLookupResult {
                        kind: LeapEntityKind::Vessel,
                        entity_key: format!("pin:{}", pin.code),
                        primary_label: format!("{} [{}]", pin.label, pin.code),
                        secondary_label: format!(
                            "{} | {:.3}N {:.3}E | {:.1} kn",
                            pin.source_name, pin.lat_deg, pin.lon_deg, pin.speed_knots
                        ),
                        lat_microdeg: Some((pin.lat_deg * 1_000_000.0).round() as i64),
                        lon_microdeg: Some((pin.lon_deg * 1_000_000.0).round() as i64),
                        unlocode: None,
                        imo: maybe_imo,
                        mmsi: None,
                        flag_iso2: None,
                        iacs_member: None,
                        elapsed_us: 1,
                    },
                );
            }
        }

        // 2) Core corridor ports
        if let Some(port) = find_port_by_query(q) {
            push_cand(
                &mut candidates,
                caelus_atlas::LeapLookupResult {
                    kind: LeapEntityKind::Port,
                    entity_key: format!("port:{}", port.unlocode),
                    primary_label: format!("{} ({})", port.name, port.unlocode),
                    secondary_label: format!(
                        "Terminal {} | Derinlik {:.1}m",
                        port.terminal_code, port.depth_m
                    ),
                    lat_microdeg: Some((port.lat_deg * 1_000_000.0).round() as i64),
                    lon_microdeg: Some((port.lon_deg * 1_000_000.0).round() as i64),
                    unlocode: Some(port.unlocode.to_string()),
                    imo: None,
                    mmsi: None,
                    flag_iso2: Some(port.unlocode.chars().take(2).collect()),
                    iacs_member: None,
                    elapsed_us: 1,
                },
            );
        }

        // 3) LivingAtlas sub-ms top-k lookup
        self.ensure_atlas_loaded();
        if let Some(atlas_hits) = self
            .atlas
            .as_ref()
            .and_then(|a| a.leap_search_top_k(q, 6).ok())
        {
            for hit in atlas_hits {
                push_cand(&mut candidates, hit);
            }
        }
        self.leap_results = candidates;

        if let Some(port) = find_port_by_query(q) {
            self.begin_camera_flight(port.lat_deg, port.lon_deg, instant_snap);
            if let Some(idx) = AEGEAN_PORTS
                .iter()
                .position(|p| p.unlocode == port.unlocode)
            {
                self.route_end_idx = idx;
            }
            let coastal = caelus_atlas::alphaearth_coastal::evaluate_port_coastal_change_default(
                port.unlocode,
                port.name,
            );
            let coastal_summary = caelus_atlas::alphaearth_coastal::format_coastal_change_summary(
                &coastal,
                self.locale,
            );
            self.leap_status = format!("{} ({})", port.name, port.unlocode);
            self.briefing_reply = coastal_summary;
            self.needs_redraw = true;
            return;
        }

        if let Some(hit) = self.leap_results.first().cloned() {
            if let Some(port) = find_port_by_query(&hit.primary_label) {
                self.begin_camera_flight(port.lat_deg, port.lon_deg, instant_snap);
            } else if let (Some(lat_u), Some(lon_u)) = (hit.lat_microdeg, hit.lon_microdeg) {
                self.begin_camera_flight(
                    (lat_u as f64) / 1_000_000.0,
                    (lon_u as f64) / 1_000_000.0,
                    instant_snap,
                );
            }
            if hit.kind == LeapEntityKind::Vessel {
                if let (Some(atlas), Some(imo)) = (self.atlas.as_ref(), hit.imo) {
                    let orig = AEGEAN_PORTS[self.route_start_idx].unlocode;
                    let dest = AEGEAN_PORTS[self.route_end_idx].unlocode;
                    if let Ok(Some((suit, _))) = atlas.evaluate_vessel_on_ports(imo, orig, dest) {
                        let tce_eur = suit.net_tce_per_day_cents / 100;
                        let pass_tr = if suit.all_gates_passed {
                            "4/4 Uygun"
                        } else {
                            "Kapida Takildi"
                        };
                        let pass_en = if suit.all_gates_passed {
                            "4/4 Cleared"
                        } else {
                            "Blocked"
                        };
                        self.briefing_reply = match self.locale {
                            Locale::Tr => format!(
                                "{} | Rota {}->{}: {} | Net TCE: {} EUR/gun ({} us)",
                                hit.primary_label, orig, dest, pass_tr, tce_eur, hit.elapsed_us
                            ),
                            Locale::En => format!(
                                "{} | Route {}->{}: {} | Net TCE: {} EUR/day ({} us)",
                                hit.primary_label, orig, dest, pass_en, tce_eur, hit.elapsed_us
                            ),
                        };
                    }
                }
            }
            self.leap_status = format!("{} ({} us)", hit.primary_label, hit.elapsed_us);
            self.needs_redraw = true;
            return;
        }

        self.leap_status = match self.locale {
            Locale::Tr => "Eslesme yok".to_string(),
            Locale::En => "No match".to_string(),
        };
        self.needs_redraw = true;
    }

    pub fn select_leap_result(&mut self, idx: usize, instant_snap: bool) {
        let Some(hit) = self.leap_results.get(idx).cloned() else {
            return;
        };
        self.leap_selected_idx = idx;

        let mut coords: Option<(f64, f64)> = match (hit.lat_microdeg, hit.lon_microdeg) {
            (Some(la), Some(lo)) if la != 0 || lo != 0 => {
                Some(((la as f64) / 1_000_000.0, (lo as f64) / 1_000_000.0))
            }
            _ => None,
        };
        if coords.is_none() {
            if let Some(ref uc) = hit.unlocode {
                if let Some(port) = find_port_by_query(uc) {
                    coords = Some((port.lat_deg, port.lon_deg));
                } else {
                    self.ensure_atlas_loaded();
                    if let Some(ref atlas) = self.atlas {
                        if let Ok(Some(ap)) = atlas.store().get_port_by_unlocode(uc) {
                            coords = Some((
                                (ap.lat_microdeg.to_native() as f64) / 1_000_000.0,
                                (ap.lon_microdeg.to_native() as f64) / 1_000_000.0,
                            ));
                        }
                    }
                }
            }
        }
        if let Some((lat, lon)) = coords {
            if instant_snap {
                self.begin_camera_flight(lat, lon, true);
            } else {
                self.fly_to_target(lat, lon, self.zoom.max(6.8), 44.0);
            }
        }

        if let Some(pin_code) = hit.entity_key.strip_prefix("pin:") {
            if let Some(live_pin) = self
                .ingest_snapshot
                .pins
                .iter()
                .find(|p| p.code == pin_code)
            {
                self.selected_live_pin = Some(SelectedLivePin {
                    code: live_pin.code.clone(),
                    label: live_pin.label.clone(),
                    lat_deg: live_pin.lat_deg,
                    lon_deg: live_pin.lon_deg,
                    alt_m: live_pin.alt_m,
                    speed_knots: live_pin.speed_knots,
                    heading_deg: live_pin.heading_deg,
                    source_name: live_pin.source_name.clone(),
                    observed_unix_s: live_pin.observed_unix_s,
                    feed_kind: live_pin.feed_kind,
                });
            }
        } else {
            let (lat, lon) = coords.unwrap_or((self.pitch_deg, self.yaw_deg));
            let code = if let Some(imo) = hit.imo {
                format!("IMO{imo}")
            } else if let Some(ref uc) = hit.unlocode {
                uc.clone()
            } else {
                hit.entity_key.clone()
            };
            self.selected_live_pin = Some(SelectedLivePin {
                code,
                label: hit.primary_label.clone(),
                lat_deg: lat,
                lon_deg: lon,
                alt_m: 0.0,
                speed_knots: 0.0,
                heading_deg: 0.0,
                source_name: "Denizcilik Atlas Indeksi".to_string(),
                observed_unix_s: self.ingest_snapshot.epoch_unix_s,
                feed_kind: FeedKind::DigitrafficAis,
            });
        }

        if hit.kind == LeapEntityKind::Port {
            if let Some(ref uc) = hit.unlocode {
                if let Some(p_idx) = AEGEAN_PORTS.iter().position(|p| p.unlocode == uc) {
                    self.route_end_idx = p_idx;
                }
            }
        }
        self.selected_storm_cone = None;
        self.pin_receipt_open = false;
        self.leap_status = format!("{} ({} us)", hit.primary_label, hit.elapsed_us);
        let tr = self.locale == Locale::Tr;
        if let Some(pin) = self.selected_live_pin.clone() {
            let lines = self.build_pin_dossier_lines(&pin, tr);
            if !lines.is_empty() {
                self.briefing_reply = lines.join(" | ");
            }
        }
        self.leap_open = false;
        self.focus_field = FocusField::None;
        self.needs_redraw = true;
    }

    fn load_cached_gleif_entities(
        &mut self,
    ) -> &[caelus_graph::gleif_shadow_graph::GleifEntityNode] {
        if self.gleif_entities_cache.is_none() {
            let path = caelus_atlas::leap_search::resolve_atlas_data_path(
                "offline_cache/gleif_maritime.json",
            );
            let parsed = std::fs::read_to_string(&path)
                .ok()
                .and_then(|raw| {
                    caelus_graph::gleif_shadow_graph::parse_gleif_entities_json(&raw).ok()
                })
                .unwrap_or_default();
            self.gleif_entities_cache = Some(parsed);
        }
        self.gleif_entities_cache.as_deref().unwrap_or(&[])
    }

    /// Builds rich cross-domain Dossier lines combining LivingAtlas, Paris MoU WGB,
    /// GLEIF LEI ownership / sanctions, IHO S-100/S-124 nav warnings, EES/ETIAS & GTFS-RT.
    pub fn build_pin_dossier_lines(&mut self, pin: &SelectedLivePin, tr: bool) -> Vec<String> {
        let mut lines = Vec::new();
        let alt_km = pin.alt_m / 1000.0;
        let kinematics = if pin.alt_m < -100.0 {
            format!(
                "{:.3}N {:.3}E | Derinlik {:.1} km",
                pin.lat_deg, pin.lon_deg, -alt_km
            )
        } else if alt_km > 1.0 {
            format!(
                "{:.2}N {:.2}E | Irtifa {:.0} km | {:.0} kn",
                pin.lat_deg, pin.lon_deg, alt_km, pin.speed_knots
            )
        } else {
            format!(
                "{:.3}N {:.3}E | {:.1} kn | Rota {:.0} deg",
                pin.lat_deg, pin.lon_deg, pin.speed_knots, pin.heading_deg
            )
        };
        lines.push(kinematics);

        let is_port = find_port_by_query(&pin.code).is_some()
            || pin.source_name.contains("UN/LOCODE")
            || (pin.code.len() == 5 && pin.code.chars().all(|c| c.is_ascii_uppercase()));

        if is_port {
            let s124 = caelus_atlas::s100_hydrography::query_active_s124_warnings(
                pin.lat_deg,
                pin.lon_deg,
            );
            let ukc_cm = self.hub_eval().ukc_margin_cm;
            lines.push(if tr {
                format!(
                    "S-102/124: UKC {} cm | {} aktif seyir uyarisi",
                    ukc_cm,
                    s124.len()
                )
            } else {
                format!(
                    "S-102/124: UKC {} cm | {} active nav warnings",
                    ukc_cm,
                    s124.len()
                )
            });

            let border = caelus_core::passenger_hub_intermodal::compute_ees_etias_dtc_turnaround(
                &caelus_core::passenger_hub_intermodal::BorderControlParams {
                    passenger_count: self.hub_sim_cfg.passenger_count,
                    icao_dtc_fast_lane_share: self.hub_sim_cfg.dtc_fast_lane_share,
                    active_biometric_kiosks: u16::from(self.hub_sim_cfg.biometric_kiosks),
                    active_dtc_egates: u16::from(self.hub_sim_cfg.dtc_egates),
                    ..Default::default()
                },
            );
            let gtfs = caelus_core::passenger_hub_intermodal::evaluate_napcore_gtfs_rt_transfer(
                &format!("NAP-{}", pin.code),
                "ESHOT-975",
                420,
                18,
                12.0,
            );
            let air_sea = caelus_core::passenger_hub_intermodal::evaluate_opensky_air_sea_risk(
                &caelus_core::passenger_hub_intermodal::OpenSkyAirSeaInput {
                    flight_callsign: "TK2318".to_string(),
                    airport_iata: "ADB".to_string(),
                    destination_port_unlocode: pin.code.clone(),
                    scheduled_buffer_min: 75.0,
                    opensky_delay_min: 14.0,
                    road_transfer_min: 35.0,
                    baggage_and_ees_min: border.total_passenger_clearance_min,
                    connecting_pax: 18,
                },
            );
            lines.push(if tr {
                format!(
                    "Sinir EES/ETIAS: {:.1} dk (-{:.1} dk hizli) | GTFS pay {:.1} dk",
                    border.total_passenger_clearance_min,
                    border.dtc_fast_lane_savings_min,
                    gtfs.margin_before_gangway_min
                )
            } else {
                format!(
                    "Border EES/ETIAS: {:.1}m (-{:.1}m fast) | GTFS margin {:.1}m",
                    border.total_passenger_clearance_min,
                    border.dtc_fast_lane_savings_min,
                    gtfs.margin_before_gangway_min
                )
            });
            lines.push(if tr {
                format!(
                    "Hava-Deniz ({}) pay {:.1} dk | Kacirma %{:.0}",
                    air_sea.flight_callsign,
                    air_sea.net_margin_min,
                    air_sea.miss_probability * 100.0
                )
            } else {
                format!(
                    "Air-Sea ({}) margin {:.1}m | Miss %{:.0}",
                    air_sea.flight_callsign,
                    air_sea.net_margin_min,
                    air_sea.miss_probability * 100.0
                )
            });
            return lines;
        }

        match pin.feed_kind {
            FeedKind::DigitrafficAis | FeedKind::Nmea0183 => {
                self.ensure_atlas_loaded();
                let digits: String = pin
                    .code
                    .chars()
                    .skip_while(|c| !c.is_ascii_digit())
                    .take_while(|c| c.is_ascii_digit())
                    .collect();
                let parsed_num = digits.parse::<u32>().ok();

                let mut atlas_hit = if let Some(imo) = parsed_num {
                    self.atlas
                        .as_ref()
                        .and_then(|a| a.leap_search(&format!("IMO{imo}")).ok().flatten())
                        .or_else(|| {
                            self.atlas
                                .as_ref()
                                .and_then(|a| a.leap_search(&format!("MMSI{imo}")).ok().flatten())
                        })
                } else {
                    None
                };
                if atlas_hit.is_none() {
                    atlas_hit = self
                        .atlas
                        .as_ref()
                        .and_then(|a| a.leap_search(&pin.label).ok().flatten());
                }

                if let Some(ref hit) = atlas_hit {
                    let flag = hit.flag_iso2.as_deref().unwrap_or("EU");
                    let mou = self
                        .atlas
                        .as_ref()
                        .and_then(|a| a.store().get_country_by_iso2(flag).ok().flatten())
                        .map(|c| c.paris_mou_list.as_str().to_string())
                        .unwrap_or_else(|| "White List".to_string());
                    lines.push(format!("{} | Paris MoU: {}", hit.secondary_label, mou));

                    if let (Some(atlas), Some(imo)) = (self.atlas.as_ref(), hit.imo) {
                        let orig = AEGEAN_PORTS[self.route_start_idx].unlocode;
                        let dest = AEGEAN_PORTS[self.route_end_idx].unlocode;
                        if let Ok(Some((suit, _))) = atlas.evaluate_vessel_on_ports(imo, orig, dest)
                        {
                            let tce = suit.net_tce_per_day_cents / 100;
                            lines.push(if tr {
                                format!(
                                    "Sefer {orig}->{dest}: {} | Net TCE {tce} EUR/gun",
                                    if suit.all_gates_passed {
                                        "4/4 Uygun"
                                    } else {
                                        "Kontrol Gerekli"
                                    }
                                )
                            } else {
                                format!(
                                    "Route {orig}->{dest}: {} | Net TCE {tce} EUR/day",
                                    if suit.all_gates_passed {
                                        "4/4 Cleared"
                                    } else {
                                        "Review Required"
                                    }
                                )
                            });
                        }
                    }
                } else {
                    let th =
                        caelus_core::maritime_regulations_2026::evaluate_thetis_equasis_profile(
                            "EU",
                            caelus_core::maritime_regulations_2026::ParisMouWgbList::White,
                            true,
                            1,
                            0,
                        );
                    lines.push(if tr {
                        format!(
                            "Bayrak Kontrolu: {} (Skor {})",
                            th.company_risk_tier, th.equasis_company_performance_score
                        )
                    } else {
                        format!(
                            "PSC Profile: {} (Score {})",
                            th.company_risk_tier, th.equasis_company_performance_score
                        )
                    });
                }

                // GLEIF LEI Ownership + S-124 Warning Check
                let gleif_count = self.load_cached_gleif_entities().len();
                let sanctioned_gleif = self
                    .load_cached_gleif_entities()
                    .iter()
                    .find(|g| {
                        g.sanctioned
                            || pin
                                .label
                                .to_ascii_lowercase()
                                .contains(&g.legal_name.to_ascii_lowercase())
                    })
                    .map(|g| format!("{} ({}, sanct={})", g.legal_name, g.lei, g.sanctioned));
                let s124 = caelus_atlas::s100_hydrography::query_active_s124_warnings(
                    pin.lat_deg,
                    pin.lon_deg,
                );
                lines.push(match sanctioned_gleif {
                    Some(g_txt) => format!("GLEIF LEI: {g_txt} | S-124: {} uyari", s124.len()),
                    None => format!(
                        "GLEIF LEI: {gleif_count} kurum tarandi (Temiz) | S-124: {}",
                        s124.len()
                    ),
                });
            }
            FeedKind::OpenSkyAegean => {
                let border =
                    caelus_core::passenger_hub_intermodal::compute_ees_etias_dtc_turnaround(
                        &caelus_core::passenger_hub_intermodal::BorderControlParams::default(),
                    );
                let air_sea = caelus_core::passenger_hub_intermodal::evaluate_opensky_air_sea_risk(
                    &caelus_core::passenger_hub_intermodal::OpenSkyAirSeaInput {
                        flight_callsign: pin.code.clone(),
                        airport_iata: "ADB".to_string(),
                        destination_port_unlocode: AEGEAN_PORTS[self.route_end_idx]
                            .unlocode
                            .to_string(),
                        scheduled_buffer_min: 75.0,
                        opensky_delay_min: 18.0,
                        road_transfer_min: 34.0,
                        baggage_and_ees_min: border.total_passenger_clearance_min,
                        connecting_pax: 16,
                    },
                );
                lines.push(if tr {
                    format!(
                        "Hava-Deniz Aktarma ({}): pay {:.1} dk | Kacirma %{:.0}",
                        air_sea.flight_callsign,
                        air_sea.net_margin_min,
                        air_sea.miss_probability * 100.0
                    )
                } else {
                    format!(
                        "Air-Sea Transfer ({}): margin {:.1}m | Miss %{:.0}",
                        air_sea.flight_callsign,
                        air_sea.net_margin_min,
                        air_sea.miss_probability * 100.0
                    )
                });
            }
            FeedKind::CelesTrak => {
                let risk = caelus_ingest::ocean_sar_space::evaluate_space_weather_gnss_ais_risk(
                    &pin.code,
                    self.swpc_kp,
                    0.18,
                );
                lines.push(if tr {
                    format!(
                        "SWPC Kp {:.1} | Uydu Konum Sapmasi {:.1} m | AIS Kaybi %{:.1}",
                        risk.kp_index, risk.gnss_drift_m, risk.ais_slot_loss_pct
                    )
                } else {
                    format!(
                        "SWPC Kp {:.1} | GNSS Drift {:.1} m | AIS Loss %{:.1}",
                        risk.kp_index, risk.gnss_drift_m, risk.ais_slot_loss_pct
                    )
                });
            }
            FeedKind::UsgsQuake | FeedKind::NasaEonet => {
                let dest = &AEGEAN_PORTS[self.route_end_idx];
                let tsunami = caelus_ingest::ocean_sar_space::evaluate_usgs_neamtws_tsunami(
                    &pin.code,
                    pin.lat_deg,
                    pin.lon_deg,
                    5.6,
                    (-alt_km).max(10.0),
                    dest.name,
                    dest.lat_deg,
                    dest.lon_deg,
                );
                let s124 = caelus_atlas::s100_hydrography::query_active_s124_warnings(
                    pin.lat_deg,
                    pin.lon_deg,
                );
                lines.push(format!("{} | S-124: {} uyari", tsunami.message, s124.len()));
            }
            _ => {}
        }

        lines
    }

    /// Commits a search or Zero-Form text snippet on `Enter`, falling back to streaming
    /// UN/LOCODE + SMDG index and deterministic charterparty/Blue Card ingestion.
    pub fn apply_leap_commit(&mut self, query: &str, instant_snap: bool) {
        self.apply_leap_query(query, instant_snap);
        let q = query.trim();
        if q.is_empty() {
            return;
        }
        let no_match = self.leap_status == "Eslesme yok" || self.leap_status == "No match";
        if no_match {
            let locodes = search_unlocode_streaming(None, q, 1);
            let smdgs = search_smdg_streaming(None, q, 1);
            if let Some(entry) = locodes.first() {
                if let (Some(lat), Some(lon)) = (entry.lat_deg, entry.lon_deg) {
                    self.begin_camera_flight(lat, lon, instant_snap);
                }
                let smdg_tag = smdgs
                    .first()
                    .map(|t| format!(" | {}", t.terminal_code))
                    .unwrap_or_default();
                self.leap_status = format!("{} ({}){}", entry.name, entry.unlocode, smdg_tag);
                self.needs_redraw = true;
            } else if let Some(term) = smdgs.first() {
                self.leap_status = format!("{} ({})", term.facility_name, term.terminal_code);
                self.needs_redraw = true;
            } else if q.len() >= 8 {
                self.apply_zero_form_document(q);
            }
        }
    }

    /// Pins the active corridor evaluation into persistent state (`PinnedDossier`).
    pub fn pin_current_dossier(&mut self) {
        if self.pinned_dossiers.len() >= 16 {
            self.pinned_dossiers.remove(0);
        }
        let idx = self.pinned_dossiers.len() + 1;
        let dos = PinnedDossier {
            id: format!("DOS-{idx:03}"),
            title: format!(
                "{} @ {:.1}kn",
                self.snapshot.feasibility.corridor_code, self.speed_knots
            ),
            corridor_code: self.snapshot.feasibility.corridor_code.to_string(),
            created_tx_ms: (self.snapshot.generation as i64) * 1000,
            pinned_npv_keur: i64::from(self.monthly_savings_keur) * 12,
            pinned_action: format!("{:?}", self.snapshot.ai_action),
            notes: if self.backup_pier_b { "PierB" } else { "PierA" }.to_string(),
        };
        self.pinned_dossiers.push(dos);
        let desk = XtdbDeskStateSnapshot {
            schema_version: 1,
            saved_tx_ms: (self.snapshot.generation as i64) * 1000,
            active_corridor: self.snapshot.feasibility.corridor_code.to_string(),
            backup_pier_b: self.backup_pier_b,
            pinned_dossiers: self.pinned_dossiers.clone(),
        };
        let _ = save_desk_snapshot(&default_desk_snapshot_path(), &desk);
        self.needs_redraw = true;
    }

    pub fn toggle_xtdb_compare(&mut self) {
        self.xtdb_compare_active = !self.xtdb_compare_active;
        self.needs_redraw = true;
    }

    pub fn toggle_shisa_kanko_sign(&mut self) {
        if self.glass_stage == GlassWallStage::FieldMission {
            self.shisa_kanko_signed = !self.shisa_kanko_signed;
        } else {
            self.shisa_kanko_signed = false;
        }
        self.needs_redraw = true;
    }

    /// Runs `caelus_ai` purely on demand (`Load-on-Use / Drop` + worker thread `catch_unwind`),
    /// grounded in Oxigraph SPO SPARQL, historical log entries, and 60s Proof-to-Prose.
    pub fn submit_briefing_query_on_demand(&mut self, query: &str) {
        let tr = self.locale == Locale::Tr;
        let port_nodes = caelus_graph::spo_store::query_sparql_summary(
            &self.pinned_dossiers,
            "SELECT ?p ?code WHERE { ?p <urn:caelus:prop:unlocode> ?code . }",
        )
        .unwrap_or(AEGEAN_PORTS.len());
        let xtdb_path =
            caelus_atlas::leap_search::resolve_atlas_data_path("atlas_mmap/xtdb_bitemporal.rkyv");
        let hist_events = BitemporalEventLog::load_or_new(&xtdb_path)
            .map(|l| l.events.len())
            .unwrap_or(0);
        let handover = caelus_mcp::generate_proof_to_prose_60s(
            &self.snapshot,
            self.locale7,
            self.pinned_dossiers.len(),
            self.shisa_kanko_signed,
            self.glass_stage,
        );

        let req = caelus_ai::AiQueryRequest {
            model: caelus_ai::AiTextModelKind::BitNetB158_2B,
            locale: if tr {
                "tr".to_string()
            } else {
                "en".to_string()
            },
            prompt: if query.trim().is_empty() {
                "ozet".to_string()
            } else {
                query.trim().to_string()
            },
            storm_active: self.storm_drill,
            pier_b_active: self.backup_pier_b,
            enforce_json_gbnf: false,
            simulate_panic: false,
        };
        let ai_reply = match caelus_ai::run_ephemeral_query_guarded(req) {
            Ok(resp) => resp.text,
            Err(_) => advisor_briefing(self.locale, query).to_string(),
        };
        let has_local_weights = std::path::Path::new("models/bitnet-b1.58-2b.safetensors").exists()
            || std::path::Path::new("models/lfm2.5-1.2b.gguf").exists();
        self.briefing_reply = if has_local_weights {
            format!(
                "{ai_reply} ({port_nodes} liman, {hist_events} kayit) | {}",
                handover.headline
            )
        } else if tr {
            format!(
                "{ai_reply} | Ag: {port_nodes} liman, {hist_events} gecmis kayit [ Yerel model: models/bitnet-b1.58-2b.safetensors ]"
            )
        } else {
            format!(
                "{ai_reply} | Graph: {port_nodes} ports, {hist_events} history [ Local weights: models/bitnet-b1.58-2b.safetensors ]"
            )
        };
        if !has_local_weights {
            let notice = if tr {
                "Yerel dil modeli indirilebilir: models/bitnet-b1.58-2b.safetensors (yerlesik kuralli danisman aktif)"
            } else {
                "Local model path: models/bitnet-b1.58-2b.safetensors (deterministic advisor active)"
            };
            self.show_toast(notice, false);
        }
        self.needs_redraw = true;
    }

    /// Runs speech/voice briefing purely on demand (`Whisper` + `Drop` -> zero resident RAM).
    pub fn run_voice_briefing_on_demand(&mut self) {
        let tr = self.locale == Locale::Tr;
        let samples: Vec<f32> = (0..64)
            .map(|i| (((i as f32) * 0.25).sin()) * if self.storm_drill { 0.45 } else { 0.18 })
            .collect();
        let req = caelus_ai::AiSpeechRequest {
            model: caelus_ai::AiSpeechModelKind::WhisperSmall,
            audio_samples: samples,
            rag_context_hint: format!(
                "{} {}",
                self.snapshot.feasibility.corridor_code, self.briefing_query
            ),
            locale: if tr {
                "tr".to_string()
            } else {
                "en".to_string()
            },
        };
        let handover = caelus_mcp::generate_proof_to_prose_60s(
            &self.snapshot,
            self.locale7,
            self.pinned_dossiers.len(),
            self.shisa_kanko_signed,
            self.glass_stage,
        );
        let speech_text = match caelus_ai::run_ephemeral_speech_guarded(req) {
            Ok(resp) => resp.grounded_reply,
            Err(_) => handover.headline.clone(),
        };
        let has_speech_weights = std::path::Path::new("models/whisper-small.safetensors").exists();
        self.briefing_reply = format!("{speech_text} | {}", handover.headline);
        let toast = if has_speech_weights {
            if tr {
                "Sesli vardiya ozeti hazirlandi".to_string()
            } else {
                "Voice shift brief ready".to_string()
            }
        } else if tr {
            "Sesli brifing hazir (yerel ses modeli: models/whisper-small.safetensors)".to_string()
        } else {
            "Voice brief ready (local model path: models/whisper-small.safetensors)".to_string()
        };
        self.show_toast(toast, false);
        self.needs_redraw = true;
    }

    /// Computes weather-safe diversion route using active inference, hydromech, and 4-gate suitability.
    pub fn trigger_divert_to_shelter_port(&mut self) {
        let tr = self.locale == Locale::Tr;
        let wave_m = self
            .marine_wave_m
            .unwrap_or(if self.storm_drill { 2.8 } else { 1.4 });
        let mut agent = caelus_core::active_inference::ActiveInferenceAgent::default();
        agent.infer_state([
            (wave_m / 4.0).clamp(0.05, 0.99),
            if self.storm_drill { 0.72 } else { 0.25 },
            (self.swpc_kp / 9.0).clamp(0.05, 0.95),
        ]);
        let (_best, _evals) = agent.select_action();
        let divert_eval = agent
            .evaluate_action(caelus_core::active_inference::MaritimeAction::DivertToShelterPort);

        let shelter_idx = if self.route_end_idx == 0 { 2 } else { 0 };
        let from_port = &AEGEAN_PORTS[self.route_start_idx % AEGEAN_PORTS.len()];
        let shelter_port = &AEGEAN_PORTS[shelter_idx % AEGEAN_PORTS.len()];
        let (dist_nm, _) = caelus_core::domain::haversine_distance_nm_km(
            from_port.lat_deg,
            from_port.lon_deg,
            shelter_port.lat_deg,
            shelter_port.lon_deg,
        );
        let hydro = caelus_core::hydromech::compute_cmems_hydromech_voyage(
            dist_nm.max(12.0),
            42.0,
            self.speed_knots,
            caelus_core::hydromech::VesselHydroParams::default(),
            caelus_core::hydromech::CmemsPhy001024Cell {
                lat_deg: shelter_port.lat_deg,
                lon_deg: shelter_port.lon_deg,
                uo_east_ms: -0.22,
                vo_north_ms: 0.18,
                sst_celsius: 19.4,
            },
            caelus_core::hydromech::CmemsWav001027Cell {
                hs_m: wave_m,
                tp_s: 7.2,
                mean_dir_from_deg: 295.0,
            },
            None,
        );
        let vessel_in = caelus_core::vessel_route_matcher::VesselMatchInput {
            imo: 9_552_070,
            mmsi: 271_045_120,
            flag_iso2: *b"TR",
            gt: 1850,
            dwt_tons: 950,
            loa_mm: 72_000,
            beam_mm: 14_500,
            air_draft_mm: 16_000,
            active_draft_mm: 3_600,
            service_speed_centikn: (self.speed_knots * 100.0).round() as u32,
            block_coeff_bp: 6200,
            teu: 0,
            lane_meters: 0,
            pax_capacity: 420,
            main_engine_kw: 2600,
            aux_gen_kw: 320,
            sfoc_dg_kwh: 1950,
            nox_tier: 2,
            fuel_kind: caelus_core::vessel_route_matcher::FuelKindCode::Mgo,
            scrubber_fitted: false,
            ops_ready: true,
            is_oil_tanker: false,
            is_passenger_vessel: true,
            is_hazmat_cargo: false,
            iacs_member: true,
            class_in_class: true,
            conditions_of_class: 0,
            survey_overdue: false,
            ig_or_turk_pi: true,
            feb20_blue_card_active: true,
            bunker_blue_card: true,
            clc92_blue_card: false,
            wrc_blue_card: true,
            athens_blue_card: true,
            jwc_war_risk_active: true,
            psc_banned: false,
            opensanctions_flagged: false,
            cii_rating: 2,
            daily_opex_cents: 420_000,
        };
        let route_spec = caelus_core::vessel_route_matcher::RouteMatchSpec {
            origin_country_iso2: *b"TR",
            dest_country_iso2: *b"TR",
            distance_nm_milli: (dist_nm.max(12.0) * 1000.0).round() as u32,
            min_channel_depth_mm: ((shelter_port.depth_m * 1000.0).round() as u32).max(6500),
            required_ukc_mm: 1200,
            wave_heave_mm: (wave_m * 350.0).round() as u32,
            max_berth_loa_mm: 120_000,
            max_berth_beam_mm: 24_000,
            min_air_draft_limit_mm: 40_000,
            min_teu: 0,
            min_lane_meters: 0,
            min_pax: 200,
            min_dwt_tons: 400,
            require_iacs: true,
            require_ig_or_turk_pi: true,
            max_conditions_of_class: 1,
            in_jwc_war_zone: false,
            enforce_cabotage: false,
            eu_eea_cabotage_open: true,
            in_sox_eca: false,
            in_nox_eca: false,
            strait: caelus_core::vessel_route_matcher::StraitRegime::None,
            reject_cii_e: true,
            port_ops_available: true,
            port_turnaround_hours: 3,
            gross_freight_cents: 1_850_000,
            port_dues_cents: 120_000,
            strait_tolls_cents: 0,
            bunker_price_cents_per_ton: 68_000,
            ets_price_cents_per_ton: 7_200,
            ets_scope_bp: 5_000,
        };
        let suit = caelus_core::vessel_route_matcher::evaluate_four_gate_suitability(
            &vessel_in,
            &route_spec,
        );
        self.backup_pier_b = true;
        self.route_end_idx = shelter_idx;
        self.fly_to_target(
            shelter_port.lat_deg,
            shelter_port.lon_deg,
            self.zoom.max(5.2),
            self.camera_tilt_deg.max(34.0),
        );
        self.submit_params_if_changed();
        let ukc_cm = suit.ukc_margin_mm / 10;
        let safety_pct = ((1.0 - divert_eval.risk.clamp(0.0, 1.0)) * 100.0).round() as u32;
        let msg = if tr {
            format!(
                "Siginma rotasi -> {} | ETA {:.1} sa | Yakit {:.2} mt | UKC {} cm | Risk marji %{}",
                shelter_port.unlocode, hydro.eta_hours, hydro.total_fuel_mt, ukc_cm, safety_pct
            )
        } else {
            format!(
                "Diverting -> {} | ETA {:.1} h | Fuel {:.2} mt | UKC {} cm | Margin {}%",
                shelter_port.unlocode, hydro.eta_hours, hydro.total_fuel_mt, ukc_cm, safety_pct
            )
        };
        self.show_toast(msg, !suit.all_gates_passed);
    }

    /// Computes game-theoretic port-call slot timing and exports DCSA Port Call 2.0 JIT JSON.
    pub fn run_slot_nash_and_export_dcsa(&mut self) {
        let tr = self.locale == Locale::Tr;
        let cfr = caelus_core::topos_game::solve_port_call_cfr_equilibrium(
            if self.storm_drill { 0.78 } else { 0.46 },
            640.0 + self.what_if.bunker_delta_usd_mt,
            18.0,
            64,
        );
        let coalition = caelus_core::topos_game::solve_topos_coalition([
            caelus_core::topos_game::OperatorPayoff {
                name: "FerryLine",
                solo_value_keur: 185.0,
                coalition_synergy_keur: 42.0,
                risk_exposure: 0.32,
            },
            caelus_core::topos_game::OperatorPayoff {
                name: "TerminalAuthority",
                solo_value_keur: 140.0,
                coalition_synergy_keur: 36.0,
                risk_exposure: 0.24,
            },
            caelus_core::topos_game::OperatorPayoff {
                name: "PortShuttle",
                solo_value_keur: 96.0,
                coalition_synergy_keur: 28.0,
                risk_exposure: 0.18,
            },
        ]);
        let dest = &AEGEAN_PORTS[self.route_end_idx % AEGEAN_PORTS.len()];
        let slot = caelus_core::topos_game::build_dcsa_pco_jit_slot(
            dest.unlocode,
            if self.backup_pier_b {
                "BERTH-B2"
            } else {
                "BERTH-A1"
            },
            "9552070",
            "2026-05-15T14:00:00Z",
            "2026-05-15T14:35:00Z",
            (self.speed_knots + self.what_if.speed_delta_kn).clamp(8.5, 20.0),
            &cfr,
        );
        let json = caelus_core::topos_game::format_dcsa_pco_jit_json(&slot);
        let out_path = caelus_atlas::leap_search::resolve_atlas_data_path(
            "offline_cache/transit/dcsa_pc20_jit_slot.json",
        );
        let write_ok = caelus_ingest::feeds::write_bytes_atomic(&out_path, json.as_bytes()).is_ok();
        self.speed_knots = slot.recommended_sog_kn.clamp(8.0, 22.0);
        self.submit_params_if_changed();
        let msg = if tr {
            format!(
                "DCSA yanasim plani kaydedildi ({} {} @ {:.1} kn) | Yakit -%{:.1} | Refah {:.0}k EUR",
                dest.unlocode,
                slot.berth_id,
                slot.recommended_sog_kn,
                cfr.fuel_burn_saving_pct,
                coalition.nash_welfare_keur
            )
        } else {
            format!(
                "DCSA berth slot saved ({} {} @ {:.1} kn) | Fuel -{:.1}% | Welfare {:.0}k EUR",
                dest.unlocode,
                slot.berth_id,
                slot.recommended_sog_kn,
                cfr.fuel_burn_saving_pct,
                coalition.nash_welfare_keur
            )
        };
        self.show_toast(msg, !write_ok);
    }

    /// Evaluates EU ETS 100%, IMO CII, FuelEU, & MSW/FAL pre-arrival clearance and exports JSON.
    pub fn export_compliance_msw_2026_json(&mut self) {
        let tr = self.locale == Locale::Tr;
        let dest = &AEGEAN_PORTS[self.route_end_idx % AEGEAN_PORTS.len()];
        let ets_in = caelus_core::maritime_regulations_2026::EuEts2026Input {
            reporting_year: 2026,
            scope:
                caelus_core::maritime_regulations_2026::EtsVoyageScope::ExtraEeaInboundOutbound50Pct,
            fuel_consumed_mt: 14.5,
            ef_co2_t_per_t: 3.206,
            ef_ch4_t_per_t: 0.0002,
            ef_n2o_t_per_t: 0.00018,
            eua_price_eur_per_mt: 74.0,
        };
        let cii = caelus_core::maritime_regulations_2026::evaluate_imo_cii_mepc400(
            2026,
            46_487_000.0,
            1850.0,
            240.0,
            108.0,
            0,
        );
        let mass_ebp = caelus_core::maritime_regulations_2026::build_mass_ebp_audit_record(
            "9552070",
            caelus_core::maritime_regulations_2026::MassAutonomyDegree::DegreeOneCrewWithDecisionSupport,
            "EBP-2026-AEGEAN-01",
            true,
            420,
            true,
        );
        let emswe_msw = caelus_core::maritime_regulations_2026::evaluate_emswe_msw_prearrival(
            dest.unlocode,
            "9552070",
            "2026-05-15T14:00:00Z",
            true,
            true,
            true,
            24,
            true,
        );
        let thetis = caelus_core::maritime_regulations_2026::evaluate_thetis_equasis_profile(
            "TR",
            caelus_core::maritime_regulations_2026::ParisMouWgbList::White,
            true,
            0,
            0,
        );
        let cyber_in = caelus_core::maritime_regulations_2026::IacsUrE26E27Input::default();
        let report = caelus_core::maritime_regulations_2026::evaluate_maritime_regulations_2026(
            &ets_in, cii, mass_ebp, emswe_msw, thetis, &cyber_in,
        );
        let comp = self.snapshot.compliance;
        let payload = serde_json::json!({
            "unlocode": dest.unlocode,
            "corridor": self.snapshot.feasibility.corridor_code,
            "eu_ets_2026_eur": (report.eu_ets.allowance_cost_eur * 100.0).round() / 100.0,
            "chargeable_co2e_mt": (report.eu_ets.chargeable_co2e_mt * 100.0).round() / 100.0,
            "imo_cii_grade": format!("{:?}", report.imo_cii.grade),
            "fueleu_balance_eur": comp.fueleu_balance_eur,
            "wtw_gco2_mj": comp.wtw_intensity_gco2_mj,
            "msw_ready_for_port_clearance": report.emswe_msw.msw_ready_for_port_clearance,
            "fal_forms": ["FAL-1", "FAL-5", "FAL-6"],
            "paris_mou_list": format!("{:?}", report.thetis_equasis.wgb_list),
            "network_resilience_pct": report.cyber_e26_e27.readiness_pct,
            "full_dispatch_clearance": report.full_dispatch_clearance,
            "audit_digest": report.mass_ebp.audit_digest,
        });
        let out_path = caelus_atlas::leap_search::resolve_atlas_data_path(
            "offline_cache/sanctions/eu_ets_cii_fueleu_msw_2026.json",
        );
        let write_ok = serde_json::to_vec_pretty(&payload)
            .ok()
            .and_then(|bytes| caelus_ingest::feeds::write_bytes_atomic(&out_path, &bytes).ok())
            .is_some();
        let msg = if tr {
            format!(
                "Liman bildirimi kaydedildi ({}) | ETS {:.0} EUR | CII {:?} | FuelEU {:+.0} EUR",
                dest.unlocode,
                report.eu_ets.allowance_cost_eur,
                report.imo_cii.grade,
                comp.fueleu_balance_eur
            )
        } else {
            format!(
                "Port clearance JSON saved ({}) | ETS {:.0} EUR | CII {:?} | FuelEU {:+.0} EUR",
                dest.unlocode,
                report.eu_ets.allowance_cost_eur,
                report.imo_cii.grade,
                comp.fueleu_balance_eur
            )
        };
        self.show_toast(msg, !write_ok);
    }

    pub fn recompute_hub_des(&mut self) {
        self.last_hub_sim = caelus_core::passenger_hub_intermodal::simulate_terminal_flow_twin_des(
            &self.hub_sim_cfg,
        );
        self.needs_redraw = true;
    }

    pub fn project_3d(&self, lat_deg: f64, lon_deg: f64, alt_m: f64) -> Option<Pos2f> {
        let radius = 1.0038 + (alt_m as f32 / 6_371_000.0).clamp(0.0, 0.45);
        let wp = lat_lon_alt_to_vec3(lat_deg, lon_deg, radius);
        self.camera_4d()
            .project_world_to_screen(wp, self.globe_rect)
    }

    pub fn handle_hit_action(&mut self, action: HitAction) {
        match action {
            HitAction::SelectLens(lens) => {
                self.lens = lens;
                self.focus_field = FocusField::None;
            }
            HitAction::ApplyPreset(p) => self.apply_preset(p),
            HitAction::TogglePierB => {
                self.backup_pier_b = !self.backup_pier_b;
                self.submit_params_if_changed();
            }
            HitAction::ToggleStormDrill => {
                self.storm_drill = !self.storm_drill;
                self.submit_params_if_changed();
            }
            HitAction::ToggleTheme => self.theme = self.theme.toggled(),
            HitAction::ToggleLocale => {
                self.cycle_locale7();
            }
            HitAction::SelectCorridor(c) => {
                self.corridor = c;
                self.submit_params_if_changed();
            }
            HitAction::AdjustOutlay(delta) => {
                let next = (self.outlay_keur as i32 + delta).clamp(60, 600) as u32;
                self.outlay_keur = next;
                self.submit_params_if_changed();
            }
            HitAction::AdjustSavings(delta) => {
                let next = (self.monthly_savings_keur as i32 + delta).clamp(6, 40) as u32;
                self.monthly_savings_keur = next;
                self.submit_params_if_changed();
            }
            HitAction::AdjustSpeed(delta) => {
                self.speed_knots = (self.speed_knots + delta).clamp(8.0, 22.0);
                self.submit_params_if_changed();
            }
            HitAction::ToggleWorker(kind) => {
                if kind == OnDemandWorkerKind::RerunBrush4d {
                    self.trigger_dive_twin_3d();
                } else {
                    let started = self.workers.toggle(kind, self.locale);
                    if !started {
                        match kind {
                            OnDemandWorkerKind::KokoroKira3dReport => {
                                self.run_voice_briefing_on_demand();
                            }
                            OnDemandWorkerKind::Sp1Z3Prover => {
                                let verified = caelus_mcp::z3_gate::verify_z3_policy_file(None);
                                let msg = if self.locale == Locale::Tr {
                                    if verified {
                                        "Guvenlik kurali dogrulandi ve aktif".to_string()
                                    } else {
                                        "Guvenlik kurali dosyasi bulunamadi".to_string()
                                    }
                                } else if verified {
                                    "Safety policy rules verified active".to_string()
                                } else {
                                    "Safety policy file missing".to_string()
                                };
                                self.show_toast(msg, !verified);
                            }
                            OnDemandWorkerKind::GStreamerRtspProjection => {
                                let dest = &AEGEAN_PORTS[self.route_end_idx % AEGEAN_PORTS.len()];
                                let payload = caelus_mcp::encode_lattice_track_proto(
                                    &caelus_mcp::LatticeEntityTrack {
                                        entity_id: self
                                            .snapshot
                                            .feasibility
                                            .corridor_code
                                            .to_string(),
                                        lat_e7: (dest.lat_deg * 1e7) as i32,
                                        lon_e7: (dest.lon_deg * 1e7) as i32,
                                        hae_cm: 0,
                                        vn_cms: 0,
                                        ve_cms: 0,
                                        sensor_source: "CAELUS_UI".to_string(),
                                        threat_classification: if self.storm_drill {
                                            "STORM".to_string()
                                        } else {
                                            "NOMINAL".to_string()
                                        },
                                        timestamp_ms: self.ingest_snapshot.epoch_unix_s * 1000,
                                    },
                                );
                                let bundle = caelus_mcp::DtnBundleV7::new(
                                    &format!("relay-{}", self.snapshot.generation),
                                    "eid://caelus/ui",
                                    "eid://caelus/daemon",
                                    self.ingest_snapshot.epoch_unix_s * 1000,
                                    300_000,
                                    payload,
                                );
                                let mut queue = caelus_mcp::DtnStoreAndForwardQueue::new(8);
                                queue.enqueue(bundle);
                                let msg = if self.locale == Locale::Tr {
                                    format!(
                                        "Uydu yedek paketi hazir ({} paket) | Canli kamera beklemede",
                                        queue.len()
                                    )
                                } else {
                                    format!(
                                        "Store-and-forward relay queued ({} packet) | Camera standby",
                                        queue.len()
                                    )
                                };
                                self.show_toast(msg, false);
                            }
                            OnDemandWorkerKind::RerunBrush4d => {}
                        }
                    }
                }
            }
            HitAction::FocusBriefing => {
                self.focus_field = FocusField::Briefing;
                self.leap_open = false;
            }
            HitAction::SelectPort(idx) => {
                self.route_start_idx = self.route_end_idx;
                self.route_end_idx = idx;
                let p = &AEGEAN_PORTS[idx % AEGEAN_PORTS.len()];
                self.selected_live_pin = Some(SelectedLivePin {
                    code: p.unlocode.to_string(),
                    label: p.name.to_string(),
                    lat_deg: p.lat_deg,
                    lon_deg: p.lon_deg,
                    alt_m: 0.0,
                    speed_knots: 0.0,
                    heading_deg: 0.0,
                    source_name: "UN/LOCODE + IHO S-100".to_string(),
                    observed_unix_s: self.ingest_snapshot.epoch_unix_s,
                    feed_kind: FeedKind::DigitrafficAis,
                });
                self.selected_storm_cone = None;
                self.pin_receipt_open = false;
            }
            HitAction::RadialSector(sector) => {
                self.apply_radial_sector(sector);
                self.radial_open = false;
            }
            HitAction::PromoteGlassWall => {
                self.glass_stage = self.glass_stage.promote_one_way();
            }
            HitAction::PinDossier => self.pin_current_dossier(),
            HitAction::ToggleXtdbCompare => self.toggle_xtdb_compare(),
            HitAction::ToggleShisaSign => self.toggle_shisa_kanko_sign(),
            HitAction::SelectDecisionOption(idx) => {
                self.selected_decision_idx = idx.min(2);
            }
            HitAction::ResetWhatIf => {
                self.what_if = WhatIfSliders::default();
            }
            HitAction::ToggleReceipt => {
                self.receipt_open = !self.receipt_open;
            }
            HitAction::ToggleWhoCheck(idx) => {
                if idx < 3 {
                    self.who_checks[idx] = !self.who_checks[idx];
                }
            }
            HitAction::ToggleRehearsal => {
                self.toggle_rehearsal_mode();
            }
            HitAction::ToggleHandover => {
                self.handover_open = !self.handover_open;
            }
            HitAction::ToggleCaptainBrief => {
                self.captain_brief_open = !self.captain_brief_open;
            }
            HitAction::DropSpatialPin => {
                self.drop_spatial_pin_at_center();
            }
            HitAction::TriggerUndo => {
                let _ = self.trigger_undo();
            }
            HitAction::TimePlay => {
                self.time_playing = true;
                self.last_playback_tick = Some(Instant::now());
            }
            HitAction::TimePause => {
                self.time_playing = false;
                self.last_playback_tick = None;
            }
            HitAction::SetTimeSpeed(idx) => {
                self.time_speed_idx = idx.min(2);
            }
            HitAction::JumpLiveT0 => {
                self.time_playing = false;
                self.last_playback_tick = None;
                self.time_hour = 0.0;
                self.submit_params_if_changed();
            }
            HitAction::AdjustTilt(delta) => {
                self.camera_tilt_deg = (self.camera_tilt_deg + delta).clamp(0.0, 72.0);
            }
            HitAction::FocusTarget => {
                self.focus_active_target();
            }
            HitAction::DiveTwin3D => {
                self.trigger_dive_twin_3d();
            }
            HitAction::DismissToast => {
                self.dismiss_toast();
            }
            HitAction::ToggleWorldDive => {
                self.toggle_world_dive();
            }
            HitAction::SelectLivePin(idx) => {
                if let Some((_, pin)) = self.visible_pin_hits.get(idx) {
                    self.selected_live_pin = Some(pin.clone());
                    self.selected_storm_cone = None;
                    self.pin_receipt_open = false;
                }
            }
            HitAction::SelectStormCone(idx) => {
                if let Some((_, cone)) = self.visible_storm_hits.get(idx) {
                    self.selected_storm_cone = Some(cone.clone());
                    self.selected_live_pin = None;
                    self.pin_receipt_open = false;
                }
            }
            HitAction::SelectLeapResult(idx) => {
                self.select_leap_result(idx, false);
            }
            HitAction::ToggleLivePinReceipt => {
                self.pin_receipt_open = !self.pin_receipt_open;
            }
            HitAction::CloseLivePinCard => {
                self.selected_live_pin = None;
                self.selected_storm_cone = None;
                self.pin_receipt_open = false;
            }
            HitAction::TriggerDivertShelter => {
                self.trigger_divert_to_shelter_port();
            }
            HitAction::RunSlotNashDcsa => {
                self.run_slot_nash_and_export_dcsa();
            }
            HitAction::ExportComplianceMswJson => {
                self.export_compliance_msw_2026_json();
            }
            HitAction::AdjustHubPax(delta) => {
                let next = (i32::from(self.hub_sim_cfg.passenger_count) + i32::from(delta))
                    .clamp(50, 1200) as u16;
                self.hub_sim_cfg.passenger_count = next;
                self.recompute_hub_des();
            }
            HitAction::AdjustHubKiosks(delta) => {
                let next = (i16::from(self.hub_sim_cfg.biometric_kiosks) + i16::from(delta))
                    .clamp(2, 16) as u8;
                self.hub_sim_cfg.biometric_kiosks = next;
                self.recompute_hub_des();
            }
            HitAction::ToggleHubDtc => {
                self.hub_sim_cfg.dtc_fast_lane_share =
                    if self.hub_sim_cfg.dtc_fast_lane_share > 0.45 {
                        0.25
                    } else {
                        0.65
                    };
                self.recompute_hub_des();
            }
            HitAction::SubmitBriefingQuery => {
                let q = self.briefing_query.clone();
                self.submit_briefing_query_on_demand(&q);
            }
            HitAction::RunVoiceBriefing => {
                self.run_voice_briefing_on_demand();
            }
        }
        self.needs_redraw = true;
    }

    pub fn cycle_locale7(&mut self) {
        self.locale7 = self.locale7.next();
        self.locale = self.locale7.to_core_locale();
        self.briefing_reply = advisor_briefing(self.locale, &self.briefing_query).to_string();
        self.needs_redraw = true;
    }

    pub fn handle_primary_down(&mut self, pos: Pos2f) {
        self.pointer_pos = pos;
        if self.timeline_bar_rect.contains(pos) {
            self.timeline_drag_active = true;
            self.scrub_timeline_to_x(pos.x);
            return;
        }
        if self.lens == FaaLens::DealFeasibility02 {
            for idx in 0..3 {
                if self.slider_rects[idx].expand(4.0).contains(pos) {
                    self.active_slider_drag = Some(idx);
                    self.handle_whatif_slider_drag(idx, pos.x);
                    return;
                }
            }
            if self.slide_confirm_rect.contains(pos) {
                self.slide_confirm_dragging = true;
                self.handle_slide_confirm_drag(pos.x);
                return;
            }
        }
        let now = Instant::now();
        let is_double_click = self.last_primary_click_at.is_some_and(|prev| {
            now.saturating_duration_since(prev).as_millis() <= 380
                && (pos - self.last_primary_click_pos).length() <= 8.0
        });
        self.last_primary_click_at = Some(now);
        self.last_primary_click_pos = pos;

        if let Some(hit) = self
            .hits
            .iter()
            .rev()
            .find(|h| h.rect.contains(pos))
            .cloned()
        {
            self.handle_hit_action(hit.action.clone());
            if is_double_click {
                match hit.action {
                    HitAction::SelectPort(idx) => {
                        let p = &AEGEAN_PORTS[idx % AEGEAN_PORTS.len()];
                        self.fly_to_target(p.lat_deg, p.lon_deg, self.zoom.max(8.5), 48.0);
                    }
                    HitAction::SelectLivePin(idx) => {
                        if let Some((_, pin)) = self.visible_pin_hits.get(idx) {
                            let (lat, lon) = (pin.lat_deg, pin.lon_deg);
                            self.fly_to_target(lat, lon, self.zoom.max(8.5), 48.0);
                        }
                    }
                    HitAction::SelectStormCone(idx) => {
                        if let Some((_, cone)) = self.visible_storm_hits.get(idx) {
                            let (lat, lon) = (cone.lat_deg, cone.lon_deg);
                            self.fly_to_target(lat, lon, self.zoom.max(4.5), 36.0);
                        }
                    }
                    _ => {}
                }
            }
            return;
        }
        if self.radial_open {
            self.radial_open = false;
            self.needs_redraw = true;
        }
        self.focus_field = FocusField::None;
        if self.globe_rect.contains(pos) {
            if is_double_click {
                if let Some((lat, lon)) = self
                    .camera_4d()
                    .unproject_screen_to_lat_lon(pos, self.globe_rect)
                {
                    let next_zoom = (self.zoom * 1.9).clamp(2.2, 24.0);
                    self.fly_to_target(lat, lon, next_zoom, self.camera_tilt_deg.max(36.0));
                    return;
                }
            }
            self.primary_drag_globe = true;
            self.primary_drag_moved = false;
            self.drag_origin = pos;
        }
    }

    pub fn handle_primary_up(&mut self) {
        if self.primary_drag_globe && !self.primary_drag_moved {
            let click_pos = self.pointer_pos;
            let mut best: Option<(f32, SelectedLivePin)> = None;
            for (pt, pin) in &self.visible_pin_hits {
                let dx = pt.x - click_pos.x;
                let dy = pt.y - click_pos.y;
                let d2 = dx * dx + dy * dy;
                if d2 <= 18.0 * 18.0 && best.as_ref().is_none_or(|(bd, _)| d2 < *bd) {
                    best = Some((d2, pin.clone()));
                }
            }
            if let Some((_, pin)) = best {
                self.selected_live_pin = Some(pin);
                self.selected_storm_cone = None;
                self.pin_receipt_open = false;
                self.needs_redraw = true;
            } else {
                let mut best_cone: Option<(f32, WorldStormCone3D)> = None;
                for (pt, cone) in &self.visible_storm_hits {
                    let dx = pt.x - click_pos.x;
                    let dy = pt.y - click_pos.y;
                    let d2 = dx * dx + dy * dy;
                    if d2 <= 26.0 * 26.0 && best_cone.as_ref().is_none_or(|(bd, _)| d2 < *bd) {
                        best_cone = Some((d2, cone.clone()));
                    }
                }
                if let Some((_, cone)) = best_cone {
                    self.selected_storm_cone = Some(cone);
                    self.selected_live_pin = None;
                    self.pin_receipt_open = false;
                    self.needs_redraw = true;
                }
            }
        }
        self.primary_drag_globe = false;
        self.timeline_drag_active = false;
        self.active_slider_drag = None;
        if self.slide_confirm_dragging {
            if self.slide_confirm_permille >= 960 {
                self.slide_confirm_permille = 1000;
                self.commit_slide_action();
            } else {
                self.slide_confirm_permille = 0;
                self.slide_confirm_dragging = false;
                self.needs_redraw = true;
            }
        }
    }

    pub fn handle_middle_down(&mut self, pos: Pos2f) {
        self.pointer_pos = pos;
        if self.globe_rect.contains(pos) {
            self.orbit_drag_globe = true;
        }
    }

    pub fn handle_middle_up(&mut self) {
        self.orbit_drag_globe = false;
    }

    pub fn handle_secondary_down(&mut self, pos: Pos2f) {
        self.pointer_pos = pos;
        self.secondary_drag_origin = pos;
        self.secondary_drag_moved = false;
        if self.globe_rect.contains(pos) {
            self.secondary_dragging_tilt = true;
        } else {
            self.radial_open = true;
            self.radial_center = pos;
            self.radial_drag_active = true;
        }
        self.needs_redraw = true;
    }

    pub fn handle_secondary_up(&mut self, pos: Pos2f) {
        self.pointer_pos = pos;
        if self.secondary_dragging_tilt {
            self.secondary_dragging_tilt = false;
            if !self.secondary_drag_moved {
                self.radial_open = !self.radial_open;
                self.radial_center = pos;
                self.radial_drag_active = false;
                self.needs_redraw = true;
            }
            return;
        }
        if self.radial_drag_active {
            if let Some(sector) = resolve_radial_sector(pos - self.radial_center, 24.0) {
                self.apply_radial_sector(sector);
                self.radial_open = false;
            }
            self.radial_drag_active = false;
            self.needs_redraw = true;
        }
    }

    pub fn handle_pointer_moved(&mut self, pos: Pos2f) {
        let delta = pos - self.pointer_pos;
        self.pointer_pos = pos;
        if self.timeline_drag_active {
            self.scrub_timeline_to_x(pos.x);
            return;
        }
        if let Some(idx) = self.active_slider_drag {
            self.handle_whatif_slider_drag(idx, pos.x);
            return;
        }
        if self.slide_confirm_dragging {
            self.handle_slide_confirm_drag(pos.x);
            return;
        }
        if self.secondary_dragging_tilt {
            if (pos - self.secondary_drag_origin).length() > 4.0 {
                self.secondary_drag_moved = true;
            }
            if self.secondary_drag_moved {
                self.camera_bearing_deg =
                    (self.camera_bearing_deg + delta.x * 0.38).rem_euclid(360.0);
                if self.camera_bearing_deg > 180.0 {
                    self.camera_bearing_deg -= 360.0;
                }
                self.camera_tilt_deg = (self.camera_tilt_deg - delta.y * 0.34).clamp(0.0, 72.0);
                self.needs_redraw = true;
            }
        } else if self.orbit_drag_globe || (self.primary_drag_globe && self.modifiers_shift) {
            self.camera_bearing_deg = (self.camera_bearing_deg + delta.x * 0.35).rem_euclid(360.0);
            if self.camera_bearing_deg > 180.0 {
                self.camera_bearing_deg -= 360.0;
            }
            self.camera_tilt_deg = (self.camera_tilt_deg - delta.y * 0.30).clamp(0.0, 72.0);
            if (pos - self.drag_origin).length() > 3.0 {
                self.primary_drag_moved = true;
            }
            self.needs_redraw = true;
        } else if self.primary_drag_globe {
            let factor = 0.25 / (self.zoom.min(12.0) as f64);
            self.yaw_deg = Self::wrap_lon_180(self.yaw_deg - (delta.x as f64) * factor);
            self.pitch_deg = (self.pitch_deg + (delta.y as f64) * factor).clamp(-85.0, 85.0);
            self.target_yaw_deg = self.yaw_deg;
            self.target_pitch_deg = self.pitch_deg;
            self.flight_started_at = None;
            self.dive_anim_started = None;
            if (pos - self.drag_origin).length() > 3.0 {
                self.primary_drag_moved = true;
            }
            self.needs_redraw = true;
        } else if self.radial_open {
            self.needs_redraw = true;
        }
    }

    pub fn handle_scroll(&mut self, delta_y: f32) {
        if delta_y.abs() > 0.05 {
            self.zoom = (self.zoom * (1.0 + delta_y * 0.085)).clamp(0.55, 32.0);
            self.needs_redraw = true;
        }
    }

    fn scrub_timeline_to_x(&mut self, x: f32) {
        let r = self.timeline_bar_rect;
        if r.w <= 1.0 {
            return;
        }
        let t = ((x - r.x) / r.w).clamp(0.0, 1.0) as f64;
        self.time_hour = (-24.0 + t * 96.0).round();
        self.submit_params_if_changed();
    }

    /// Collects all visible user-facing UI strings across locales for jargon audit tests.
    #[cfg(test)]
    pub fn collect_visible_ui_strings(&mut self) -> Vec<String> {
        use caelus_core::vessel_compliance::format_captain_agent_briefing;
        use caelus_mcp::generate_proof_to_prose_60s;
        let mut out = Vec::new();
        for loc in Locale7::ALL {
            let core_loc = loc.to_core_locale();
            let desk = self.snapshot.decision_desk(self.what_if, loc);
            out.push(desk.calm_banner.clone());
            out.push(desk.active_headline.clone());
            for opt in &desk.options {
                out.push(opt.title.clone());
                for b in &opt.bullets {
                    out.push(b.clone());
                }
            }
            out.push(desk.ghost_delta.headline.clone());
            out.push(desk.receipt.record_ref.clone());
            out.push(desk.receipt.source_label.clone());
            out.push(desk.receipt.blue_card_summary.clone());
            out.push(desk.receipt.psc_summary.clone());
            out.push(desk.who.q1_who_executes.clone());
            out.push(desk.who.q2_who_affected.clone());
            out.push(desk.who.q3_who_signs.clone());
            out.push(desk.who.pre_mortem_note.clone());

            for key in [
                Wave1Phrase::CalmCockpitHeader,
                Wave1Phrase::OfflineCacheBanner,
                Wave1Phrase::SlideToConfirmPrompt,
                Wave1Phrase::UndoCountdownLabel,
                Wave1Phrase::RehearsalActiveBanner,
                Wave1Phrase::SpatialPinPrompt,
                Wave1Phrase::ZeroFormIngestPrompt,
                Wave1Phrase::ShiftHandoverButton,
                Wave1Phrase::CaptainBriefButton,
                Wave1Phrase::WhatIfSlidersTitle,
                Wave1Phrase::SourceReceiptButton,
                Wave1Phrase::DecisionDeskTitle,
            ] {
                out.push(wave1_phrase(key, loc).to_string());
            }
            for stage in [
                GlassWallStage::PersonalWorkspace,
                GlassWallStage::IncubationShelf,
                GlassWallStage::FieldMission,
            ] {
                out.push(stage.label(loc).to_string());
            }
            let handover = generate_proof_to_prose_60s(
                &self.snapshot,
                loc,
                self.pinned_dossiers.len(),
                self.shisa_kanko_signed,
                self.glass_stage,
            );
            out.push(handover.headline);
            out.push(handover.prose_60s);
            out.push(format_captain_agent_briefing(
                "M/V EGE STAR",
                AEGEAN_PORTS[self.route_end_idx].name,
                &desk,
                &self.snapshot.compliance,
                loc,
            ));
            out.push(advisor_briefing(core_loc, "ozet").to_string());
            for preset in MissionPreset::ALL {
                out.push(preset.label(core_loc).to_string());
            }
        }
        for kind in OnDemandWorkerKind::ALL {
            out.push(kind.label(Locale::Tr).to_string());
            out.push(kind.label(Locale::En).to_string());
        }
        out.push(self.workers.last_status.clone());
        let ts = self
            .ingest_snapshot
            .last_live_utc_s
            .max(self.ingest_snapshot.epoch_unix_s);
        let dt = format_utc_hm(ts);
        out.push(format!("Cevrimdisi Kayit Modu — Son Guncelleme {dt}"));
        out.push(format!("Offline Record Mode — Last Update {dt}"));
        out.push(self.telemetry_status_pill(true).1);
        out.push(self.telemetry_status_pill(false).1);
        out.push("Kaynak Fisi".to_string());
        out.push("Source Receipt".to_string());
        out.push("Danisman Dosyasi".to_string());
        out.push("Advisor Dossier".to_string());
        out.push("Odak [F]".to_string());
        out.push("Focus [F]".to_string());
        out.push("Yanasim Plani JSON".to_string());
        out.push("Export Berth Slot".to_string());
        out.push("Siginma Limani".to_string());
        out.push("Divert Shelter".to_string());
        out.push("Bildirim JSON".to_string());
        out.push("Clearance JSON".to_string());
        out.push("Yolcu -50".to_string());
        out.push("Pax +50".to_string());
        out.push("Hizli Gecis".to_string());
        out.push("Fast Lane".to_string());
        out.push("Sor".to_string());
        out.push("Ses".to_string());
        out.push("Guvenlik kurali dogrulandi ve aktif".to_string());
        out.push("Yerel dil modeli indirilebilir: models/bitnet-b1.58-2b.safetensors".to_string());
        let sample_pin = SelectedLivePin {
            code: "TRSEF".to_string(),
            label: "Seferihisar".to_string(),
            lat_deg: 38.196,
            lon_deg: 26.836,
            alt_m: 0.0,
            speed_knots: 14.0,
            heading_deg: 162.0,
            source_name: "UN/LOCODE".to_string(),
            observed_unix_s: self.ingest_snapshot.epoch_unix_s,
            feed_kind: FeedKind::DigitrafficAis,
        };
        out.extend(self.build_pin_dossier_lines(&sample_pin, true));
        out.extend(self.build_pin_dossier_lines(&sample_pin, false));
        let sample_vessel = SelectedLivePin {
            code: "IMO9552070".to_string(),
            label: "M/V EGE STAR".to_string(),
            lat_deg: 38.05,
            lon_deg: 26.90,
            alt_m: 0.0,
            speed_knots: 14.2,
            heading_deg: 180.0,
            source_name: "Digitraffic".to_string(),
            observed_unix_s: self.ingest_snapshot.epoch_unix_s,
            feed_kind: FeedKind::DigitrafficAis,
        };
        out.extend(self.build_pin_dossier_lines(&sample_vessel, true));
        if let Some(ref toast) = self.toast_message {
            out.push(toast.clone());
        }
        out
    }

    pub fn telemetry_status_pill(&self, tr: bool) -> (TelemetryHealth, String) {
        let s = &self.ingest_snapshot;
        let sea = s.ais_count + s.nmea_count;
        let crisis = s.usgs_count + s.eonet_count;
        let wave_part = self
            .marine_wave_m
            .map(|w| format!(" | {w:.1}m"))
            .unwrap_or_default();
        match self.telemetry_health {
            TelemetryHealth::Live => {
                let text = if tr {
                    format!(
                        "LIVE | {} kaynak D:{} H:{} U:{} K:{} Kp:{:.1}{}",
                        s.live_source_count.max(1),
                        sea,
                        s.opensky_count,
                        s.celestrak_count,
                        crisis,
                        self.swpc_kp,
                        wave_part
                    )
                } else {
                    format!(
                        "LIVE | {} src S:{} A:{} Sp:{} Cr:{} Kp:{:.1}{}",
                        s.live_source_count.max(1),
                        sea,
                        s.opensky_count,
                        s.celestrak_count,
                        crisis,
                        self.swpc_kp,
                        wave_part
                    )
                };
                (TelemetryHealth::Live, text)
            }
            TelemetryHealth::Cached => {
                let ts = s.last_live_utc_s.max(s.epoch_unix_s);
                let dt = format_utc_hm(ts);
                let text = if tr {
                    format!(
                        "CACHED | Onbellek {} kayit — Son {dt} (Kp:{:.1}{})",
                        s.pins.len(),
                        self.swpc_kp,
                        wave_part
                    )
                } else {
                    format!(
                        "CACHED | Cached {} rec — Last {dt} (Kp:{:.1}{})",
                        s.pins.len(),
                        self.swpc_kp,
                        wave_part
                    )
                };
                (TelemetryHealth::Cached, text)
            }
            TelemetryHealth::Offline => {
                let text = if tr {
                    "OFFLINE | Cevrimdisi (Canli akis ve onbellek yok)".to_string()
                } else {
                    "OFFLINE | Disconnected (No live stream or cache)".to_string()
                };
                (TelemetryHealth::Offline, text)
            }
        }
    }

    pub fn build_scene_4d(&self) -> Scene4DState {
        let cam = self.camera_4d();
        Scene4DState::build(
            &self.ingest_snapshot,
            &self.celestrak_elements,
            self.time_hour,
            self.domain,
            &self.snapshot,
            self.what_if,
            self.backup_pier_b,
            self.storm_drill,
            self.route_start_idx,
            self.route_end_idx,
            &cam,
            &self.spatial_pins,
            !cfg!(test),
            self.selected_live_pin.as_ref().map(|p| p.code.as_str()),
        )
    }

    pub fn render_gpu_overlay_pixmap(
        &mut self,
        width: u32,
        height: u32,
        cam: &Camera4D,
        scene: &Scene4DState,
    ) -> &[u8] {
        let w = width.max(64);
        let h = height.max(64);
        let needs_alloc = self
            .overlay_pixmap
            .as_ref()
            .is_none_or(|p| p.width() != w || p.height() != h);
        if needs_alloc {
            self.overlay_pixmap = Pixmap::new(w, h);
        }
        self.hits.clear();
        self.visible_pin_hits.clear();
        self.visible_storm_hits.clear();

        let worksheet_open = self.lens.shows_worksheet();
        let right_w = if worksheet_open { WORKSHEET_WIDTH } else { 0.0 };
        let globe_w = (w as f32 - right_w).max(160.0);
        let globe_h = (h as f32 - BOTTOM_BAR_HEIGHT).max(120.0);
        self.globe_rect = RectF::from_xywh(0.0, 0.0, globe_w, globe_h);

        if let Some(mut pm) = self.overlay_pixmap.take() {
            pm.fill(Color::TRANSPARENT);
            self.render_3d_hud_overlay(&mut pm.as_mut(), w, h, cam, scene);
            self.overlay_pixmap = Some(pm);
        }
        self.needs_redraw = false;
        self.overlay_pixmap.as_ref().map_or(&[], Pixmap::data)
    }

    /// Renders current frame via two-layer `base_globe_cache` + `overlay` + `DirtyRect` compositing.
    pub fn render_to_buffers(
        &mut self,
        width: u32,
        height: u32,
        softbuf_pixels: Option<&mut [u32]>,
    ) -> Vec<DirtyRect> {
        let w = width.max(64);
        let h = height.max(64);
        self.ensure_pixmaps(w, h);
        self.hits.clear();

        let worksheet_open = self.lens.shows_worksheet();
        let right_w = if worksheet_open { WORKSHEET_WIDTH } else { 0.0 };
        let globe_w = (w as f32 - right_w).max(160.0);
        let globe_h = (h as f32 - BOTTOM_BAR_HEIGHT).max(120.0);
        self.globe_rect = RectF::from_xywh(0.0, 0.0, globe_w, globe_h);

        let timeline_parts = *self.timeline();
        let key = self.build_base_globe_key(w, h, worksheet_open, &timeline_parts);
        let base_cache_hit = self.base_cache_key == Some(key);
        self.last_base_cache_hit = base_cache_hit;

        if !base_cache_hit {
            if let (Some(mut base), Some(mut frame)) =
                (self.base_pixmap.take(), self.frame_pixmap.take())
            {
                self.render_base_globe(&mut base.as_mut(), w, h, &timeline_parts);
                frame.data_mut().copy_from_slice(base.data());
                self.base_pixmap = Some(base);
                self.frame_pixmap = Some(frame);
                self.base_cache_key = Some(key);
            }
        } else if let (Some(base), Some(frame)) = (&self.base_pixmap, &mut self.frame_pixmap) {
            for &rect in &self.prev_overlay_rects {
                copy_rect_rgba(base.data(), frame.data_mut(), w, h, rect);
            }
        }

        let mut curr_overlay_rects = Vec::with_capacity(32);
        if let Some(mut frame) = self.frame_pixmap.take() {
            self.render_dynamic_overlay(&mut frame.as_mut(), w, h, &mut curr_overlay_rects);
            self.frame_pixmap = Some(frame);
        }

        let damage = if !base_cache_hit {
            vec![DirtyRect::full(w, h)]
        } else {
            coalesce_dirty_rects(&self.prev_overlay_rects, &curr_overlay_rects, w, h)
        };

        if let (Some(dst_u32), Some(frame)) = (softbuf_pixels, &self.frame_pixmap) {
            let src = frame.data();
            for &d in &damage {
                copy_rgba_to_softbuffer(src, dst_u32, w, h, d);
            }
        }

        self.last_damage_pixels = damage.iter().map(|r| r.pixel_count()).sum();
        self.prev_overlay_rects = curr_overlay_rects;
        self.needs_redraw = false;
        damage
    }

    fn ensure_pixmaps(&mut self, w: u32, h: u32) {
        let needs_alloc = self
            .base_pixmap
            .as_ref()
            .is_none_or(|p| p.width() != w || p.height() != h);
        if needs_alloc {
            self.base_pixmap = Pixmap::new(w, h);
            self.frame_pixmap = Pixmap::new(w, h);
            self.base_cache_key = None;
            self.prev_overlay_rects.clear();
        }
    }
}

pub(super) fn draw_button(
    pm: &mut PixmapMut<'_>,
    app: &mut CaelusApp,
    rect: RectF,
    label: &str,
    action: HitAction,
    active: bool,
    pal: &Palette,
) {
    let bg = if active {
        pal.brass_accent.with_alpha(52)
    } else {
        pal.canvas_bg
    };
    let border = if active {
        pal.brass_accent
    } else {
        pal.panel_border
    };
    fill_rect(pm, rect, bg);
    stroke_rect(pm, rect, if active { 1.4 } else { 1.0 }, border);
    let fg = if active {
        pal.brass_accent
    } else {
        pal.ink_primary
    };
    let (tw, _) = measure_text(label, 1);
    let tx = rect.x + ((rect.w - tw) * 0.5).max(4.0);
    let ty = rect.y + ((rect.h - LINE_HEIGHT as f32) * 0.5).max(2.0);
    draw_text(pm, tx as i32, ty as i32, label, 1, fg, active);
    app.hits.push(HitRegion { rect, action });
}

pub(super) fn fill_rect(pm: &mut PixmapMut<'_>, rect: RectF, color: RgbaColor) {
    if rect.w <= 0.0 || rect.h <= 0.0 {
        return;
    }
    if let Some(sk_rect) = SkiaRect::from_xywh(rect.x, rect.y, rect.w, rect.h) {
        let mut paint = Paint {
            anti_alias: false,
            ..Paint::default()
        };
        paint.set_color(color.to_skia());
        pm.fill_rect(sk_rect, &paint, Transform::identity(), None);
    }
}

pub(super) fn stroke_rect(pm: &mut PixmapMut<'_>, rect: RectF, width: f32, color: RgbaColor) {
    if rect.w <= 0.0 || rect.h <= 0.0 {
        return;
    }
    if let Some(sk_rect) = SkiaRect::from_xywh(rect.x, rect.y, rect.w, rect.h) {
        let mut pb = PathBuilder::new();
        pb.push_rect(sk_rect);
        if let Some(path) = pb.finish() {
            let mut paint = Paint {
                anti_alias: false,
                ..Paint::default()
            };
            paint.set_color(color.to_skia());
            let stroke = Stroke {
                width,
                ..Stroke::default()
            };
            pm.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
        }
    }
}

pub(super) fn fill_circle(pm: &mut PixmapMut<'_>, cx: f32, cy: f32, radius: f32, color: RgbaColor) {
    if let Some(path) = PathBuilder::from_circle(cx, cy, radius.max(0.5)) {
        let mut paint = Paint {
            anti_alias: true,
            ..Paint::default()
        };
        paint.set_color(color.to_skia());
        pm.fill_path(
            &path,
            &paint,
            FillRule::Winding,
            Transform::identity(),
            None,
        );
    }
}

pub(super) fn stroke_circle(
    pm: &mut PixmapMut<'_>,
    cx: f32,
    cy: f32,
    radius: f32,
    width: f32,
    color: RgbaColor,
) {
    if let Some(path) = PathBuilder::from_circle(cx, cy, radius.max(0.5)) {
        let mut paint = Paint {
            anti_alias: true,
            ..Paint::default()
        };
        paint.set_color(color.to_skia());
        let stroke = Stroke {
            width,
            ..Stroke::default()
        };
        pm.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
    }
}

pub(super) fn stroke_polyline(pm: &mut PixmapMut<'_>, pts: &[Pos2f], width: f32, color: RgbaColor) {
    if pts.len() < 2 {
        return;
    }
    let mut pb = PathBuilder::new();
    pb.move_to(pts[0].x, pts[0].y);
    for p in &pts[1..] {
        pb.line_to(p.x, p.y);
    }
    if let Some(path) = pb.finish() {
        let mut paint = Paint {
            anti_alias: true,
            ..Paint::default()
        };
        paint.set_color(color.to_skia());
        let stroke = Stroke {
            width,
            line_cap: LineCap::Round,
            line_join: LineJoin::Round,
            ..Stroke::default()
        };
        pm.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
    }
}

pub(super) fn draw_badge(
    pm: &mut PixmapMut<'_>,
    anchor: Pos2f,
    text: &str,
    bg: RgbaColor,
    fg: RgbaColor,
    border: RgbaColor,
) -> RectF {
    let (tw, th) = measure_text(text, 1);
    let r = RectF::from_xywh(
        anchor.x + 8.0,
        anchor.y - (th + 6.0) * 0.5,
        tw + 10.0,
        th + 6.0,
    );
    fill_rect(pm, r, bg);
    stroke_rect(pm, r, 1.0, border);
    draw_text(
        pm,
        (r.x + 5.0) as i32,
        (r.y + 3.0) as i32,
        text,
        1,
        fg,
        false,
    );
    r
}

pub(super) fn wrap_text(input: &str, max_cols: usize) -> String {
    let mut out = String::new();
    let mut col = 0usize;
    for word in input.split_whitespace() {
        let wlen = word.chars().count();
        if col > 0 && col + 1 + wlen > max_cols {
            out.push('\n');
            col = 0;
        } else if col > 0 {
            out.push(' ');
            col += 1;
        }
        out.push_str(word);
        col += wlen;
    }
    out
}

pub(super) fn push_dirty(out: &mut Vec<DirtyRect>, rect: DirtyRect) {
    if !rect.is_empty() {
        out.push(rect);
    }
}

fn coalesce_dirty_rects(prev: &[DirtyRect], curr: &[DirtyRect], w: u32, h: u32) -> Vec<DirtyRect> {
    let mut all = Vec::with_capacity(prev.len() + curr.len());
    for &r in prev.iter().chain(curr.iter()) {
        if !r.is_empty() {
            let clamped = DirtyRect {
                x: r.x.min(w),
                y: r.y.min(h),
                w: r.w.min(w.saturating_sub(r.x)),
                h: r.h.min(h.saturating_sub(r.y)),
            };
            if !clamped.is_empty() {
                all.push(clamped);
            }
        }
    }
    if all.is_empty() {
        return all;
    }
    if all.len() > 20 {
        let merged = all
            .into_iter()
            .fold(DirtyRect::EMPTY, |acc, r| acc.union(r));
        return vec![merged];
    }
    all
}

fn copy_rect_rgba(src: &[u8], dst: &mut [u8], width: u32, height: u32, rect: DirtyRect) {
    let x0 = rect.x.min(width);
    let y0 = rect.y.min(height);
    let rw = rect.w.min(width.saturating_sub(x0));
    let rh = rect.h.min(height.saturating_sub(y0));
    if rw == 0 || rh == 0 {
        return;
    }
    let stride = (width as usize) * 4;
    let byte_w = (rw as usize) * 4;
    let byte_x = (x0 as usize) * 4;
    for row in y0..(y0 + rh) {
        let start = (row as usize) * stride + byte_x;
        let end = start + byte_w;
        dst[start..end].copy_from_slice(&src[start..end]);
    }
}

fn copy_rgba_to_softbuffer(
    src_rgba: &[u8],
    dst_u32: &mut [u32],
    width: u32,
    height: u32,
    rect: DirtyRect,
) {
    let x0 = rect.x.min(width);
    let y0 = rect.y.min(height);
    let rw = rect.w.min(width.saturating_sub(x0));
    let rh = rect.h.min(height.saturating_sub(y0));
    if rw == 0 || rh == 0 {
        return;
    }
    let w_usize = width as usize;
    for row in y0..(y0 + rh) {
        let row_off = (row as usize) * w_usize + (x0 as usize);
        let rgba_off = row_off * 4;
        let dst_slice = &mut dst_u32[row_off..row_off + (rw as usize)];
        let src_slice = &src_rgba[rgba_off..rgba_off + (rw as usize) * 4];
        for (out_px, px) in dst_slice.iter_mut().zip(src_slice.chunks_exact(4)) {
            *out_px = ((px[0] as u32) << 16) | ((px[1] as u32) << 8) | (px[2] as u32);
        }
    }
}

pub fn wait_until_pier_b(app: &mut CaelusApp) {
    for _ in 0..40 {
        if let Some(snap) = app.core_handle.recv_timeout(Duration::from_millis(100)) {
            app.snapshot = snap;
            if app.snapshot.params.backup_pier_b == app.backup_pier_b {
                break;
            }
        }
    }
}

/// Benchmarks 100k spatial cull + 2-layer base cache hit + dirty-rect partial blit.
pub fn run_bench_metrics() {
    let mut app = CaelusApp::new_with_wakeup(None);
    let t_cold0 = Instant::now();
    let dmg_cold = app.render_to_buffers(1280, 800, None);
    let cold_ms = t_cold0.elapsed().as_secs_f64() * 1000.0;
    assert!(!app.last_base_cache_hit);

    app.domain = DomainMode::AirAdsb;
    app.needs_redraw = true;
    let t_warm0 = Instant::now();
    let dmg_warm = app.render_to_buffers(1280, 800, None);
    let warm_ms = t_warm0.elapsed().as_secs_f64() * 1000.0;
    assert!(app.last_base_cache_hit);

    let entities: Vec<SpatialEntity> = (0..100_000u64)
        .map(|i| SpatialEntity {
            id: i,
            lat_deg: ((i % 170) as f64) - 85.0,
            lon_deg: (((i * 37) % 360) as f64) - 180.0,
            kind: (i % 4) as u8,
            priority: (i % 255) as u8,
        })
        .collect();
    let t_cull0 = Instant::now();
    let culled = cull_entities_parallel(
        &entities,
        app.yaw_deg,
        app.pitch_deg,
        app.zoom,
        app.camera_tilt_deg,
        app.camera_bearing_deg,
        RectF::from_xywh(0.0, 0.0, 940.0, 758.0),
        320,
    );
    let cull_ms = t_cull0.elapsed().as_secs_f64() * 1000.0;

    let cold_px: u64 = dmg_cold.iter().map(|r| r.pixel_count()).sum();
    let warm_px: u64 = dmg_warm.iter().map(|r| r.pixel_count()).sum();
    app.ensure_atlas_loaded();
    let (atlas_vessels, atlas_iacs, atlas_leap_us) = if let Some(ref atlas) = app.atlas {
        let st = atlas.stats();
        let sample_imo = atlas
            .store()
            .sample_vessel_imos(1)
            .into_iter()
            .next()
            .unwrap_or(9552070);
        let _ = atlas.leap_search(&format!("IMO{sample_imo}"));
        let t_leap0 = Instant::now();
        let _ = atlas.leap_search(&format!("IMO{sample_imo}"));
        (
            st.vessel_count,
            st.iacs_count,
            t_leap0.elapsed().as_micros() as u64,
        )
    } else {
        (0, 0, 0)
    };
    println!(
        "CAELUS_BENCH_METRICS cold_ms={:.2} warm_ms={:.2} cold_px={} warm_px={} cull_100k_ms={:.2} culled_count={} atlas_vessels={} atlas_iacs={} atlas_leap_us={}",
        cold_ms, warm_ms, cold_px, warm_px, cull_ms, culled.len(), atlas_vessels, atlas_iacs, atlas_leap_us
    );
}
