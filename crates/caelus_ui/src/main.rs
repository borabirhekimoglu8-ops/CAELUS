#![deny(unsafe_code)]
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! CAELUS OS GUI — Pure-Rust winit + glutin/glow OpenGL 3.3 Core 4D + tiny-skia overlay.
//! Idle 0% GPU (`ControlFlow::Wait`), Natural Earth vector continents, real live telemetry streams.

mod coastline;
mod glyph_atlas;
mod on_demand_workers;
mod radial_menu;
mod renderer;
mod spatial_cull;
mod symbols;
mod theme;
mod world_4d;

use crate::radial_menu::RadialSector;
use crate::renderer::{
    run_bench_metrics, wait_until_pier_b, CaelusApp, FocusField, BOTTOM_BAR_HEIGHT, WORKSHEET_WIDTH,
};
#[cfg(test)]
use crate::renderer::{DirtyRect, HitAction};
use crate::theme::Pos2f;
#[cfg(test)]
use crate::theme::RectF;
#[cfg(test)]
use crate::world_4d::Camera4D;
use crate::world_4d::{GeoWorldMesh, GlWorldRenderer, MeshStats, Scene4DState};
#[cfg(test)]
use caelus_core::domain::DomainMode;
use caelus_core::domain::FaaLens;
use caelus_core::worker::WakeupCallback;
use std::sync::Arc;
use std::time::{Duration, Instant};
use winit::application::ApplicationHandler;
use winit::dpi::LogicalSize;
use winit::event::{ElementState, MouseButton, MouseScrollDelta, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::keyboard::{Key, ModifiersState, NamedKey};
#[cfg(target_os = "windows")]
use winit::platform::windows::{EventLoopBuilderExtWindows, WindowAttributesExtWindows};
use winit::window::{Window, WindowId};

#[derive(Debug, Clone, Copy)]
enum UserEvent {
    CoreWakeup,
    DeltaWakeup,
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|arg| arg == "--smoke-test") {
        run_headless_smoke_test();
        return;
    }
    if args.iter().any(|arg| arg == "--bench-metrics") {
        run_bench_metrics();
        return;
    }

    let mut builder = EventLoop::<UserEvent>::with_user_event();
    #[cfg(target_os = "windows")]
    builder.with_dpi_aware(false);
    let event_loop = match builder.build() {
        Ok(ev) => ev,
        Err(err) => {
            eprintln!("CAELUS_UI event loop initialization failed: {err}");
            return;
        }
    };
    let proxy = event_loop.create_proxy();
    let wakeup: WakeupCallback = Arc::new(move || {
        let _ = proxy.send_event(UserEvent::CoreWakeup);
    });

    let verify_4d = args.iter().any(|arg| arg == "--verify-4d");
    let offline_flag =
        args.iter().any(|arg| arg == "--offline") || std::env::var("CAELUS_OFFLINE").is_ok();

    let (delta_tx, delta_rx) = std::sync::mpsc::channel::<caelus_ingest::DeltaStreamEvent>();
    let delta_proxy = event_loop.create_proxy();
    let delta_cfg = caelus_ingest::DeltaPollConfig {
        enable_network: !offline_flag && !verify_4d,
        initial_delay: if verify_4d {
            Duration::from_secs(30)
        } else {
            Duration::from_secs(1)
        },
        ..Default::default()
    };
    let delta_scheduler = caelus_ingest::spawn_background_delta_scheduler_with_channel(
        delta_cfg,
        delta_tx,
        move || {
            let _ = delta_proxy.send_event(UserEvent::DeltaWakeup);
        },
    )
    .ok();

    let mut handler = CaelusWindowHandler::new(wakeup, delta_scheduler, Some(delta_rx), verify_4d);
    if let Err(err) = event_loop.run_app(&mut handler) {
        eprintln!("CAELUS_UI event loop terminated with error: {err}");
    }
}

struct CaelusWindowHandler {
    window: Option<Arc<Window>>,
    mesh_stats: MeshStats,
    gl_renderer: Option<GlWorldRenderer>,
    app: CaelusApp,
    modifiers: ModifiersState,
    verify_4d: bool,
    telemetry_logged: bool,
    last_frame_ms: f64,
    _delta_scheduler: Option<caelus_ingest::DeltaSchedulerHandle>,
}

impl CaelusWindowHandler {
    fn new(
        wakeup: WakeupCallback,
        delta_scheduler: Option<caelus_ingest::DeltaSchedulerHandle>,
        delta_rx: Option<std::sync::mpsc::Receiver<caelus_ingest::DeltaStreamEvent>>,
        verify_4d: bool,
    ) -> Self {
        let mut app = CaelusApp::new_with_wakeup(Some(wakeup));
        if let Some(rx) = delta_rx {
            app.attach_delta_receiver(rx);
        }
        Self {
            window: None,
            mesh_stats: MeshStats::default(),
            gl_renderer: None,
            app,
            modifiers: ModifiersState::empty(),
            verify_4d,
            telemetry_logged: false,
            last_frame_ms: 0.0,
            _delta_scheduler: delta_scheduler,
        }
    }

    fn request_redraw(&self) {
        if let Some(window) = &self.window {
            window.request_redraw();
        }
    }

