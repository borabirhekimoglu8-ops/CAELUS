/**
 * The body of CAELUS: a round block of sea, drawn as a hologram, that speaks. The voice pushes the water in the
 * middle; the rings that run outwards follow the wave equation, and each kind of sound stands on the water
 * as its own figure, as sound does on a real dish of water. The user's numbers shape the block: the swell
 * is the wave height expected on arrival, and the sea bed and keel line appear once their depths are known.
 */

export interface SeaState {
  /** Expected wave height in metres, or null when it isn't known. */
  waveM: number | null;
  depthM: number | null;
  draftM: number | null;
  /** 0 calm, 1 when the plan is broken. */
  alarm: number;
}

export interface Look {
  /** Radians the block is turned and tilted by, on top of its own drift. */
  turn: number;
  tilt: number;
}

export interface Sea {
  draw(seconds: number, dt: number, letter: string | null, state: SeaState, look: Look): void;
  /** Where the keel line and the sea bed come nearest to the viewer, in canvas fractions from the top left. */
  marks(): { keel: [number, number]; bed: [number, number] };
  dispose(): void;
}

/** How hard a letter pushes the water, and which figure it makes (an index into FIGURES). */
const SOUNDS: Record<string, [number, number]> = {
  a: [1, 0], e: [0.8, 1], ı: [0.6, 2], i: [0.6, 3], o: [0.9, 4], ö: [0.8, 4], u: [0.7, 5], ü: [0.65, 5],
  m: [0.35, 4], n: [0.35, 2], l: [0.35, 1], r: [0.45, 3], s: [0.25, 3], ş: [0.25, 3], z: [0.3, 3], y: [0.35, 2], v: [0.3, 5],
};
/**
 * The sound a letter of any of the app's languages comes closest to, in the terms of SOUNDS. Turkish letters
 * are kept as they are; the rest lose their accents, and Greek vowels become Latin ones.
 */
export function soundOf(letter: string): string {
  if (letter in SOUNDS) return letter;
  const plain = letter.normalize('NFD')[0];
  return GREEK[plain] ?? plain;
}
const GREEK: Record<string, string> = {
  α: 'a', ε: 'e', η: 'i', ι: 'i', υ: 'i', ο: 'o', ω: 'o', μ: 'm', ν: 'n', λ: 'l', ρ: 'r', σ: 's', ς: 's', ζ: 'z', β: 'v', γ: 'y',
};
/** Lobes around the centre, and waves from the centre to the edge. */
const FIGURES: Array<[number, number]> = [[6, 11], [5, 13], [8, 15], [12, 17], [4, 10], [3, 12]];

const RINGS = 110;
const SPOKES = 288;
const CELLS = 128;
const MOTES = 1400;

const HEIGHT = `
uniform sampler2D uRings; uniform float uTime, uSwell, uVoice, uFigures[6];
const vec2 FIG[6] = vec2[6](${FIGURES.map(([m, k]) => `vec2(${m}.0,${k}.0)`).join(',')});
float ring(float r) {
  float at = clamp(r, 0.0, 1.0) * ${CELLS - 1}.0; int i = int(at);
  return mix(texelFetch(uRings, ivec2(i, 0), 0).r, texelFetch(uRings, ivec2(min(i + 1, ${CELLS - 1}), 0), 0).r, fract(at));
}
float wave(vec2 p, vec2 d, float k, float w, float ph) {
  float s = 0.5 + 0.5 * sin(dot(p, d) * k + uTime * w + ph);
  return pow(s, 2.2) - 0.35;
}
float height(vec2 p) {
  float r = length(p), a = atan(p.y, p.x);
  vec2 q = p + 0.06 * vec2(sin(p.y * 4.3 + uTime * 0.5), sin(p.x * 5.1 - uTime * 0.4));
  float h = 0.5 * wave(q, vec2(0.8, 0.6), 5.1, 1.1, 0.0) + 0.38 * wave(q, vec2(-0.35, 0.94), 7.3, 1.35, 1.7)
    + 0.22 * wave(q, vec2(0.53, 0.85), 12.7, 1.8, 4.0) + 0.13 * wave(q, vec2(-0.86, 0.51), 19.3, 2.3, 2.2)
    + 0.07 * wave(q, vec2(0.31, 0.95), 31.0, 3.1, 5.1) + 0.035 * wave(q, vec2(0.97, 0.24), 47.0, 4.0, 0.6);
  h *= uSwell * (1.0 - 0.6 * uVoice * exp(-r * r * 3.0));
  float fall = exp(-3.4 * r * r) * smoothstep(0.02, 0.2, r);
  for (int i = 0; i < 6; i++) h += uFigures[i] * 0.21 * fall * cos(FIG[i].x * a) * cos(FIG[i].y * r * 1.25 - 1.2) * (0.75 + 0.25 * sin(uTime * 9.0));
  return h + ring(r);
}`;

