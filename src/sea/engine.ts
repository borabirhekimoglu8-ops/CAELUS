// The horizon sea: raw WebGL 2, no library. An FFT ocean whose height follows the forecast, under a sky
// computed for the sun's place, with rings that run over the water while CAELUS speaks.
import { seaInputs, type SeaForecast, type SeaInputs } from './forecast';
import { BFS, FFT, PACK, PANO, SFS, SPEC, SVS, VS } from './shaders';
import { verticalField, type ShipPose } from './ship/pose';
import type { ShipLayer, SeaFrame, SeaTools } from './ship/shipLayer';
import { clamp, exposure, isDay, mix, skyLight, smooth, sunLight, type Vec3 } from './sky';

export type SeaTier = 'full' | 'phone' | 'still';

/** Wave grid, cloud noise, sky picture and water mesh for each kind of device. */
const SIZES = {
  full: { n: 256, noise: 64, panoW: 2048, panoH: 512, meshX: 260, meshY: 420 },
  phone: { n: 256, noise: 48, panoW: 1536, panoH: 384, meshX: 170, meshY: 300 },
  still: { n: 128, noise: 32, panoW: 768, panoH: 192, meshX: 96, meshY: 200 },
} as const;
/** The three patches of sea that are laid over each other, in metres. */
const PATCH: Vec3 = [1531, 271, 41];
const EYE = 14;
/** The sky is redrawn in this many strips, one a frame, so no frame has to draw all of it. */
const STRIPS = 16;

export interface SeaView {
  /** Where the horizon stands, as a share of the height from the top. */
  horizon: number;
  /** Where the words in the sky end, as a share of the height from the top. */
  words: number;
  /** 0 quiet, 0.45 thinking, 1.5 speaking. */
  voice: number;
  /** Seconds since the voice started. */
  voiceTime: number;
  turn: number;
  tilt: number;
  /** The ship on the water, when one was given with `setShip`. */
  ship?: ShipPose;
}

export interface HorizonSeaEngine {
  set(forecast: SeaForecast): void;
  draw(dt: number, view: SeaView): void;
  /** Puts a ship on the water, or takes it off; the one before gives back all it held. */
  setShip(make: ((tools: SeaTools) => ShipLayer) | null): void;
  dispose(): void;
}

type Target = WebGLFramebuffer & { t: WebGLTexture[] };
type Uniform = { at: WebGLUniformLocation | null; type: number; unit: number };
export type Program = { p: WebGLProgram; u: Map<string, Uniform> };
export type Value = number | number[] | Float32Array | WebGLTexture;

