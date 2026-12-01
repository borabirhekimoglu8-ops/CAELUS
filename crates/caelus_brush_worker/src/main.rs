#![forbid(unsafe_code)]
#![deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use caelus_brush_worker::{
    build_harbor_twin_splats, build_perspective_orbit_matrix, load_ply_splat_vertices,
    GaussianSplat3D, BRUSH_3DGS_WGSL,
};
use std::env;
use std::path::Path;
use std::process::ExitCode;
use std::sync::Arc;
use winit::application::ApplicationHandler;
use winit::dpi::LogicalSize;
use winit::event::{ElementState, MouseButton, MouseScrollDelta, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::keyboard::{Key, NamedKey};
use winit::window::{Window, WindowId};

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct Uniforms {
    view_proj: [[f32; 4]; 4],
    viewport_wh: [f32; 2],
    time_sec: f32,
    _pad: f32,
}

fn brush_wgpu_backends() -> wgpu::Backends {
    let default_backend = if cfg!(target_os = "windows") {
        // On Windows laptops (e.g. ThinkPad Intel Iris Xe), probing broken Vulkan ICDs (igvk64.dll)
        // or OpenGL can crash or contend with caelus_ui (glow); default to native DX12.
        wgpu::Backends::DX12
    } else {
        wgpu::Backends::PRIMARY
    };
    wgpu::Backends::from_env().unwrap_or(default_backend)
}

fn run_self_test(port: &str) -> i32 {
    let splats = build_harbor_twin_splats(port);
    let mut desc = wgpu::InstanceDescriptor::new_without_display_handle();
    desc.backends = brush_wgpu_backends();
    let instance = wgpu::Instance::new(desc);
    let adapter_opt = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::LowPower,
        compatible_surface: None,
        force_fallback_adapter: false,
        apply_limit_buckets: false,
    }));

    let mut gpu_shader_verified = false;
    let mut adapter_name = "headless-cpu-fallback".to_string();

    if let Ok(adapter) = adapter_opt {
        adapter_name = adapter.get_info().name;
        if let Ok((device, _queue)) =
            pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default()))
        {
            let _shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some("brush-3dgs-wgsl-check"),
                source: wgpu::ShaderSource::Wgsl(BRUSH_3DGS_WGSL.into()),
            });
            gpu_shader_verified = true;
        }
    }

    println!(
        "CAELUS_BRUSH_3DGS_SELF_TEST_OK port={} splats={} gpu_shader_verified={} adapter={}",
        port,
        splats.len(),
        gpu_shader_verified,
        adapter_name
    );
    0
}

struct GpuTwinState {
    window: Arc<Window>,
    surface: wgpu::Surface<'static>,
    device: wgpu::Device,
    queue: wgpu::Queue,
    config: wgpu::SurfaceConfiguration,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    instance_buf: wgpu::Buffer,
    instance_count: u32,
    started_at: std::time::Instant,
}

struct BrushApp {
    port: String,
    splats: Vec<GaussianSplat3D>,
    state: Option<GpuTwinState>,
    orbit_yaw_rad: f32,
    orbit_pitch_rad: f32,
    orbit_dist: f32,
    dragging: bool,
    last_cursor: Option<(f64, f64)>,
}

impl BrushApp {
    fn current_view_proj(&self, width: u32, height: u32) -> [[f32; 4]; 4] {
        let aspect = (width.max(1) as f32) / (height.max(1) as f32);
        build_perspective_orbit_matrix(
            self.orbit_yaw_rad,
            self.orbit_pitch_rad,
            self.orbit_dist,
            aspect,
        )
    }
}

impl ApplicationHandler for BrushApp {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.state.is_some() {
            return;
        }
        let attrs = Window::default_attributes()
            .with_title(format!("CAELUS 3DGS Port Twin [{}] - wgpu", self.port))
            .with_inner_size(LogicalSize::new(960.0, 620.0));
        let Ok(window) = event_loop.create_window(attrs).map(Arc::new) else {
            event_loop.exit();
            return;
        };