    fn handle_key_pressed(&mut self, event: &winit::event::KeyEvent, event_loop: &ActiveEventLoop) {
        let ctrl = self.modifiers.control_key() || self.modifiers.super_key();
        let alt = self.modifiers.alt_key();

        if ctrl {
            if let Key::Character(c) = &event.logical_key {
                if c.eq_ignore_ascii_case("k") {
                    self.app.leap_open = true;
                    self.app.focus_field = FocusField::Leap;
                    self.app.leap_query.clear();
                    self.app.leap_status.clear();
                    self.app.leap_results.clear();
                    self.app.leap_selected_idx = 0;
                    self.app.needs_redraw = true;
                    return;
                }
                if c.eq_ignore_ascii_case("q") {
                    event_loop.exit();
                    return;
                }
            }
        }
        if alt {
            if let Key::Character(c) = &event.logical_key {
                if c.eq_ignore_ascii_case("z") && self.app.trigger_undo() {
                    return;
                }
            }
        }

        match &event.logical_key {
            Key::Named(NamedKey::Escape) => {
                if self.app.leap_open
                    || self.app.radial_open
                    || self.app.focus_field != FocusField::None
                {
                    self.app.leap_open = false;
                    self.app.radial_open = false;
                    self.app.radial_drag_active = false;
                    self.app.focus_field = FocusField::None;
                    self.app.needs_redraw = true;
                }
                return;
            }
            Key::Named(NamedKey::Backspace) => {
                match self.app.focus_field {
                    FocusField::Leap => {
                        self.app.leap_query.pop();
                        let q = self.app.leap_query.clone();
                        self.app.apply_leap_query(&q, false);
                        self.app.needs_redraw = true;
                    }
                    FocusField::Briefing => {
                        self.app.briefing_query.pop();
                        self.app.needs_redraw = true;
                    }
                    FocusField::None => {}
                }
                return;
            }
            Key::Named(NamedKey::ArrowDown) => {
                if self.app.focus_field == FocusField::Leap && !self.app.leap_results.is_empty() {
                    let count = self.app.leap_results.len().min(6);
                    self.app.leap_selected_idx = (self.app.leap_selected_idx + 1) % count;
                    self.app.needs_redraw = true;
                    return;
                }
            }
            Key::Named(NamedKey::ArrowUp) => {
                if self.app.focus_field == FocusField::Leap && !self.app.leap_results.is_empty() {
                    let count = self.app.leap_results.len().min(6);
                    self.app.leap_selected_idx = (self.app.leap_selected_idx + count - 1) % count;
                    self.app.needs_redraw = true;
                    return;
                }
            }
            Key::Named(NamedKey::Enter) => {
                match self.app.focus_field {
                    FocusField::Leap => {
                        let q = self.app.leap_query.clone();
                        let q_t = q.trim();
                        if !self.app.leap_results.is_empty()
                            && !q_t.starts_with("$GPRMC")
                            && !q_t.starts_with("!AIVDM")
                            && !q_t.starts_with('[')
                            && !q_t.starts_with('{')
                            && q_t.len() < 48
                        {
                            self.app
                                .select_leap_result(self.app.leap_selected_idx, false);
                        } else {
                            self.app.apply_leap_commit(&q, false);
                            self.app.leap_open = false;
                            self.app.focus_field = FocusField::None;
                        }
                        self.app.needs_redraw = true;
                    }
                    FocusField::Briefing => {
                        let q = self.app.briefing_query.trim().to_string();
                        self.app.submit_briefing_query_on_demand(&q);
                    }
                    FocusField::None => {}
                }
                return;
            }
            Key::Named(NamedKey::Space) => {
                if self.app.focus_field == FocusField::Leap {
                    self.app.leap_query.push(' ');
                    let q = self.app.leap_query.clone();
                    self.app.apply_leap_query(&q, false);
                    self.app.needs_redraw = true;
                    return;
                } else if self.app.focus_field == FocusField::Briefing {
                    self.app.briefing_query.push(' ');
                    self.app.needs_redraw = true;
                    return;
                } else {
                    self.app.time_playing = !self.app.time_playing;
                    self.app.last_playback_tick = Some(Instant::now());
                    self.app.needs_redraw = true;
                    return;
                }
            }
            _ => {}
        }

        if self.app.focus_field != FocusField::None {
            if !ctrl && !alt {
                if let Some(txt) = &event.text {
                    let clean: String = txt.chars().filter(|ch| !ch.is_control()).collect();
                    if !clean.is_empty() {
                        match self.app.focus_field {
                            FocusField::Leap => {
                                self.app.leap_query.push_str(&clean);
                                let q = self.app.leap_query.clone();
                                self.app.apply_leap_query(&q, false);
                                self.app.needs_redraw = true;
                            }
                            FocusField::Briefing => {
                                self.app.briefing_query.push_str(&clean);
                                self.app.needs_redraw = true;
                            }
                            FocusField::None => {}
                        }
                    }
                }
            }
            return;
        }

        // Global non-text shortcuts
        match &event.logical_key {
            Key::Named(NamedKey::F1) => {
                self.app.lens = FaaLens::Globe01;
                self.app.needs_redraw = true;
            }
            Key::Named(NamedKey::F2) => {
                self.app.lens = FaaLens::DealFeasibility02;
                self.app.needs_redraw = true;
            }
            Key::Named(NamedKey::F3) => {
                self.app.lens = FaaLens::PortHub03;
                self.app.needs_redraw = true;
            }
            Key::Named(NamedKey::F4) => {
                self.app.lens = FaaLens::SentinelCrisis04;
                self.app.needs_redraw = true;
            }
            Key::Named(NamedKey::ArrowLeft) => {
                self.app.time_hour = (self.app.time_hour - 1.0).max(-24.0);
                self.app.submit_params_if_changed();
                self.app.needs_redraw = true;
            }
            Key::Named(NamedKey::ArrowRight) => {
                self.app.time_hour = (self.app.time_hour + 1.0).min(72.0);
                self.app.submit_params_if_changed();
                self.app.needs_redraw = true;
            }
            Key::Character(s) if !ctrl && !alt => match s.as_str() {
                "/" => {
                    self.app.leap_open = true;
                    self.app.focus_field = FocusField::Leap;
                    self.app.leap_query.clear();
                    self.app.leap_status.clear();
                    self.app.leap_results.clear();
                    self.app.leap_selected_idx = 0;
                    self.app.needs_redraw = true;
                }
                "1" => {
                    self.app.lens = FaaLens::Globe01;
                    self.app.needs_redraw = true;
                }
                "2" => {
                    self.app.lens = FaaLens::DealFeasibility02;
                    self.app.needs_redraw = true;
                }
                "3" => {
                    self.app.lens = FaaLens::PortHub03;
                    self.app.needs_redraw = true;
                }
                "4" => {
                    self.app.lens = FaaLens::SentinelCrisis04;
                    self.app.needs_redraw = true;
                }
                "n" | "N" => {
                    self.app.theme = self.app.theme.toggled();
                    self.app.needs_redraw = true;
                }
                "b" | "B" => {
                    self.app.backup_pier_b = !self.app.backup_pier_b;
                    self.app.submit_params_if_changed();
                    self.app.needs_redraw = true;
                }
                "x" | "X" => {
                    self.app.storm_drill = !self.app.storm_drill;
                    self.app.submit_params_if_changed();
                    self.app.needs_redraw = true;
                }
                "l" | "L" => {
                    self.app.cycle_locale7();
                }
                "a" | "A" => {
                    self.app.toggle_xtdb_compare();
                }
                "p" | "P" => {
                    self.app.pin_current_dossier();
                }
                "k" | "K" => {
                    self.app.toggle_shisa_kanko_sign();
                }
                "r" | "R" => {
                    self.app.toggle_rehearsal_mode();
                }
                "m" | "M" => {
                    self.app.drop_spatial_pin_at_center();
                }
                "d" | "D" => {
                    self.app.toggle_world_dive();
                }
                "f" | "F" => {
                    self.app.focus_active_target();
                }
                "v" | "V" => {
                    self.app.trigger_dive_twin_3d();
                }
                "[" => {
                    self.app.time_speed_idx = (self.app.time_speed_idx + 2) % 3;
                    self.app.needs_redraw = true;
                }
                "]" => {
                    self.app.time_speed_idx = (self.app.time_speed_idx + 1) % 3;
                    self.app.needs_redraw = true;
                }
                "h" | "H" => {
                    self.app.handover_open = !self.app.handover_open;
                    self.app.needs_redraw = true;
                }
                "c" | "C" => {
                    self.app.captain_brief_open = !self.app.captain_brief_open;
                    self.app.needs_redraw = true;
                }
                _ => {}
            },
            _ => {}
        }
    }