/** Returns null where the browser cannot draw it (no WebGL 2 or no floating point textures). */
export function createHorizonSea(canvas: HTMLCanvasElement, tier: SeaTier): HorizonSeaEngine | null {
  const context = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!context) return null;
  const gl: WebGL2RenderingContext = context;
  const float32 = !!gl.getExtension('EXT_color_buffer_float');
  if (!float32 && !gl.getExtension('EXT_color_buffer_half_float')) return null;
  gl.getExtension('OES_texture_float_linear');
  const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
  const size = SIZES[tier];
  const N = size.n;

  const SAMPLERS = new Map<number, number>([
    [gl.SAMPLER_2D, gl.TEXTURE_2D],
    [gl.SAMPLER_3D, gl.TEXTURE_3D],
    [gl.SAMPLER_2D_SHADOW, gl.TEXTURE_2D],
    [gl.SAMPLER_2D_ARRAY_SHADOW, gl.TEXTURE_2D_ARRAY],
  ]);

  const program = (vertex: string, fragment: string): Program => {
    const p = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'g');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(`The sea did not compile: ${gl.getAttachedShaders(p)?.map((s) => gl.getShaderInfoLog(s)).join(' ')}`);
    const u = new Map<string, Uniform>();
    const count: number = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) ?? 0;
    for (let i = 0, unit = 0; i < count; i += 1) {
      const info = gl.getActiveUniform(p, i)!;
      const sampler = SAMPLERS.has(info.type);
      // An array is listed by its first element.
      u.set(info.name.replace('[0]', ''), { at: gl.getUniformLocation(p, info.name), type: info.type, unit: sampler ? unit++ : -1 });
    }
    return { p, u };
  };

  const use = ({ p, u }: Program, values: Record<string, Value>) => {
    gl.useProgram(p);
    for (const [name, value] of Object.entries(values)) {
      const uniform = u.get(name);
      if (!uniform) continue;
      const { at, type, unit } = uniform;
      if (unit >= 0) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(SAMPLERS.get(type)!, value as WebGLTexture);
        gl.uniform1i(at, unit);
      } else if (type === gl.FLOAT) gl.uniform1f(at, value as number);
      else if (type === gl.INT) gl.uniform1i(at, value as number);
      else if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, value as number[]);
      else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, value as number[]);
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(at, value as number[]);
      else if (type === gl.FLOAT_MAT3) gl.uniformMatrix3fv(at, false, value as number[]);
      else gl.uniformMatrix4fv(at, false, value as number[]);
    }
  };

  const texture = (w: number, h: number, format: number, data: Float32Array | null, filter: number, wrapS: number, wrapT = wrapS) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (data) gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, gl.RGBA, gl.FLOAT, data);
    else gl.texStorage2D(gl.TEXTURE_2D, filter === gl.LINEAR_MIPMAP_LINEAR ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, format, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
    if (anisotropy && filter === gl.LINEAR_MIPMAP_LINEAR && w === h) gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  };
  const target = (textures: WebGLTexture[]): Target => {
    const f = gl.createFramebuffer() as Target;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    textures.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    f.t = textures;
    return f;
  };
  const mips = (t: WebGLTexture) => {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.generateMipmap(gl.TEXTURE_2D);
  };

  const programs = {
    pano: program(VS, PANO),
    spectrum: program(VS, SPEC),
    fft: program(VS, FFT),
    pack: program(VS, PACK),
    sea: program(SVS, SFS),
    sky: program(VS, BFS),
  };

  // Fixed seeds: the same forecast gives the same sea every time.
  let seed = 71;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const phases = new Float32Array(N * N * 4);
  for (let i = 0; i < phases.length; i += 1) phases[i] = random();
  const rnd = texture(N, N, gl.RGBA32F, phases, gl.NEAREST, gl.REPEAT);
  const fftFormat = float32 ? gl.RGBA32F : gl.RGBA16F;
  const swap = [0, 1].map(() => target([texture(N, N, fftFormat, null, gl.NEAREST, gl.REPEAT)]));
  const cascades = PATCH.map((length) => ({
    length,
    buffers: [0, 1].map(() =>
      target([texture(N, N, gl.RGBA16F, null, gl.LINEAR, gl.REPEAT), texture(N, N, gl.RGBA16F, null, gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT)])
    ),
    i: 0,
  }));
  const noise = noiseTexture(gl, size.noise, random);
  const panorama = (w: number, h: number) => target([texture(w, h, gl.RGBA16F, null, gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT, gl.CLAMP_TO_EDGE)]);
  const sharp = tier === 'still' ? null : [panorama(size.panoW, size.panoH), panorama(size.panoW, size.panoH)];
  const rough = panorama(768, 192);
  let shownSky = rough;
  /** -2: draw the rough sky; 0 and up: the next strip of the sharp one; -1: the sky is done. */
  let strip = -2;

  const empty = gl.createVertexArray();
  const mesh = gl.createVertexArray();
  const { meshX: X, meshY: Y } = size;
  const points = new Float32Array((X + 1) * (Y + 1) * 2);
  const index = new Uint32Array(X * Y * 6);
  for (let y = 0, n = 0; y <= Y; y += 1) for (let x = 0; x <= X; x += 1, n += 2) points.set([(x / X) * 2 - 1, y / Y], n);
  for (let y = 0, n = 0; y < Y; y += 1)
    for (let x = 0; x < X; x += 1, n += 6) {
      const a = y * (X + 1) + x;
      const b = a + X + 1;
      index.set([a, b, a + 1, a + 1, b, b + 1], n);
    }
  gl.bindVertexArray(mesh);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  const quad = (to: WebGLFramebuffer | null, w: number, h: number) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to);
    gl.viewport(0, 0, w, h);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  let sea: SeaInputs;
  let light: { ambient: Vec3; sun: Vec3; moon: number; exposure: number };
  let time = 300;
  let sharpOnce = false;

  const set = (forecast: SeaForecast) => {
    sea = seaInputs(forecast);
    const s = sea.sky.sun;
    const night = smooth(0.02, -0.22, s[1]);
    const moon = sea.sky.moonLit * smooth(-0.02, 0.25, sea.sky.moon[1]);
    const up = skyLight([0, 1, 0], s);
    const low = skyLight([s[0], 0.15, s[2]], s);
    const floor = [0.0011, 0.0016, 0.003];
    const veiled = 1 - (1 - sea.cloud[0] * 0.8) * (1 - sea.cloud[1] * 0.5);
    light = {
      ambient: up.map((x, i) => x * 2.4 + low[i] * 0.4 + floor[i] * 3 * night * (1 + 3 * moon)) as Vec3,
      sun: sunLight(s),
      moon,
      exposure: exposure(s[1]) * (1 + veiled * 0.55 * smooth(-0.1, 0.1, s[1])) * mix(1, 0.13, Math.pow(night * moon, 0.7)),
    };
    strip = -2;
    sharpOnce = false;
  };

  const paintSky = (to: Target, w: number, h: number, y: number, rows: number) => {
    use(programs.pano, {
      nz: noise, sun: sea.sky.sun, moon: sea.sky.moon, cc: sea.cloud, ml: light.moon, T: sea.timeS, wd: sea.windDir,
    });
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, y, w, rows);
    quad(to, w, h);
    gl.disable(gl.SCISSOR_TEST);
  };
  const skyStep = () => {
    if (strip === -2) {
      paintSky(rough, 768, 192, 0, 192);
      mips(rough.t[0]);
      shownSky = rough;
      strip = sharp && !sharpOnce ? 0 : -1;
    } else if (strip >= 0 && sharp) {
      const next = sharp[0] === shownSky ? sharp[1] : sharp[0];
      const rows = size.panoH / STRIPS;
      paintSky(next, size.panoW, size.panoH, strip * rows, rows);
      strip += 1;
      if (strip >= STRIPS) {
        strip = -1;
        sharpOnce = true;
        mips(next.t[0]);
        shownSky = next;
      }
    }
  };

  const waves = (dt: number) => {
    time += dt;
    const bands = [0, 0.139, 0.92, 99];
    cascades.forEach((c, ci) => {
      use(programs.spectrum, {
        rnd, L: c.length, k0: bands[ci], k1: bands[ci + 1], t: time, ci,
        A: sea.swell, B: sea.windSea, dA: sea.swellDir, dB: sea.windDir,
      });
      let a = 0;
      quad(swap[0], N, N);
      for (let v = 0; v < 2; v += 1)
        for (let n = 2; n <= N; n *= 2) {
          use(programs.fft, { s: swap[a].t[0], n, v });
          a ^= 1;
          quad(swap[a], N, N);
        }
      const old = c.buffers[c.i];
      c.i ^= 1;
      const next = c.buffers[c.i];
      use(programs.pack, {
        s: swap[a].t[0], old: old.t[1], L: c.length, ch: 1.15,
        fd: Math.exp(-dt / (ci ? 1.1 : 2.6)),
        fb: mix(0.3, [0.99, 0.99, 0.8][ci], smooth(5, 20, sea.wind)),
      });
      quad(next, N, N);
      mips(next.t[1]);
    });
  };

  const camera = (w: number, h: number, view: SeaView) => {
    const ty = Math.tan(verticalField(w / h));
    const tx = (ty * w) / h;
    // The horizon stays at the asked height of the screen.
    const pitch = view.tilt - Math.atan(ty * (1 - 2 * view.horizon));
    // Look a little to the side of the sun, so its road lies on the water.
    const az = (view.ship ? (view.ship.azimuth * Math.PI) / 180 : Math.atan2(sea.sky.sun[0], sea.sky.sun[2]) + 0.3) + view.turn;
    const f: Vec3 = [Math.sin(az) * Math.cos(pitch), Math.sin(pitch), Math.cos(az) * Math.cos(pitch)];
    const r: Vec3 = [Math.cos(az), 0, -Math.sin(az)];
    const u: Vec3 = [-Math.sin(az) * Math.sin(pitch), Math.cos(pitch), -Math.cos(az) * Math.sin(pitch)];
    const [near, far] = [2, 9e4];
    const A = (far + near) / (far - near);
    const B = (-2 * far * near) / (far - near);
    const matrix = [
      r[0] / tx, u[0] / ty, f[0] * A, f[0],
      r[1] / tx, u[1] / ty, f[1] * A, f[1],
      r[2] / tx, u[2] / ty, f[2] * A, f[2],
      0, 0, B, 0,
    ];
    return { az, pitch, tn: [tx, ty], basis: [...r, ...u, ...f], matrix };
  };

  const draw = (dt: number, view: SeaView) => {
    if (!sea || gl.isContextLost()) return;
    const [w, h] = [canvas.width, canvas.height];
    gl.disable(gl.DEPTH_TEST);
    skyStep();
    waves(dt);
    const cam = camera(w, h, view);
    const eye = view.ship?.eyeM ?? EYE;
    const layer = view.ship ? ship : null;
    const common = {
      // The sky behind the words is lifted by day and deepened by night; the water darkens towards the foot.
      res: [w, h], gg: isDay(sea.sky.sun) ? [0.93, 0.95, 0.94, 0.55] : [0.035, 0.08, 0.15, 0.66], // The day's water is bright, so it darkens sooner under the horizon.
      // Round a ship the water stays clear, for its reflection and its wake, and darkens only towards the foot.
      deep: view.ship ? 1.5 : isDay(sea.sky.sun) ? 0.17 : 0.4, alt: [0.95, 1 - view.horizon, Math.max(1 - view.words, 1 - view.horizon + 0.08)],
      pano: shownSky.t[0], sun: sea.sky.sun, moon: sea.sky.moon, sunC: light.sun, amb: light.ambient,
      ml: light.moon, ex: light.exposure, vis: 26e3, nz: noise, eye, vp: cam.matrix,
    };
    use(programs.sky, { ...common, cam: cam.basis, tn: cam.tn });
    quad(null, w, h);
    const shown = cascades.map((c) => c.buffers[c.i].t);
    const frame: SeaFrame = {
      common, sun: sea.sky.sun, moon: sea.sky.moon, waveM: sea.height, seconds: time, dt, patches: PATCH,
      heights: [shown[0][0], shown[1][0], shown[2][0]],
    };
    const onWater = layer?.before(frame, view.ship!, w, h) ?? {};
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const half = Math.atan(cam.tn[0] / Math.cos(cam.pitch - Math.atan(cam.tn[1]))) + 0.24;
    const step = (2 * half) / X;
    const bottom = -(cam.pitch - Math.atan(cam.tn[1]));
    const nearest = Math.max(3, (eye / Math.tan(clamp(bottom + 0.12, 0.12, 1.4))) * 0.55);
    const farthest = 18200;
    use(layer?.seaProgram ?? programs.sea, {
      ...common, ...onWater, LL: PATCH, off: layer?.offset ?? [0, 0], yaw: [Math.round(cam.az / step) * step, half],
      d0: shown[0][0], d1: shown[1][0], d2: shown[2][0], g0: shown[0][1], g1: shown[1][1], g2: shown[2][1],
      rm: farthest, rn: nearest, dr: Math.log(farthest / nearest) / Y, U: sea.wind, Hs: sea.height,
      voice: view.voice, vt: view.voiceTime, vc: [Math.sin(cam.az) * 95, 0, Math.cos(cam.az) * 95], T: time,
    });
    gl.bindVertexArray(mesh);
    gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
    layer?.after(frame, view.ship!, w, h);
  };

  let ship: ShipLayer | null = null;
  const setShip: HorizonSeaEngine['setShip'] = (make) => {
    ship?.dispose();
    ship = make?.({ gl, program, use, quad }) ?? null;
  };

  // The context is given back whole, so every program, texture and buffer goes with it.
  return { set, draw, setShip, dispose: () => gl.getExtension('WEBGL_lose_context')?.loseContext() };
}