const HEAD = '#version 300 es\nprecision highp float; precision highp sampler2D;\n';

const SURFACE_VS = `${HEAD}${HEIGHT}
layout(location=0) in vec2 aP; uniform mat4 uView; uniform vec3 uEye;
out vec3 vP; out vec3 vN;
void main() {
  float h = height(aP), e = 0.006;
  vN = normalize(vec3(h - height(aP + vec2(e, 0.0)), e, h - height(aP + vec2(0.0, e))));
  vP = vec3(aP.x, h, aP.y); gl_Position = uView * vec4(vP, 1.0);
}`;
const SURFACE_FS = `${HEAD}
in vec3 vP; in vec3 vN; out vec4 o; uniform vec3 uEye, uLive, uHot; uniform float uTime, uVoice;
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vP);
  float r = length(vP.xz);
  float edge = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  float f = vP.y * 95.0, w = max(fwidth(f), 1e-4);
  float d = abs(fract(f) - 0.5); d = (0.5 - d) / w;
  float dense = smoothstep(0.9, 0.3, w);
  float line = exp(-d * d * 1.6) * dense + 0.22 * exp(-d * 0.5) * dense;
  float crest = smoothstep(0.03, 0.2, vP.y);
  vec3 sun = normalize(vec3(-0.45, 0.55, -0.7));
  float spec = pow(max(dot(reflect(-v, n), sun), 0.0), 420.0);
  float through = pow(max(dot(-v, sun) * 0.5 + 0.5, 0.0), 2.0) * smoothstep(-0.02, 0.16, vP.y);
  vec3 deep = vec3(0.008, 0.045, 0.095);
  vec3 c = mix(deep, uLive * 0.24, clamp(vP.y * 5.0 + 0.15, 0.0, 1.0));
  c += uLive * line * (0.3 + 1.0 * crest + 0.25 * edge);
  c += mix(uLive, vec3(1.0), 0.55) * (edge * 0.34 + spec * 1.3);
  c += mix(uLive, uHot, 0.5) * through * 0.5 + vec3(0.9, 1.0, 1.0) * crest * crest * 0.55;
  c += uLive * uVoice * 0.5 * exp(-r * r * 14.0);
  c += mix(uLive, vec3(1.0), 0.4) * smoothstep(0.985, 1.0, r) * 0.9;
  o = vec4(c, 0.9);
}`;