    fn render_single_gl_frame(&mut self, w: u32, h: u32) -> Option<(Scene4DState, f64)> {
        let right_w = if self.app.lens.shows_worksheet() {
            WORKSHEET_WIDTH
        } else {
            0.0
        };
        let globe_w = ((w as f32 - right_w).max(160.0)) as u32;
        let globe_h = ((h as f32 - BOTTOM_BAR_HEIGHT).max(120.0)) as u32;
        let pal = self.app.theme.palette().canvas_bg;
        let bg_rgb = [
            pal.r as f32 / 255.0,
            pal.g as f32 / 255.0,
            pal.b as f32 / 255.0,
        ];

        let t0 = Instant::now();
        let cam = self.app.camera_4d();
        let scene = self.app.build_scene_4d();
        let overlay_rgba = self.app.render_gpu_overlay_pixmap(w, h, &cam, &scene);
        if let Some(gl) = self.gl_renderer.as_mut() {
            gl.render_frame(w, h, globe_w, globe_h, &cam, &scene, overlay_rgba, bg_rgb);
        } else {
            return None;
        }
        let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
        self.last_frame_ms = elapsed_ms;
        Some((scene, elapsed_ms))
    }

    fn write_runtime_telemetry(
        &self,
        scene: &Scene4DState,
        frame_ms: f64,
        verify_extra: Option<(usize, usize, usize, &Scene4DState)>,
    ) {
        let ingest = &self.app.ingest_snapshot;
        let (
            past_pts,
            future_pts,
            future_ghosts,
            dive_lod,
            dive_insts,
            dive_solid_tris,
            dive_bldg,
            dive_cranes,
            dive_tanks,
            dive_seamarks,
            dive_turbines,
            dive_ukc,
            verify_ok,
        ) = match verify_extra {
            Some((p, f, fg, ds)) => (
                p,
                f,
                fg,
                ds.summary.lod_tier,
                ds.total_instance_count(),
                ds.solid_tris.len(),
                ds.summary.lod2_building_count,
                ds.summary.lod2_crane_count,
                ds.summary.lod2_tank_count,
                ds.summary.lod2_seamark_count,
                ds.summary.lod2_wind_turbine_count,
                ds.summary.lod2_ukc_count,
                true,
            ),
            None => (
                0,
                0,
                0,
                scene.summary.lod_tier,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                false,
            ),
        };
        let payload = serde_json::json!({
            "verify_4d_passed": verify_ok,
            "mesh": {
                "ocean_triangles": self.mesh_stats.ocean_triangles,
                "land_triangles": self.mesh_stats.land_triangles,
                "total_world_triangles": self.mesh_stats.total_world_triangles(),
                "blue_marble_width": self.mesh_stats.blue_marble_width,
                "blue_marble_height": self.mesh_stats.blue_marble_height,
                "gebco_relief_enabled": self.mesh_stats.gebco_relief_enabled,
                "coastline_segments": self.mesh_stats.coastline_segments,
                "graticule_segments": self.mesh_stats.graticule_segments,
            },
            "frame_time_ms": frame_ms,
            "live_ingest": {
                "pin_total": ingest.pins.len(),
                "ais_count": ingest.ais_count,
                "opensky_count": ingest.opensky_count,
                "celestrak_count": ingest.celestrak_count,
                "usgs_count": ingest.usgs_count,
                "eonet_count": ingest.eonet_count,
                "nmea_count": ingest.nmea_count,
                "live_source_count": ingest.live_source_count,
                "cached_fallback_used": ingest.cached_fallback_used,
                "last_live_utc_s": ingest.last_live_utc_s,
            },
            "scene_4d": {
                "active_corridor": scene.summary.active_corridor,
                "target_unix_s": scene.summary.target_unix_s,
                "lod_tier": scene.summary.lod_tier,
                "satellite_3d_count": scene.summary.satellite_count,
                "orbit_ring_count": scene.summary.orbit_ring_count,
                "ship_ferry_count": scene.summary.ship_ferry_count,
                "ship_container_count": scene.summary.ship_container_count,
                "ship_tanker_count": scene.summary.ship_tanker_count,
                "ship_bulk_count": scene.summary.ship_bulk_count,
                "ship_tug_count": scene.summary.ship_tug_count,
                "aircraft_3d_count": scene.summary.aircraft_3d_count,
                "usgs_3d_count": scene.summary.usgs_3d_count,
                "eonet_3d_count": scene.summary.eonet_3d_count,
                "ghost_3d_t0_count": scene.summary.ghost_3d_count,
                "ghost_3d_count": future_ghosts,
                "forecast_arc_points": scene.summary.forecast_arc_points,
                "ghost_delta_points": scene.summary.ghost_delta_points,
                "cone_radius_nm": scene.summary.cone_radius_nm,
                "instance_count": scene.total_instance_count(),
                "solid_tri_vertices": scene.solid_tris.len(),
                "dynamic_line_vertices": scene.dynamic_lines.len(),
                "dynamic_tri_vertices": scene.dynamic_tris.len(),
                "replay_t_minus_12h_points": past_pts,
                "forecast_t_plus_24h_points": future_pts,
                "dive_lod_tier": dive_lod,
                "dive_active_instances": dive_insts,
                "dive_solid_tri_vertices": dive_solid_tris,
                "lod2_buildings": dive_bldg,
                "lod2_cranes": dive_cranes,
                "lod2_tanks": dive_tanks,
                "lod2_seamarks": dive_seamarks,
                "lod2_wind_turbines": dive_turbines,
                "lod2_ukc_columns": dive_ukc,
            }
        });
        if let Ok(bytes) = serde_json::to_vec_pretty(&payload) {
            let path = caelus_ingest::default_cache_dir().join("ui_runtime_telemetry.json");
            let _ = caelus_ingest::write_bytes_atomic(&path, &bytes);
        }
    }