        let mut desc = wgpu::InstanceDescriptor::new_with_display_handle(Box::new(
            event_loop.owned_display_handle(),
        ));
        desc.backends = brush_wgpu_backends();
        let instance = wgpu::Instance::new(desc);
        let Ok(surface) = instance.create_surface(window.clone()) else {
            event_loop.exit();
            return;
        };
        let Ok(adapter) =
            pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::LowPower,
                compatible_surface: Some(&surface),
                force_fallback_adapter: false,
                apply_limit_buckets: false,
            }))
        else {
            event_loop.exit();
            return;
        };
        let Ok((device, queue)) =
            pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default()))
        else {
            event_loop.exit();
            return;
        };

        let size = window.inner_size();
        let Some(mut config) =
            surface.get_default_config(&adapter, size.width.max(1), size.height.max(1))
        else {
            event_loop.exit();
            return;
        };
        config.present_mode = wgpu::PresentMode::Fifo;
        let format = config.format;
        surface.configure(&device, &config);

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("brush-3dgs"),
            source: wgpu::ShaderSource::Wgsl(BRUSH_3DGS_WGSL.into()),
        });

        let uniforms = Uniforms {
            view_proj: self.current_view_proj(config.width, config.height),
            viewport_wh: [config.width as f32, config.height as f32],
            time_sec: 0.0,
            _pad: 0.0,
        };
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("uniforms"),
            size: std::mem::size_of::<Uniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        queue.write_buffer(&uniform_buf, 0, bytemuck::bytes_of(&uniforms));

        let bind_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("brush-bgl"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("brush-bg"),
            layout: &bind_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform_buf.as_entire_binding(),
            }],
        });

        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("brush-pl"),
            bind_group_layouts: &[Some(&bind_layout)],
            immediate_size: 0,
        });

        let instance_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("splats"),
            size: (self.splats.len() * std::mem::size_of::<GaussianSplat3D>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        queue.write_buffer(&instance_buf, 0, bytemuck::cast_slice(&self.splats));

        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("brush-3dgs-pipe"),
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[Some(wgpu::VertexBufferLayout {
                    array_stride: std::mem::size_of::<GaussianSplat3D>() as wgpu::BufferAddress,
                    step_mode: wgpu::VertexStepMode::Instance,
                    attributes: &[
                        wgpu::VertexAttribute {
                            format: wgpu::VertexFormat::Float32x3,
                            offset: 0,
                            shader_location: 0,
                        },
                        wgpu::VertexAttribute {
                            format: wgpu::VertexFormat::Float32,
                            offset: 12,
                            shader_location: 1,
                        },
                        wgpu::VertexAttribute {
                            format: wgpu::VertexFormat::Float32x3,
                            offset: 16,
                            shader_location: 2,
                        },
                        wgpu::VertexAttribute {
                            format: wgpu::VertexFormat::Float32x3,
                            offset: 28,
                            shader_location: 3,
                        },
                    ],
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: wgpu::PipelineCompilationOptions::default(),
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });

        window.request_redraw();
        self.state = Some(GpuTwinState {
            window,
            surface,
            device,
            queue,
            config,
            pipeline,
            uniform_buf,
            bind_group,
            instance_buf,
            instance_count: self.splats.len() as u32,
            started_at: std::time::Instant::now(),
        });
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        if self.state.is_none() {
            return;
        }
        match event {
            WindowEvent::CloseRequested => {
                // Dropping GPU state releases 100% RAM/VRAM before exit.
                self.state = None;
                event_loop.exit();
            }
            WindowEvent::Resized(new_size) => {
                if let Some(st) = self.state.as_mut() {
                    if new_size.width > 0 && new_size.height > 0 {
                        st.config.width = new_size.width;
                        st.config.height = new_size.height;
                        st.surface.configure(&st.device, &st.config);
                        st.window.request_redraw();
                    }
                }
            }
            WindowEvent::MouseInput { state, button, .. } => {
                if button == MouseButton::Left || button == MouseButton::Right {
                    self.dragging = state == ElementState::Pressed;
                    if !self.dragging {
                        self.last_cursor = None;
                    }
                }
            }
            WindowEvent::CursorMoved { position, .. } => {
                if self.dragging {
                    if let Some((px, py)) = self.last_cursor {
                        let dx = (position.x - px) as f32;
                        let dy = (position.y - py) as f32;
                        self.orbit_yaw_rad -= dx * 0.008;
                        self.orbit_pitch_rad =
                            (self.orbit_pitch_rad + dy * 0.007).clamp(-1.32, 1.32);
                        if let Some(st) = self.state.as_ref() {
                            st.window.request_redraw();
                        }
                    }
                }
                self.last_cursor = Some((position.x, position.y));
            }
            WindowEvent::MouseWheel { delta, .. } => {
                let dy = match delta {
                    MouseScrollDelta::LineDelta(_, y) => y * 24.0,
                    MouseScrollDelta::PixelDelta(pos) => pos.y as f32,
                };
                self.orbit_dist =
                    (self.orbit_dist * (1.0 - dy * 0.003).clamp(0.75, 1.30)).clamp(0.70, 7.5);
                if let Some(st) = self.state.as_ref() {
                    st.window.request_redraw();
                }
            }
            WindowEvent::KeyboardInput { event: key_ev, .. }
                if key_ev.state == ElementState::Pressed =>
            {
                match &key_ev.logical_key {
                    Key::Named(NamedKey::Escape) => {
                        self.state = None;
                        event_loop.exit();
                    }
                    Key::Character(s) if s.eq_ignore_ascii_case("r") => {
                        self.orbit_yaw_rad = 0.45;
                        self.orbit_pitch_rad = 0.48;
                        self.orbit_dist = 2.45;
                        if let Some(st) = self.state.as_ref() {
                            st.window.request_redraw();
                        }
                    }
                    _ => {}
                }
            }
            WindowEvent::RedrawRequested => {
                let (w, h) = if let Some(st) = self.state.as_ref() {
                    (st.config.width, st.config.height)
                } else {
                    (960, 620)
                };
                let view_proj = self.current_view_proj(w, h);
                let Some(st) = self.state.as_mut() else {
                    return;
                };
                let t = st.started_at.elapsed().as_secs_f32();
                let uniforms = Uniforms {
                    view_proj,
                    viewport_wh: [st.config.width as f32, st.config.height as f32],
                    time_sec: t,
                    _pad: 0.0,
                };
                st.queue
                    .write_buffer(&st.uniform_buf, 0, bytemuck::bytes_of(&uniforms));
                if let wgpu::CurrentSurfaceTexture::Success(frame)
                | wgpu::CurrentSurfaceTexture::Suboptimal(frame) =
                    st.surface.get_current_texture()
                {
                    let view = frame
                        .texture
                        .create_view(&wgpu::TextureViewDescriptor::default());
                    let mut encoder =
                        st.device
                            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                                label: Some("brush-enc"),
                            });
                    {
                        let mut rpass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                            label: Some("brush-pass"),
                            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                                view: &view,
                                resolve_target: None,
                                depth_slice: None,
                                ops: wgpu::Operations {
                                    load: wgpu::LoadOp::Clear(wgpu::Color {
                                        r: 0.05,
                                        g: 0.09,
                                        b: 0.14,
                                        a: 1.0,
                                    }),
                                    store: wgpu::StoreOp::Store,
                                },
                            })],
                            depth_stencil_attachment: None,
                            occlusion_query_set: None,
                            timestamp_writes: None,
                            multiview_mask: None,
                        });
                        rpass.set_pipeline(&st.pipeline);
                        rpass.set_bind_group(0, &st.bind_group, &[]);
                        rpass.set_vertex_buffer(0, st.instance_buf.slice(..));
                        rpass.draw(0..6, 0..st.instance_count);
                    }
                    st.queue.submit(Some(encoder.finish()));
                    st.queue.present(frame);
                }
                st.window.request_redraw();
            }
            _ => {}
        }
    }

    fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
        event_loop.set_control_flow(ControlFlow::WaitUntil(
            std::time::Instant::now() + std::time::Duration::from_millis(33),
        ));
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().collect();
    let self_test = args.iter().any(|a| a == "--self-test");
    let port = args
        .windows(2)
        .find(|w| w[0] == "--port")
        .map_or_else(|| "TRSEF".to_string(), |w| w[1].clone());
    let ply_arg = args
        .windows(2)
        .find(|w| w[0] == "--ply")
        .map(|w| w[1].clone());

    if self_test {
        let code = run_self_test(&port);
        return if code == 0 {
            ExitCode::SUCCESS
        } else {
            ExitCode::FAILURE
        };
    }

    let splats = if let Some(ref ply_path) = ply_arg {
        match load_ply_splat_vertices(Path::new(ply_path)) {
            Ok(loaded) => loaded,
            Err(err) => {
                eprintln!("caelus-brush-worker failed to load {ply_path}: {err}");
                return ExitCode::FAILURE;
            }
        }
    } else {
        build_harbor_twin_splats(&port)
    };

    let Ok(event_loop) = EventLoop::new() else {
        return ExitCode::FAILURE;
    };
    let mut app = BrushApp {
        port: port.clone(),
        splats,
        state: None,
        orbit_yaw_rad: 0.45,
        orbit_pitch_rad: 0.48,
        orbit_dist: 2.45,
        dragging: false,
        last_cursor: None,
    };
    if event_loop.run_app(&mut app).is_err() {
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}