/** The wall of the block and what is under the water. y: 0 at the surface, 1 at the bottom of the wall. */
const WALL_VS = `${HEAD}${HEIGHT}
layout(location=0) in vec2 aP; uniform mat4 uView; uniform float uDeep; out vec2 vA; out vec3 vP;
void main() {
  vec2 p = vec2(cos(aP.x), sin(aP.x)); float h = height(p * 0.999);
  vP = vec3(p.x, mix(h, -uDeep, aP.y), p.y); vA = aP; gl_Position = uView * vec4(vP, 1.0);
}`;
const WALL_FS = `${HEAD}
in vec2 vA; in vec3 vP; out vec4 o; uniform vec3 uLive, uGold, uEye; uniform float uTime, uKeel, uKeelOn, uDeep, uVoice;
void main() {
  float down = clamp(-vP.y / uDeep, 0.0, 1.0);
  float f = down * 14.0, w = fwidth(f), d = (0.5 - abs(fract(f) - 0.5)) / max(w, 1e-4);
  float strata = exp(-d * d * 1.2) * 0.3;
  float ray = pow(0.5 + 0.5 * sin(vA.x * 23.0 + sin(vA.x * 7.0 + uTime * 0.35) * 2.5 + uTime * 0.2), 5.0);
  float facing = 1.0 - abs(dot(normalize(vec3(vP.x, 0.0, vP.z)), normalize(vec3(uEye.x, 0.0, uEye.z))));
  float fade = pow(1.0 - down, 1.7);
  vec3 c = uLive * (fade * (0.09 + 0.2 * ray + strata) + 0.16 * pow(facing, 5.0) * (1.0 - down)) * (1.0 + 0.8 * uVoice);
  float k = abs(vP.y + uKeel) / max(fwidth(vP.y), 1e-5);
  c += uGold * uKeelOn * (exp(-k * k * 0.5) + 0.12 * exp(-k * 0.18));
  o = vec4(c, 0.0);
}`;
const BED_VS = `${HEAD}
layout(location=0) in vec2 aP; uniform mat4 uView; uniform float uDeep; out vec2 vP;
void main() { vP = aP; gl_Position = uView * vec4(aP.x, -uDeep, aP.y, 1.0); }`;
const BED_FS = `${HEAD}
in vec2 vP; out vec4 o; uniform vec3 uLive; uniform float uTime, uBed, uVoice;
void main() {
  vec2 q = vP * 5.0; float c = 0.0;
  for (int i = 0; i < 3; i++) {
    q += 0.55 * sin(q.yx * 1.6 + uTime * vec2(0.5, -0.4) + float(i) * 1.9);
    vec2 s = sin(q * 1.5 + uTime * 0.2); c += pow(1.0 - abs(s.x + s.y) * 0.5, 7.0);
    q = mat2(0.8, 0.6, -0.6, 0.8) * q * 1.25;
  }
  float r = length(vP);
  float rim = smoothstep(0.975, 0.995, r);
  o = vec4(uLive * uBed * (0.04 + 0.26 * c * (1.0 - r * 0.45) + 0.5 * rim) * (1.0 + 0.6 * uVoice), 0.0);
}`;

/** Drops of light: some rise from the middle with the voice, the rest drift in the water. */
const MOTE_VS = `${HEAD}${HEIGHT}
layout(location=0) in vec4 aS; uniform mat4 uView; uniform float uDeep, uPx; out float vA;
void main() {
  float a = aS.x * 6.2832; vec3 p; float size;
  if (aS.w < 0.45) {
    float life = fract(uTime * (0.16 + 0.2 * aS.y) + aS.z), r = 0.03 + 0.2 * aS.y * aS.y + 0.16 * life * life;
    a += life * 2.4; p = vec3(cos(a) * r, 0.0, sin(a) * r);
    p.y = height(p.xz) + life * (0.2 + 0.55 * aS.z * aS.z);
    vA = uVoice * (1.0 - life) * smoothstep(0.0, 0.1, life) * 1.6; size = 1.5 + 2.2 * aS.y;
  } else {
    float r = 0.97 * sqrt(aS.y); a += uTime * 0.03 * (1.2 - r);
    p = vec3(cos(a) * r, -uDeep * fract(aS.z - uTime * 0.012), sin(a) * r);
    vA = 0.5 * (0.5 + 0.5 * sin(uTime * (0.6 + aS.x) + aS.z * 40.0)) * smoothstep(0.0, 0.15, -p.y / uDeep) * (1.0 + p.y / uDeep); size = 0.8 + aS.x;
  }
  gl_Position = uView * vec4(p, 1.0); gl_PointSize = size * uPx * 3.4 / gl_Position.w;
}`;
const MOTE_FS = `${HEAD}
in float vA; out vec4 o; uniform vec3 uLive;
void main() { float d = length(gl_PointCoord - 0.5) * 2.0; o = vec4(mix(uLive, vec3(1.0), 0.5) * vA * exp(-d * d * 3.0) * step(d, 1.0), 0.0); }`;