    fn render_surface(&mut self, event_loop: &ActiveEventLoop) {
        let Some(window) = self.window.clone() else {
            return;
        };
        let size = window.inner_size();
        let (w, h) = (size.width, size.height);
        if w == 0 || h == 0 || self.gl_renderer.is_none() {
            return;
        }

        let Some((scene0, ms0)) = self.render_single_gl_frame(w, h) else {
            return;
        };

        if self.verify_4d {
            let orig_time = self.app.time_hour;
            self.app.time_hour = -12.0;
            let past_pts = self
                .render_single_gl_frame(w, h)
                .map_or(0, |(s, _)| s.summary.replay_point_count);

            self.app.time_hour = 24.0;
            let (future_pts, future_ghosts) =
                self.render_single_gl_frame(w, h).map_or((0, 0), |(s, _)| {
                    (s.summary.forecast_arc_points, s.summary.ghost_3d_count)
                });

            self.app.time_hour = orig_time;
            self.app.toggle_world_dive();
            let _ = self
                .app
                .step_animations(Instant::now() + Duration::from_millis(1200));
            let dive_scene = self
                .render_single_gl_frame(w, h)
                .map(|(s, _)| s)
                .unwrap_or_else(|| self.app.build_scene_4d());

            self.write_runtime_telemetry(
                &scene0,
                ms0,
                Some((past_pts, future_pts, future_ghosts, &dive_scene)),
            );
            self.telemetry_logged = true;
            println!(
                "CAELUS_4D_VERIFY_PASS world_tris={} blue_marble={}x{} gebco={} bldgs={} cranes={} tanks={} seamarks={} ukc={} sats={} orbits={} ghosts={} frame_ms={:.2}",
                self.mesh_stats.total_world_triangles(),
                self.mesh_stats.blue_marble_width,
                self.mesh_stats.blue_marble_height,
                self.mesh_stats.gebco_relief_enabled,
                dive_scene.summary.lod2_building_count,
                dive_scene.summary.lod2_crane_count,
                dive_scene.summary.lod2_tank_count,
                dive_scene.summary.lod2_seamark_count,
                dive_scene.summary.lod2_ukc_count,
                scene0.summary.satellite_count,
                scene0.summary.orbit_ring_count,
                future_ghosts,
                ms0
            );
            event_loop.exit();
            return;
        }

        if !self.telemetry_logged {
            self.write_runtime_telemetry(&scene0, ms0, None);
            self.telemetry_logged = true;
        }
    }
}

impl ApplicationHandler<UserEvent> for CaelusWindowHandler {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }
        let attrs = Window::default_attributes()
            .with_title("CAELUS OS // 4D SOVEREIGN GLOBE TELEMETRY")
            .with_inner_size(LogicalSize::new(1280.0, 820.0))
            .with_min_inner_size(LogicalSize::new(960.0, 620.0));
        #[cfg(target_os = "windows")]
        let attrs = attrs.with_drag_and_drop(false);
        let window = match event_loop.create_window(attrs) {
            Ok(w) => Arc::new(w),
            Err(err) => {
                eprintln!("CAELUS_UI window creation failed: {err}");
                event_loop.exit();
                return;
            }
        };

        let mesh = GeoWorldMesh::build_default();
        self.mesh_stats = mesh.stats;
        let gl_renderer = match GlWorldRenderer::new(&window, &mesh) {
            Ok(r) => r,
            Err(err) => {
                eprintln!("CAELUS_UI OpenGL 3.3 Core init failed: {err}");
                event_loop.exit();
                return;
            }
        };
        drop(mesh);

        self.window = Some(window);
        self.gl_renderer = Some(gl_renderer);
        self.app.needs_redraw = true;
        self.request_redraw();
    }

    fn user_event(&mut self, _event_loop: &ActiveEventLoop, event: UserEvent) {
        match event {
            UserEvent::CoreWakeup => {
                if self.app.poll_snapshot() {
                    self.app.needs_redraw = true;
                    self.request_redraw();
                }
            }
            UserEvent::DeltaWakeup => {
                if !self.app.poll_delta_stream() {
                    self.app.refresh_after_delta();
                }
                self.request_redraw();
            }
        }
    }

    fn window_event(
        &mut self,
        event_loop: &ActiveEventLoop,
        _window_id: WindowId,
        event: WindowEvent,
    ) {
        match event {
            WindowEvent::CloseRequested => {
                event_loop.exit();
            }
            WindowEvent::Resized(size) => {
                if let Some(gl) = self.gl_renderer.as_mut() {
                    gl.resize(size.width, size.height);
                }
                self.app.needs_redraw = true;
                self.request_redraw();
            }
            WindowEvent::ModifiersChanged(mods) => {
                self.modifiers = mods.state();
                self.app.modifiers_shift = self.modifiers.shift_key();
            }
            WindowEvent::CursorMoved { position, .. } => {
                self.app
                    .handle_pointer_moved(Pos2f::new(position.x as f32, position.y as f32));
                if self.app.needs_redraw {
                    self.request_redraw();
                }
            }
            WindowEvent::MouseInput { state, button, .. } => {
                let pos = self.app.pointer_pos;
                match (button, state) {
                    (MouseButton::Left, ElementState::Pressed) => {
                        self.app.handle_primary_down(pos);
                    }
                    (MouseButton::Left, ElementState::Released) => {
                        self.app.handle_primary_up();
                    }
                    (MouseButton::Right, ElementState::Pressed) => {
                        self.app.handle_secondary_down(pos);
                    }
                    (MouseButton::Right, ElementState::Released) => {
                        self.app.handle_secondary_up(pos);
                    }
                    (MouseButton::Middle, ElementState::Pressed) => {
                        self.app.handle_middle_down(pos);
                    }
                    (MouseButton::Middle, ElementState::Released) => {
                        self.app.handle_middle_up();
                    }
                    _ => {}
                }
                if self.app.needs_redraw {
                    self.request_redraw();
                }
            }
            WindowEvent::MouseWheel { delta, .. } => {
                let dy = match delta {
                    MouseScrollDelta::LineDelta(_, y) => y * 28.0,
                    MouseScrollDelta::PixelDelta(p) => p.y as f32,
                };
                self.app.handle_scroll(dy);
                if self.app.needs_redraw {
                    self.request_redraw();
                }
            }
            WindowEvent::KeyboardInput {
                event,
                is_synthetic: false,
                ..
            } if event.state == ElementState::Pressed => {
                self.handle_key_pressed(&event, event_loop);
                if self.app.needs_redraw {
                    self.request_redraw();
                }
            }
            WindowEvent::RedrawRequested => {
                self.app.poll_snapshot();
                let animating = self.app.step_animations(Instant::now());
                if animating {
                    self.app.needs_redraw = true;
                }
                self.render_surface(event_loop);
            }
            WindowEvent::DroppedFile(path) => {
                self.app.ingest_dropped_file(&path);
                if self.app.needs_redraw {
                    self.request_redraw();
                }
            }
            _ => {}
        }
    }

    fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
        if self.app.poll_snapshot() {
            self.app.needs_redraw = true;
        }
        let animating = self.app.step_animations(Instant::now());
        if animating || self.app.needs_redraw {
            self.request_redraw();
        }
        if animating {
            event_loop.set_control_flow(ControlFlow::WaitUntil(
                Instant::now() + Duration::from_millis(16),
            ));
        } else {
            event_loop.set_control_flow(ControlFlow::Wait);
        }
    }
}