/** Repeating value noise in three dimensions; the clouds and the foam take their shapes from it. */
function noiseTexture(gl: WebGL2RenderingContext, S: number, random: () => number): WebGLTexture {
  const octaves = ([[4, 0.5], [8, 0.27], [16, 0.15], [32, 0.08]] as const).map(([f, weight]) => {
    const lattice = new Float32Array(f ** 3);
    for (let i = 0; i < lattice.length; i += 1) lattice[i] = random();
    const steps = Array.from({ length: S }, (_, i) => {
      const x = (i * f) / S;
      const q = Math.floor(x);
      const t = x - q;
      return [q, (q + 1) % f, t * t * t * (t * (t * 6 - 15) + 10)] as const;
    });
    return { f, weight, lattice, steps };
  });
  const sum = new Float32Array(S ** 3);
  for (const { f, weight, lattice: v, steps } of octaves) {
    let n = 0;
    for (let z = 0; z < S; z += 1) {
      const [z0, z1, tz] = steps[z];
      for (let y = 0; y < S; y += 1) {
        const [y0, y1, ty] = steps[y];
        const [a, b, c, d] = [(z0 * f + y0) * f, (z0 * f + y1) * f, (z1 * f + y0) * f, (z1 * f + y1) * f];
        for (let x = 0; x < S; x += 1) {
          const [x0, x1, tx] = steps[x];
          const A = v[a + x0] + (v[a + x1] - v[a + x0]) * tx;
          const B = v[b + x0] + (v[b + x1] - v[b + x0]) * tx;
          const C = v[c + x0] + (v[c + x1] - v[c + x0]) * tx;
          const D = v[d + x0] + (v[d + x1] - v[d + x0]) * tx;
          const e = A + (B - A) * ty;
          sum[n] += weight * (e + (C + (D - C) * ty - e) * tz);
          n += 1;
        }
      }
    }
  }
  const bytes = new Uint8Array(S ** 3);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = clamp((sum[i] - 0.5) * 1.75 + 0.5, 0, 1) * 255;
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, S, S, S, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
  gl.generateMipmap(gl.TEXTURE_3D);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return t;
}