const QUAD_VS = `${HEAD}out vec2 vU; void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vU = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const BLUR_FS = `${HEAD}
in vec2 vU; out vec4 o; uniform sampler2D uTex; uniform vec2 uStep; uniform float uCut;
void main() {
  vec3 c = vec3(0.0); float s = 0.0;
  for (int i = -7; i <= 7; i++) { float g = exp(-float(i * i) / 18.0); c += g * max(texture(uTex, vU + uStep * float(i)).rgb - uCut, 0.0); s += g; }
  o = vec4(c / s, 1.0);
}`;
const FINAL_FS = `${HEAD}
in vec2 vU; out vec4 o; uniform sampler2D uTex, uGlow; uniform vec3 uPaper, uLive; uniform float uVoice;
void main() {
  vec2 q = (vU - vec2(0.5, 0.52)) * vec2(1.0, 1.35);
  vec3 back = uPaper + uLive * (0.035 + 0.05 * uVoice) * exp(-dot(q, q) * 7.0);
  vec3 c = back + texture(uTex, vU).rgb + texture(uGlow, vU).rgb * 1.15;
  c = mix(c, 1.0 - exp(-c * 1.25), smoothstep(0.25, 1.0, max(c.r, max(c.g, c.b))));
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  o = vec4(c + (n - 0.5) / 255.0, 1.0);
}`;

type Vec3 = [number, number, number];
const TEAL: Vec3 = [0.2, 0.8, 0.86];
const CORAL: Vec3 = [1, 0.42, 0.34];
const GOLD: Vec3 = [0.89, 0.72, 0.42];

/** A column-major view-projection matrix looking at `at` from `eye`. */
function camera(eye: Vec3, at: Vec3, fov: number, aspect: number): Float32Array {
  const norm = (v: Vec3): Vec3 => {
    const l = Math.hypot(...v);
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const z = norm([eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]]);
  const x = norm(cross([0, 1, 0], z));
  const y = cross(z, x);
  const [near, far] = [0.5, 12];
  const f = 1 / Math.tan(fov / 2);
  const [a, b] = [(far + near) / (near - far), (2 * far * near) / (near - far)];
  const out = new Float32Array(16);
  for (let i = 0; i < 3; i += 1) {
    out[i * 4] = (f / aspect) * x[i];
    out[i * 4 + 1] = f * y[i];
    out[i * 4 + 2] = a * z[i];
    out[i * 4 + 3] = -z[i];
  }
  out[12] = (-f / aspect) * dot(x, eye);
  out[13] = -f * dot(y, eye);
  out[14] = -a * dot(z, eye) + b;
  out[15] = dot(z, eye);
  return out;
}

/** Sets up the sea on a canvas, or returns null where WebGL 2 isn't available. `paper` is the page's colour, 0 to 1. */
export function createSea(canvas: HTMLCanvasElement, paper: Vec3): Sea | null {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;

  const program = (vs: string, fs: string) => {
    const p = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(`The sea did not compile: ${gl.getAttachedShaders(p)?.map((s) => gl.getShaderInfoLog(s)).join(' ')}`);
    const places = new Map<string, WebGLUniformLocation | null>();
    const at = (name: string) => {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(p, name));
      return places.get(name) ?? null;
    };
    return { p, at };
  };
  const surface = program(SURFACE_VS, SURFACE_FS);
  const wall = program(WALL_VS, WALL_FS);
  const bed = program(BED_VS, BED_FS);
  const motes = program(MOTE_VS, MOTE_FS);
  const blur = program(QUAD_VS, BLUR_FS);
  const final = program(QUAD_VS, FINAL_FS);

  const mesh = (data: Float32Array, size: number, index?: Uint16Array) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, size, gl.FLOAT, false, 0, 0);
    if (index) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    }
    return vao;
  };
  /** A grid of `a` by `b` cells whose first direction closes on itself. */
  const grid = (a: number, b: number, place: (i: number, j: number) => [number, number]) => {
    const points = new Float32Array((a + 1) * (b + 1) * 2);
    const index = new Uint16Array(a * b * 6);
    let k = 0;
    for (let j = 0; j <= b; j += 1)
      for (let i = 0; i <= a; i += 1) {
        const v = j * (a + 1) + i;
        points.set(place(i / a, j / b), v * 2);
        if (i < a && j < b) {
          index.set([v, v + 1, v + a + 1, v + 1, v + a + 2, v + a + 1], k);
          k += 6;
        }
      }
    return { vao: mesh(points, 2, index), count: index.length };
  };
  const disc = grid(SPOKES, RINGS, (i, j) => [Math.cos(i * 2 * Math.PI) * j ** 1.15, Math.sin(i * 2 * Math.PI) * j ** 1.15]);
  const tube = grid(SPOKES, 1, (i, j) => [i * 2 * Math.PI, j]);
  const seeds = new Float32Array(MOTES * 4);
  for (let i = 0; i < seeds.length; i += 1) seeds[i] = Math.random();
  const drops = mesh(seeds, 4);
  const empty = gl.createVertexArray();

  const texture = (filter: number) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const ringTexture = texture(gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, CELLS, 1, 0, gl.RED, gl.FLOAT, null);
  const [scene, glowA, glowB] = [texture(gl.LINEAR), texture(gl.LINEAR), texture(gl.LINEAR)];
  const [drawTo, sceneTo, glowATo, glowBTo] = [0, 1, 2, 3].map(() => gl.createFramebuffer());
  const [colour, depth] = [gl.createRenderbuffer(), gl.createRenderbuffer()];
  const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);

  let [w, h, gw, gh] = [0, 0, 0, 0];
  const resize = () => {
    if (w === canvas.width && h === canvas.height) return;
    [w, h] = [canvas.width, canvas.height];
    [gw, gh] = [Math.max(1, w >> 2), Math.max(1, h >> 2)];
    for (const [t, f, tw, th] of [[scene, sceneTo, w, h], [glowA, glowATo, gw, gh], [glowB, glowBTo, gw, gh]] as const) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, drawTo);
    for (const [b, format, slot] of [[colour, gl.RGBA8, gl.COLOR_ATTACHMENT0], [depth, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]] as const) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, b);
    }
  };

  // The rings: the wave equation on a disc, u_tt = c²(u_rr + u_r / r) - damping, pushed in the middle.
  const u = new Float32Array(CELLS);
  const speed = new Float32Array(CELLS);
  let owed = 0;
  const step = (dt: number, push: number) => {
    const [dr, c2, s] = [1 / (CELLS - 1), 0.36, 1 / 240];
    for (owed = Math.min(owed + dt, 0.1); owed >= s; owed -= s) {
      for (let i = 0; i < CELLS; i += 1) {
        const [l, r] = [u[Math.max(0, i - 1)], u[Math.min(CELLS - 1, i + 1)]];
        const bend = i === 0 ? (4 * (u[1] - u[0])) / dr ** 2 : (l - 2 * u[i] + r) / dr ** 2 + (r - l) / (2 * dr * i * dr);
        const at = i * dr;
        speed[i] += s * (c2 * bend - speed[i] * (1.1 + 14 * at ** 6) - 6 * u[i] + push * Math.exp(-((at / 0.075) ** 2)));
      }
      for (let i = 0; i < CELLS; i += 1) u[i] += s * speed[i];
    }
  };

  const figures = new Float32Array(6);
  const eased = { swell: 0.05, alarm: 0, deep: 0.8, bed: 0, keel: 0.4, keelOn: 0, voice: 0 };
  let view = new Float32Array(16);
  let front: [number, number] = [0, 1];

  const project = (y: number): [number, number] => {
    const p = [front[0], y, front[1], 1];
    const at = (row: number) => p.reduce((sum, n, i) => sum + n * view[i * 4 + row], 0);
    return [0.5 + at(0) / at(3) / 2, 0.5 - at(1) / at(3) / 2];
  };

  return {
    draw(seconds, dt, letter, state, look) {
      if (gl.isContextLost()) return;
      resize();
      const [strength, figure] = letter === null ? [0, -1] : (SOUNDS[soundOf(letter)] ?? [/\p{L}/u.test(letter) ? 0.2 : 0, -1]);
      const toward = (key: keyof typeof eased, goal: number, s: number) => {
        eased[key] += (goal - eased[key]) * (1 - Math.exp(-dt / s));
      };
      toward('voice', letter === null ? 0 : 0.45 + 0.55 * strength, letter === null ? 0.5 : 0.09);
      toward('swell', 0.07 + 0.035 * Math.min(4, state.waveM ?? 0.6) + 0.03 * state.alarm, 1.2);
      toward('alarm', state.alarm, 0.8);
      const need = Math.max(state.depthM ?? 0, state.draftM ?? 0);
      toward('bed', state.depthM === null ? 0 : 1, 0.9);
      toward('keelOn', state.draftM === null ? 0 : 1, 0.6);
      toward('deep', state.depthM === null ? 0.8 : (0.8 * state.depthM) / need, 0.7);
      if (state.draftM !== null) toward('keel', state.depthM === null ? 0.45 : (0.8 * state.draftM) / need, 0.5);
      for (let i = 0; i < 6; i += 1) figures[i] += ((i === figure ? strength : 0) - figures[i]) * (1 - Math.exp(-dt / (i === figure ? 0.08 : 0.28)));
      step(dt, strength * 95 * Math.sin(seconds * 21));

      const aspect = w / h;
      const angle = 0.5 + 0.12 * Math.sin(seconds * 0.11) + look.turn;
      const up = 0.36 + 0.025 * Math.sin(seconds * 0.23) + look.tilt;
      const far = 3.75 * Math.max(1, 1.12 / aspect);
      const eye: Vec3 = [Math.sin(angle) * Math.cos(up) * far, Math.sin(up) * far, Math.cos(angle) * Math.cos(up) * far];
      view = camera(eye, [0, -0.34, 0], 0.58, aspect) as Float32Array<ArrayBuffer>;
      front = [Math.sin(angle), Math.cos(angle)];

      const live = TEAL.map((n, i) => n + (CORAL[i] - n) * eased.alarm) as Vec3;
      const use = ({ p, at }: ReturnType<typeof program>) => {
        gl.useProgram(p);
        gl.uniformMatrix4fv(at('uView'), false, view);
        gl.uniform3fv(at('uEye'), eye);
        gl.uniform3fv(at('uLive'), live);
        gl.uniform3fv(at('uGold'), GOLD);
        gl.uniform3fv(at('uHot'), eased.alarm > 0.5 ? CORAL : [0.35, 0.95, 0.75]);
        gl.uniform1f(at('uTime'), seconds % 3600);
        gl.uniform1f(at('uSwell'), eased.swell);
        gl.uniform1fv(at('uFigures'), figures);
        gl.uniform1f(at('uDeep'), eased.deep);
        gl.uniform1f(at('uVoice'), eased.voice);
        gl.uniform1f(at('uBed'), eased.bed);
        gl.uniform1f(at('uKeel'), eased.keel);
        gl.uniform1f(at('uKeelOn'), eased.keelOn);
        gl.uniform1f(at('uPx'), h / 420);
        gl.uniform1i(at('uRings'), 0);
      };

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, ringTexture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, CELLS, 1, gl.RED, gl.FLOAT, u);
      gl.bindFramebuffer(gl.FRAMEBUFFER, drawTo);
      gl.viewport(0, 0, w, h);
      gl.depthMask(true);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.CULL_FACE);
      gl.disable(gl.DEPTH_TEST);

      // The far wall and the bed, then the water, then the near wall over it. Alpha 0 adds light.
      if (eased.bed > 0.01) {
        gl.disable(gl.CULL_FACE);
        use(bed);
        gl.bindVertexArray(disc.vao);
        gl.drawElements(gl.TRIANGLES, disc.count, gl.UNSIGNED_SHORT, 0);
        gl.enable(gl.CULL_FACE);
      }
      use(wall);
      gl.bindVertexArray(tube.vao);
      gl.cullFace(gl.FRONT);
      gl.drawElements(gl.TRIANGLES, tube.count, gl.UNSIGNED_SHORT, 0);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.DEPTH_TEST);
      use(surface);
      gl.bindVertexArray(disc.vao);
      gl.drawElements(gl.TRIANGLES, disc.count, gl.UNSIGNED_SHORT, 0);
      gl.depthMask(false);
      use(motes);
      gl.bindVertexArray(drops);
      gl.drawArrays(gl.POINTS, 0, MOTES);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      use(wall);
      gl.bindVertexArray(tube.vao);
      gl.drawElements(gl.TRIANGLES, tube.count, gl.UNSIGNED_SHORT, 0);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);

      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, drawTo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, sceneTo);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);

      gl.bindVertexArray(empty);
      gl.useProgram(blur.p);
      gl.uniform1i(blur.at('uTex'), 0);
      gl.viewport(0, 0, gw, gh);
      for (const [from, to, dx, dy, cut] of [[scene, glowATo, 1.3 / gw, 0, 0.22], [glowA, glowBTo, 0, 1.3 / gh, 0]] as const) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, to);
        gl.bindTexture(gl.TEXTURE_2D, from);
        gl.uniform2f(blur.at('uStep'), dx, dy);
        gl.uniform1f(blur.at('uCut'), cut);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(final.p);
      gl.bindTexture(gl.TEXTURE_2D, scene);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, glowB);
      gl.uniform1i(final.at('uTex'), 0);
      gl.uniform1i(final.at('uGlow'), 1);
      gl.uniform3fv(final.at('uPaper'), paper);
      gl.uniform3fv(final.at('uLive'), live);
      gl.uniform1f(final.at('uVoice'), eased.voice);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    marks: () => ({ keel: project(-eased.keel), bed: project(-eased.deep) }),
    dispose: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
}