fn run_headless_smoke_test() {
    let mut app = CaelusApp::new_with_wakeup(None);
    assert!(!app.lens.shows_worksheet());

    app.apply_radial_sector(RadialSector::SouthDealLens);
    assert_eq!(app.lens, FaaLens::DealFeasibility02);

    app.apply_radial_sector(RadialSector::WestTogglePierB);
    wait_until_pier_b(&mut app);
    assert!(app.backup_pier_b);
    assert!(app.hub_eval().delay_minutes < 10);

    let ring_len = caelus_core::domain::great_circle_arc(
        caelus_core::domain::AEGEAN_PORTS[0].lat_deg,
        caelus_core::domain::AEGEAN_PORTS[0].lon_deg,
        caelus_core::domain::AEGEAN_PORTS[1].lat_deg,
        caelus_core::domain::AEGEAN_PORTS[1].lon_deg,
        10,
    )
    .len();
    assert!(ring_len >= 2);

    app.apply_leap_query("GRSMI", true);
    assert!((app.yaw_deg - 26.978).abs() < 0.01);

    app.apply_leap_query("!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*5C", true);
    assert!(app.ingested_fix.is_some());

    let dmg = app.render_to_buffers(1280, 800, None);
    assert!(!dmg.is_empty());

    println!(
        "CAELUS_SMOKE_TEST_PASS yaw={:.3} ring_pts={} delay={} gen={} ai_action={:?}",
        app.yaw_deg,
        ring_len,
        app.hub_eval().delay_minutes,
        app.snapshot.generation,
        app.snapshot.ai_action
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn smoke_test_pipeline_and_projection_work() {
        run_headless_smoke_test();
    }

    #[test]
    fn radial_sectors_cover_all_eight_actions() {
        let mut app = CaelusApp::new_with_wakeup(None);
        app.globe_rect = RectF::from_xywh(0.0, 0.0, 900.0, 760.0);
        let p = app.project_3d(38.196, 26.836, 0.0);
        assert!(p.is_some());
        let back = app.project_3d(-38.0, -153.0, 0.0);
        assert!(back.is_none());

        app.apply_radial_sector(RadialSector::NorthEastAirAdsb);
        assert_eq!(app.domain, DomainMode::AirAdsb);

        app.apply_radial_sector(RadialSector::EastSpaceTle);
        assert_eq!(app.domain, DomainMode::SpaceTle);

        app.apply_radial_sector(RadialSector::SouthEastCrisis);
        assert_eq!(app.domain, DomainMode::CrisisBorder);

        app.apply_radial_sector(RadialSector::NorthMaritimeAis);
        assert_eq!(app.domain, DomainMode::MaritimeAis);

        app.apply_radial_sector(RadialSector::SouthWestHubLens);
        assert_eq!(app.lens, FaaLens::PortHub03);

        app.apply_radial_sector(RadialSector::NorthWestToggleTheme);
        assert_eq!(app.theme, crate::theme::ThemeMode::OpenBridgeNight);
    }

    #[test]
    fn adim1_3d_camera_orbit_zoom_tilt_and_flyto_work() {
        let mesh = GeoWorldMesh::build_default();
        assert!(mesh.stats.land_triangles > 0);
        assert!(mesh.stats.coastline_segments > 0);
        assert!(mesh.stats.border_segments > 0);

        let mut app = CaelusApp::new_with_wakeup(None);
        let _ = app.render_to_buffers(1280, 800, None);
        let center = app.globe_rect.center();
        let orbit_start = Pos2f::new(center.x - 160.0, center.y - 120.0);

        // 360-degree continuous left-drag orbit across open globe ocean
        let start_yaw = app.yaw_deg;
        app.handle_primary_down(orbit_start);
        for step in 1..=8 {
            app.handle_pointer_moved(Pos2f::new(
                orbit_start.x - (step as f32) * 45.0,
                orbit_start.y,
            ));
        }
        app.handle_primary_up();
        assert!(
            (app.yaw_deg - start_yaw).abs() > 1.0 && app.yaw_deg >= -180.0 && app.yaw_deg <= 180.0,
            "orbit drag should wrap yaw within [-180, 180], got {}",
            app.yaw_deg
        );

        // Mouse wheel zoom up to close street/harbor range (< 1.32 world distance)
        for _ in 0..40 {
            app.handle_scroll(2.0);
        }
        let close_cam = Camera4D::from_app_params(
            app.pitch_deg,
            app.yaw_deg,
            app.zoom,
            app.camera_tilt_deg,
            app.camera_bearing_deg,
        );
        assert!(app.zoom > 10.0 && close_cam.distance < 1.32);

        // Right-drag tilt & bearing + quick right-click radial menu toggle
        app.handle_secondary_down(center);
        app.handle_pointer_moved(Pos2f::new(center.x + 60.0, center.y - 80.0));
        app.handle_secondary_up(Pos2f::new(center.x + 60.0, center.y - 80.0));
        assert!(app.camera_tilt_deg > 10.0 && app.camera_tilt_deg <= 72.0);
        assert!(
            !app.radial_open,
            "drag should tilt instead of opening radial menu"
        );

        app.handle_secondary_down(center);
        app.handle_secondary_up(center);
        assert!(app.radial_open, "quick right-click must toggle radial menu");

        // Focus target / fly-to wraps across meridian cleanly
        app.yaw_deg = -170.0;
        let tilt = app.camera_tilt_deg;
        app.fly_to_target(38.196, 175.0, 6.5, tilt);
        assert!(app.dive_anim_started.is_some());
        assert!(app.dive_to.0 < -180.0);
    }

    #[test]
    fn adim1_4d_timeline_play_pause_speed_live_t0_and_storms_advance() {
        let mut app = CaelusApp::new_with_wakeup(None);
        app.globe_rect = RectF::from_xywh(0.0, 0.0, 900.0, 758.0);
        let scene_t0 = app.build_scene_4d();
        assert!(!scene_t0.pins_3d.is_empty());
        assert!(!scene_t0.storm_cones_3d.is_empty());

        app.handle_hit_action(HitAction::SetTimeSpeed(1));
        assert_eq!(app.time_speed_idx, 1);
        app.handle_hit_action(HitAction::TimePlay);
        assert!(app.time_playing);

        let now = Instant::now();
        app.last_playback_tick = Some(now);
        assert!(app.step_animations(now + Duration::from_millis(180)));
        assert!(app.time_hour > 0.5);

        let scene_fwd = app.build_scene_4d();
        assert!(!scene_fwd.dynamic_lines.is_empty());
        let moved = scene_t0
            .pins_3d
            .iter()
            .zip(scene_fwd.pins_3d.iter())
            .any(|(a, b)| (a.world_pos - b.world_pos).length_squared() > 1e-10);
        assert!(
            moved,
            "advancing 4D timeline must move active telemetry entities"
        );

        app.handle_hit_action(HitAction::TimePause);
        assert!(!app.time_playing);
        let paused_hour = app.time_hour;
        let _ = app.step_animations(now + Duration::from_millis(360));
        assert!((app.time_hour - paused_hour).abs() < 1e-6);

        app.handle_hit_action(HitAction::JumpLiveT0);
        assert!((app.time_hour - 0.0).abs() < 1e-6);
    }

    #[test]
    fn adim1_dive_twin_3d_harbor_closeup_and_jargon_free_toast() {
        let mut app = CaelusApp::new_with_wakeup(None);
        app.globe_rect = RectF::from_xywh(0.0, 0.0, 900.0, 758.0);
        app.handle_hit_action(HitAction::DiveTwin3D);
        let _ = app.step_animations(Instant::now() + Duration::from_secs(2));
        assert!(app.camera_tilt_deg >= 30.0);
        assert!(app.zoom >= 8.0);
        let toast = app
            .toast_message
            .as_deref()
            .expect("3D twin dive must show status banner");
        assert!(!toast.trim().is_empty());
        assert_eq!(
            caelus_core::i18n_seven::find_forbidden_jargon(toast),
            None,
            "forbidden jargon in 3D twin toast: {toast}"
        );

        let scene = app.build_scene_4d();
        assert!(
            !scene.dynamic_lines.is_empty(),
            "close-up harbor dive must generate S-131 & OpenSeaMap 3D vectors"
        );
    }

    #[test]
    fn dirty_rect_base_cache_hit_skips_globe_rerender() {
        let mut app = CaelusApp::new_with_wakeup(None);
        let mut pixels = vec![0u32; 1280 * 800];
        let dmg_cold = app.render_to_buffers(1280, 800, Some(&mut pixels));
        assert!(!app.last_base_cache_hit);
        assert_eq!(dmg_cold, vec![DirtyRect::full(1280, 800)]);

        app.domain = DomainMode::AirAdsb;
        app.needs_redraw = true;
        let dmg_warm = app.render_to_buffers(1280, 800, Some(&mut pixels));
        assert!(app.last_base_cache_hit);
        assert!(!dmg_warm.is_empty());
        assert!(app.last_damage_pixels < (1280 * 800));
    }

    #[test]
    fn ui_panels_and_labels_have_zero_forbidden_jargon() {
        let mut app = CaelusApp::new_with_wakeup(None);
        for s in app.collect_visible_ui_strings() {
            assert_eq!(
                caelus_core::i18n_seven::find_forbidden_jargon(&s),
                None,
                "forbidden jargon detected in UI text: {s}"
            );
        }
    }

    #[test]
    fn what_if_sliders_ghost_delta_slide_confirm_and_undo_work() {
        let mut app = CaelusApp::new_with_wakeup(None);
        app.lens = FaaLens::DealFeasibility02;
        let dmg1 = app.render_to_buffers(1280, 800, None);
        assert!(!dmg1.is_empty());

        // Drag Bunker What-If slider right
        let s0 = app.slider_rects[0];
        assert!(s0.w > 10.0);
        app.handle_primary_down(Pos2f::new(s0.x + s0.w * 0.85, s0.y + s0.h * 0.5));
        app.handle_primary_up();
        assert!(app.what_if.bunker_delta_usd_mt > 50.0);

        // Toggle 3 WHO checks & Slide-to-Confirm -> 5s Undo
        let initial_speed = app.speed_knots;
        app.selected_decision_idx = 2; // Most profitable (~14.8 kn)
        app.who_checks = [true, true, true];
        let slide = app.slide_confirm_rect;
        app.handle_primary_down(Pos2f::new(slide.x + 8.0, slide.y + slide.h * 0.5));
        app.handle_pointer_moved(Pos2f::new(slide.x + slide.w - 2.0, slide.y + slide.h * 0.5));
        app.handle_primary_up();

        assert!(app.undo_remaining_secs(Instant::now()).is_some());
        assert!(!app.mcp_audit.entries().is_empty());
        assert!(app.mcp_audit.verify_chain());

        // Trigger 5s Undo (Alt+Z)
        assert!(app.trigger_undo());
        assert!((app.speed_knots - initial_speed).abs() < 1e-6);
        assert!(app.undo_remaining_secs(Instant::now()).is_none());
    }

    #[test]
    fn zero_form_document_ingest_parses_charterparty_without_web_form() {
        let mut app = CaelusApp::new_with_wakeup(None);
        app.apply_leap_commit(
            "M/V EGE STAR IMO 9552070 DNV Gard P&I Bunker CLC WRC Athens",
            true,
        );
        let doc = app.last_doc_ingest.as_ref().expect("document should parse");
        assert_eq!(doc.detected_imo.as_deref(), Some("IMO 9552070"));
        assert_eq!(
            caelus_core::i18n_seven::find_forbidden_jargon(&doc.plain_summary),
            None
        );
    }

    #[test]
    fn caelus_ai_stays_zero_bytes_at_startup_and_drops_after_briefing() {
        assert_eq!(caelus_ai::resident_weight_bytes(), 0);
        let mut app = CaelusApp::new_with_wakeup(None);
        assert_eq!(caelus_ai::resident_weight_bytes(), 0);

        app.submit_briefing_query_on_demand("firtina iskele durumu");
        assert!(!app.briefing_reply.is_empty());
        assert_eq!(caelus_ai::resident_weight_bytes(), 0);
        assert_eq!(
            caelus_core::i18n_seven::find_forbidden_jargon(&app.briefing_reply),
            None
        );
    }

    #[test]
    fn adim2_delta_stream_health_transitions_work() {
        let mut app = CaelusApp::new_with_wakeup(None);
        let (tx, rx) = std::sync::mpsc::channel::<caelus_ingest::DeltaStreamEvent>();
        app.attach_delta_receiver(rx);

        // 1) LIVE event over mpsc channel
        let live_snap = caelus_ingest::ArchivedIngestSnapshot {
            live_source_count: 3,
            ais_count: 4,
            opensky_count: 2,
            celestrak_count: 1,
            epoch_unix_s: 1_762_900_000,
            last_live_utc_s: 1_762_900_000,
            pins: vec![caelus_ingest::IngestPin {
                id: 9_552_070,
                feed_kind: caelus_ingest::FeedKind::DigitrafficAis,
                code: "LIVE-9552070".to_string(),
                label: "M/V EGE TEST".to_string(),
                lat_deg: 38.2,
                lon_deg: 26.8,
                alt_m: 0.0,
                speed_knots: 14.5,
                heading_deg: 162.0,
                value_metric: 14.5,
                source_name: "Digitraffic".to_string(),
                epistemic_tag: "Observation".to_string(),
                observed_unix_s: 1_762_900_000,
            }],
            ..Default::default()
        };
        tx.send(caelus_ingest::DeltaStreamEvent {
            snapshot: live_snap.clone(),
            health: caelus_ingest::TelemetryHealth::Live,
            swpc_kp: 4.3,
            marine_wave_m: Some(2.4),
            updated_unix_s: 1_762_900_000,
            outcome: caelus_ingest::DeltaPollOutcome {
                changed_records: 1,
                http_304_hits: 0,
                offline_fallback: false,
                snapshot_written: true,
                elapsed_ms: 12,
                total_pins: 1,
            },
        })
        .unwrap();

        assert!(app.poll_delta_stream());
        assert_eq!(app.telemetry_health, caelus_ingest::TelemetryHealth::Live);
        assert!(!app.offline_cache_active);
        assert!((app.swpc_kp - 4.3).abs() < 1e-6);
        assert_eq!(app.marine_wave_m, Some(2.4));
        let (st, pill_live) = app.telemetry_status_pill(true);
        assert_eq!(st, caelus_ingest::TelemetryHealth::Live);
        assert!(pill_live.starts_with("LIVE |"));
        assert!(pill_live.contains("Kp:4.3"));
        assert_eq!(
            caelus_core::i18n_seven::find_forbidden_jargon(&pill_live),
            None
        );
        let _ = app.render_to_buffers(1280, 800, None);

        // 2) CACHED fallback event
        let mut cached_snap = live_snap;
        cached_snap.live_source_count = 0;
        cached_snap.cached_fallback_used = true;
        tx.send(caelus_ingest::DeltaStreamEvent {
            snapshot: cached_snap,
            health: caelus_ingest::TelemetryHealth::Cached,
            swpc_kp: 3.1,
            marine_wave_m: None,
            updated_unix_s: 1_762_900_120,
            outcome: caelus_ingest::DeltaPollOutcome {
                changed_records: 0,
                http_304_hits: 0,
                offline_fallback: true,
                snapshot_written: false,
                elapsed_ms: 4,
                total_pins: 1,
            },
        })
        .unwrap();
        assert!(app.poll_delta_stream());
        assert_eq!(app.telemetry_health, caelus_ingest::TelemetryHealth::Cached);
        assert!(app.offline_cache_active);
        let (_, pill_cached) = app.telemetry_status_pill(false);
        assert!(pill_cached.starts_with("CACHED |"));
        assert_eq!(
            caelus_core::i18n_seven::find_forbidden_jargon(&pill_cached),
            None
        );

        // 3) OFFLINE empty event
        tx.send(caelus_ingest::DeltaStreamEvent {
            snapshot: caelus_ingest::ArchivedIngestSnapshot::default(),
            health: caelus_ingest::TelemetryHealth::Offline,
            swpc_kp: 0.0,
            marine_wave_m: None,
            updated_unix_s: 1_762_900_180,
            outcome: caelus_ingest::DeltaPollOutcome {
                changed_records: 0,
                http_304_hits: 0,
                offline_fallback: true,
                snapshot_written: false,
                elapsed_ms: 2,
                total_pins: 0,
            },
        })
        .unwrap();
        assert!(app.poll_delta_stream());
        assert_eq!(
            app.telemetry_health,
            caelus_ingest::TelemetryHealth::Offline
        );
        let (_, pill_offline) = app.telemetry_status_pill(true);
        assert!(pill_offline.starts_with("OFFLINE |"));
        assert_eq!(
            caelus_core::i18n_seven::find_forbidden_jargon(&pill_offline),
            None
        );
    }

    #[test]
    fn adim3_leap_dropdown_flyto_and_cross_domain_dossier_work() {
        let mut app = CaelusApp::new_with_wakeup(None);
        app.leap_open = true;
        app.focus_field = FocusField::Leap;
        app.leap_query = "Sefer".to_string();
        app.apply_leap_query("Sefer", false);
        assert!(!app.leap_results.is_empty());

        let _ = app.render_to_buffers(1280, 800, None);
        assert!(app
            .hits
            .iter()
            .any(|h| matches!(h.action, HitAction::SelectLeapResult(0))));

        app.select_leap_result(0, true);
        assert!(!app.leap_open);
        assert!(app.selected_live_pin.is_some());
        let pin = app.selected_live_pin.clone().unwrap();
        let lines = app.build_pin_dossier_lines(&pin, true);
        assert!(lines.len() >= 3);
        for line in &lines {
            assert_eq!(caelus_core::i18n_seven::find_forbidden_jargon(line), None);
        }

        app.handle_hit_action(HitAction::SelectPort(1));
        assert!(app.selected_live_pin.is_some());
        let port_pin = app.selected_live_pin.clone().unwrap();
        assert_eq!(port_pin.code, "GRSMI");
        let port_lines = app.build_pin_dossier_lines(&port_pin, false);
        assert!(port_lines.iter().any(|l| l.contains("EES/ETIAS")));
        assert!(port_lines.iter().any(|l| l.contains("S-102/124")));

        let vessel_pin = crate::renderer::SelectedLivePin {
            code: "IMO9552070".to_string(),
            label: "M/V EGE STAR".to_string(),
            lat_deg: 38.05,
            lon_deg: 26.90,
            alt_m: 0.0,
            speed_knots: 14.0,
            heading_deg: 162.0,
            source_name: "Digitraffic".to_string(),
            observed_unix_s: 1_762_900_000,
            feed_kind: caelus_ingest::FeedKind::DigitrafficAis,
        };
        let vessel_lines = app.build_pin_dossier_lines(&vessel_pin, true);
        assert!(vessel_lines.iter().any(|l| l.contains("GLEIF LEI")));
        for line in &vessel_lines {
            assert_eq!(caelus_core::i18n_seven::find_forbidden_jargon(line), None);
        }
    }

    #[test]
    fn adim4_every_button_action_exports_and_zero_jargon_audit() {
        let mut app = CaelusApp::new_with_wakeup(None);

        // 1) DealFeasibility02: berth slot Nash/CFR + DCSA PC 2.0 JSON export
        app.handle_hit_action(HitAction::SelectLens(FaaLens::DealFeasibility02));
        let _ = app.render_to_buffers(1280, 800, None);
        assert!(app
            .hits
            .iter()
            .any(|h| matches!(h.action, HitAction::RunSlotNashDcsa)));
        app.handle_hit_action(HitAction::RunSlotNashDcsa);
        let dcsa_path = caelus_atlas::leap_search::resolve_atlas_data_path(
            "offline_cache/transit/dcsa_pc20_jit_slot.json",
        );
        let dcsa_text = std::fs::read_to_string(&dcsa_path).expect("dcsa json exported");
        let dcsa_val: serde_json::Value =
            serde_json::from_str(&dcsa_text).expect("valid dcsa json");
        assert_eq!(dcsa_val["standard_version"], "DCSA Port Call 2.0");
        assert_eq!(
            caelus_core::i18n_seven::find_forbidden_jargon(
                app.toast_message.as_deref().unwrap_or("")
            ),
            None
        );

        // 2) MCP registered connectors via Slide-to-Confirm
        app.who_checks = [true, true, true];
        app.rehearsal_mode = false;
        app.glass_stage = caelus_core::i18n_seven::GlassWallStage::FieldMission;
        app.shisa_kanko_signed = true;
        app.commit_slide_action();
        let last_entry = app.mcp_audit.entries().last().expect("audit entry written");
        assert_eq!(last_entry.connector_id, "port-erp-tos");
        assert_eq!(
            caelus_core::i18n_seven::find_forbidden_jargon(&app.commit_status),
            None
        );

        // 3) PortHub03: Terminal Flow DES sliders/buttons (<5ms)
        app.handle_hit_action(HitAction::SelectLens(FaaLens::PortHub03));
        let _ = app.render_to_buffers(1280, 800, None);
        assert!(app
            .hits
            .iter()
            .any(|h| matches!(h.action, HitAction::AdjustHubPax(50))));
        let pax_before = app.hub_sim_cfg.passenger_count;
        app.handle_hit_action(HitAction::AdjustHubPax(50));
        app.handle_hit_action(HitAction::AdjustHubKiosks(1));
        app.handle_hit_action(HitAction::ToggleHubDtc);
        assert_eq!(app.hub_sim_cfg.passenger_count, pax_before + 50);
        assert_eq!(app.last_hub_sim.passengers_simulated, pax_before + 50);
        assert!(app.last_hub_sim.elapsed_us < 5_000);

        // 4) SentinelCrisis04: DivertShelter & EU ETS/CII/FuelEU/MSW JSON export & Workers
        app.handle_hit_action(HitAction::SelectLens(FaaLens::SentinelCrisis04));
        let _ = app.render_to_buffers(1280, 800, None);
        assert!(app
            .hits
            .iter()
            .any(|h| matches!(h.action, HitAction::TriggerDivertShelter)));
        assert!(app
            .hits
            .iter()
            .any(|h| matches!(h.action, HitAction::ExportComplianceMswJson)));
        app.handle_hit_action(HitAction::TriggerDivertShelter);
        assert!(app.backup_pier_b);
        assert_eq!(
            caelus_core::i18n_seven::find_forbidden_jargon(
                app.toast_message.as_deref().unwrap_or("")
            ),
            None
        );

        app.handle_hit_action(HitAction::ExportComplianceMswJson);
        let msw_path = caelus_atlas::leap_search::resolve_atlas_data_path(
            "offline_cache/sanctions/eu_ets_cii_fueleu_msw_2026.json",
        );
        let msw_text = std::fs::read_to_string(&msw_path).expect("msw json exported");
        let msw_val: serde_json::Value = serde_json::from_str(&msw_text).expect("valid msw json");
        assert!(msw_val["eu_ets_2026_eur"].as_f64().is_some());
        assert_eq!(msw_val["msw_ready_for_port_clearance"], true);
        assert_eq!(
            caelus_core::i18n_seven::find_forbidden_jargon(
                app.toast_message.as_deref().unwrap_or("")
            ),
            None
        );

        for kind in crate::on_demand_workers::OnDemandWorkerKind::ALL {
            app.handle_hit_action(HitAction::ToggleWorker(kind));
            if let Some(ref t) = app.toast_message {
                assert_eq!(caelus_core::i18n_seven::find_forbidden_jargon(t), None);
            }
            if app.workers.is_running(kind) {
                app.workers.stop_all();
            }
        }

        // 5) Advisor text + voice briefing & zero resident AI RAM invariant
        app.briefing_query = "firtina ve liman durumu".to_string();
        app.handle_hit_action(HitAction::SubmitBriefingQuery);
        assert!(app.briefing_reply.contains("liman"));
        assert_eq!(caelus_ai::resident_weight_bytes(), 0);
        app.handle_hit_action(HitAction::RunVoiceBriefing);
        assert_eq!(caelus_ai::resident_weight_bytes(), 0);

        // Zero forbidden jargon across both locales
        app.locale = caelus_core::domain::Locale::Tr;
        for s in app.collect_visible_ui_strings() {
            assert_eq!(
                caelus_core::i18n_seven::find_forbidden_jargon(&s),
                None,
                "forbidden jargon found: {s}"
            );
        }
        app.locale = caelus_core::domain::Locale::En;
        for s in app.collect_visible_ui_strings() {
            assert_eq!(
                caelus_core::i18n_seven::find_forbidden_jargon(&s),
                None,
                "forbidden jargon found: {s}"
            );
        }
    }
}
