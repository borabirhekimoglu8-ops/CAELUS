/**
 * Phase 1.1 spike (prompt 31). Not for merge. Proves inside MapLibre v5: globe + custom sea shader,
 * 3,000 points and one uninterrupted flight from the planet to a 200 m ship.
 * The points and the ship are synthetic test geometry, never app data.
 */
import maplibregl, { type CustomLayerInterface, type CustomRenderMethodInput } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { PMTiles, Protocol } from 'pmtiles';
import { registerCaelusPmtilesProtocol } from '../../src/map/pmtilesProtocol';

/** Set by the one-file build for the owner's speed test: the same data carried inside the page. */
const inline = (window as unknown as { CAELUS_SPIKE?: { basemap: string; ship: object; workerUrl?: string } }).CAELUS_SPIKE;

const SHIP_AT: [number, number] = [103.8, 1.17];
const SHIP_LENGTH_M = 200;
const STOPS = {
  planet: { center: [62, 18] as [number, number], zoom: 1.7, pitch: 0, bearing: 0 },
  strait: { zoom: 10.5, pitch: 40, bearing: 10 },
  ship: { zoom: 18, pitch: 64, bearing: 38 },
};
const FLIGHT_MS = 9000;

// Hosted pages that refuse blob workers ship MapLibre's worker as their own file.
if (inline?.workerUrl) maplibregl.setWorkerUrl(inline.workerUrl);
const protocol: Protocol = registerCaelusPmtilesProtocol(maplibregl as never);
let tileUrl = `pmtiles://${location.origin}/tiles/basemap.pmtiles`;
if (inline) {
  const bytes = Uint8Array.from(atob(inline.basemap), (c) => c.charCodeAt(0));
  protocol.add(new PMTiles({ getKey: () => 'inline', getBytes: async (o, l) => ({ data: bytes.buffer.slice(o, o + l) }) }));
  tileUrl = 'pmtiles://inline';
}

const map = new maplibregl.Map({
  container: 'map',
  center: STOPS.planet.center,
  zoom: STOPS.planet.zoom,
  maxZoom: 19,
  maxPitch: 70,
  attributionControl: false,
  style: {
    version: 8,
    projection: { type: 'globe' },
    // The shipped archive has zoom 6 tiles for Europe only; stop at 5 so the rest of the world keeps its coast.
    sources: { base: { type: 'vector', tiles: [`${tileUrl}/{z}/{x}/{y}`], maxzoom: 5 } },
    layers: [
      { id: 'ocean', type: 'background', paint: { 'background-color': '#071729' } },
      { id: 'land', type: 'fill', source: 'base', 'source-layer': 'land', paint: { 'fill-color': '#0c2033' } },
      { id: 'coast', type: 'line', source: 'base', 'source-layer': 'coastline', paint: { 'line-color': '#2b5873', 'line-width': 1 } },
    ],
  },
});

const zoomNow = () => map.getZoom();
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/* ---------- global sea light: additive glints on a mercator grid, projected by MapLibre ---------- */

const N = 192;
function grid(): Float32Array {
  const out = new Float32Array(N * N * 6 * 2);
  let k = 0;
  const put = (x: number, y: number) => { out[k++] = x / N; out[k++] = y / N; };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    put(i, j); put(i, j + 1); put(i + 1, j);
    put(i + 1, j); put(i, j + 1); put(i + 1, j + 1);
  }
  return out;
}

const programs = new Map<string, WebGLProgram>();
let gridBuffer: WebGLBuffer | null = null;
const seaLayer: CustomLayerInterface = {
  id: 'sea-light',
  type: 'custom',
  renderingMode: '2d',
  onAdd(_m, gl) {
    gridBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, gridBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, grid(), gl.STATIC_DRAW);
  },
  render(gl, args: CustomRenderMethodInput) {
    const fade = 1 - smooth(4.5, 7, zoomNow());
    if (fade <= 0) return;
    const g = gl as WebGL2RenderingContext;
    let program = programs.get(args.shaderData.variantName);
    if (!program) {
      const compile = (type: number, src: string) => {
        const s = g.createShader(type)!;
        g.shaderSource(s, src);
        g.compileShader(s);
        if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s) ?? 'shader');
        return s;
      };
      program = g.createProgram()!;
      g.attachShader(program, compile(g.VERTEX_SHADER, `#version 300 es
        ${args.shaderData.vertexShaderPrelude}
        ${args.shaderData.define}
        in vec2 a_pos; out vec2 v_pos;
        void main() { v_pos = a_pos; gl_Position = projectTile(a_pos); }`));
      g.attachShader(program, compile(g.FRAGMENT_SHADER, `#version 300 es
        precision highp float;
        in vec2 v_pos; out vec4 color; uniform float u_time; uniform float u_fade;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          float n = noise(v_pos * 420.0 + vec2(u_time * 0.08, 0.0)) * noise(v_pos * 910.0 - vec2(0.0, u_time * 0.11));
          float a = smoothstep(0.35, 0.8, n) * 0.35 * u_fade;
          color = vec4(vec3(0.16, 0.42, 0.55) * a, a);
        }`));
      g.linkProgram(program);
      if (!g.getProgramParameter(program, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(program) ?? 'link');
      programs.set(args.shaderData.variantName, program);
    }
    const d = args.defaultProjectionData;
    g.useProgram(program);
    const u = (name: string) => g.getUniformLocation(program!, name);
    g.uniformMatrix4fv(u('u_projection_matrix'), false, d.mainMatrix as Float32Array);
    g.uniformMatrix4fv(u('u_projection_fallback_matrix'), false, d.fallbackMatrix as Float32Array);
    g.uniform4f(u('u_projection_tile_mercator_coords'), ...(d.tileMercatorCoords as [number, number, number, number]));
    g.uniform4f(u('u_projection_clipping_plane'), ...(d.clippingPlane as [number, number, number, number]));
    g.uniform1f(u('u_projection_transition'), d.projectionTransition);
    g.uniform1f(u('u_time'), performance.now() / 1000);
    g.uniform1f(u('u_fade'), fade);
    g.bindBuffer(g.ARRAY_BUFFER, gridBuffer);
    const loc = g.getAttribLocation(program, 'a_pos');
    g.enableVertexAttribArray(loc);
    g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    g.drawArrays(g.TRIANGLES, 0, N * N * 6);
  },
};

/* ---------- ship and near sea in ship-local metres (keeps GPU numbers small) ---------- */

const scene = new THREE.Scene();
const camera = new THREE.Camera();
let renderer: THREE.WebGLRenderer;
const seaMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  uniforms: { u_time: { value: 0 }, u_fade: { value: 0 } },
  vertexShader: `varying vec2 v; void main() { v = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `varying vec2 v; uniform float u_time; uniform float u_fade;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
    void main() {
      vec2 q = mat2(0.87, 0.5, -0.5, 0.87) * v;
      float w = noise(q * vec2(0.035, 0.11) + vec2(u_time * 0.35, 0.0)) * 0.65 + noise(q * vec2(0.11, 0.31) - vec2(0.0, u_time * 0.6)) * 0.35;
      float far = 1.0 - smoothstep(600.0, 1900.0, length(v));
      float a = smoothstep(0.52, 0.85, w) * 0.45 * far * u_fade;
      gl_FragColor = vec4(0.18, 0.46, 0.6, a);
    }`,
});
const near = new THREE.PlaneGeometry(4000, 4000, 1, 1).rotateX(-Math.PI / 2);
scene.add(new THREE.Mesh(near, seaMaterial));
scene.add(new THREE.HemisphereLight(0xdfefff, 0x0a1a2a, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(-1, 1.2, 0.6);
scene.add(sun);
const ship = new THREE.Group();
scene.add(ship);
function placeShip(model: THREE.Object3D) {
  model.getObjectByName('LOD1')?.removeFromParent(); // the file carries both levels in one place
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  model.position.set(-centre.x, -box.min.y, -centre.z);
  ship.add(model);
  ship.scale.setScalar(SHIP_LENGTH_M / Math.max(size.x, size.z));
  (window as unknown as Record<string, unknown>).__shipModel = model;
  map.triggerRepaint();
}

function loadShip() {
  if (inline) return placeShip(new THREE.ObjectLoader().parse(inline.ship));
  const ktx2 = new KTX2Loader().setTranscoderPath('/libs/basis/').detectSupport(renderer);
  const loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  loader.load('/assets/models/tanker.glb', (gltf) => placeShip(gltf.scene));
}

let lastMvp: number[] | null = null;
const shipLayer: CustomLayerInterface = {
  id: 'ship-local',
  type: 'custom',
  renderingMode: '3d',
  onAdd(m, gl) {
    renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true });
    renderer.autoClear = false;
    loadShip();
  },
  render(_gl, args: CustomRenderMethodInput) {
    const fade = smooth(10.5, 13, zoomNow());
    if (fade <= 0) return;
    seaMaterial.uniforms.u_time.value = performance.now() / 1000;
    seaMaterial.uniforms.u_fade.value = fade;
    ship.visible = zoomNow() > 12.5;
    const main = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as number[]);
    const local = new THREE.Matrix4().fromArray(map.transform.getMatrixForModel(SHIP_AT, 0) as number[]);
    camera.projectionMatrix = main.multiply(local);
    lastMvp = camera.projectionMatrix.toArray();
    renderer.resetState();
    renderer.render(scene, camera);
  },
};

/** Worst screen error, in pixels, of float32 arithmetic against float64 for points on the hull. */
function jitterPx(): number {
  if (!lastMvp) return 0;
  const f = Math.fround;
  const { width, height } = map.getCanvas().getBoundingClientRect();
  let worst = 0;
  for (const p of [[-100, 0, 0], [100, 0, 0], [0, 25, 0], [0, 0, 16], [57.3, 4.1, -13.7]]) {
    const at = (row: number, single: boolean) => {
      const m = lastMvp!;
      if (!single) return m[row] * p[0] + m[4 + row] * p[1] + m[8 + row] * p[2] + m[12 + row];
      return f(f(f(f(f(m[row]) * f(p[0])) + f(f(m[4 + row]) * f(p[1]))) + f(f(m[8 + row]) * f(p[2]))) + f(m[12 + row]));
    };
    const dx = (at(0, true) / at(3, true) - at(0, false) / at(3, false)) * (width / 2);
    const dy = (at(1, true) / at(3, true) - at(1, false) / at(3, false)) * (height / 2);
    worst = Math.max(worst, Math.hypot(dx, dy));
  }
  return worst;
}

/* ---------- 3,000 synthetic points ---------- */

function points() {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const hubs = [[103.8, 1.2], [4, 52], [-95, 29], [121, 31], [32.4, 30], [-5.5, 36], [139, 35], [-79.6, 9], [55, 25], [28.9, 41]];
  return {
    type: 'FeatureCollection' as const,
    features: Array.from({ length: 3000 }, (_, i) => {
      const h = hubs[i % hubs.length];
      const r = rand() ** 2 * 14;
      const a = rand() * Math.PI * 2;
      return { type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: [h[0] + Math.cos(a) * r, h[1] + Math.sin(a) * r * 0.6] } };
    }),
  };
}

/* ---------- one flight, one parameter ---------- */

let t = 0;
/** t: 0 planet, 0.55 strait, 1 ship. The same function flies forward and back. */
function setT(next: number) {
  t = Math.min(1, Math.max(0, next));
  const { planet, strait, ship: s } = STOPS;
  const mix = (a: number, b: number, k: number) => a + (b - a) * k;
  const first = smooth(0, 1, t / 0.55);
  const second = smooth(0, 1, (t - 0.55) / 0.45);
  const zoom = t <= 0.55 ? mix(planet.zoom, strait.zoom, first) : mix(strait.zoom, s.zoom, second);
  // The target must be near the screen centre long before the zoom gets large.
  const k = (1 - 2 ** -(zoom - planet.zoom)) / (1 - 2 ** -(s.zoom - planet.zoom));
  map.jumpTo({
    center: [mix(planet.center[0], SHIP_AT[0], k), mix(planet.center[1], SHIP_AT[1], k)],
    zoom,
    pitch: t <= 0.55 ? mix(planet.pitch, strait.pitch, first) : mix(strait.pitch, s.pitch, second),
    bearing: t <= 0.55 ? mix(planet.bearing, strait.bearing, first) : mix(strait.bearing, s.bearing, second),
  });
}

let flying = 0;
function fly(to: number) {
  cancelAnimationFrame(flying);
  const from = t;
  const start = performance.now();
  let last = start;
  const frames: number[] = [];
  const step = (now: number) => {
    frames.push(now - last);
    last = now;
    const k = Math.min(1, (now - start) / (FLIGHT_MS * Math.abs(to - from) || 1));
    setT(from + (to - from) * k);
    if (k < 1) flying = requestAnimationFrame(step);
    else {
      const sorted = frames.slice(1).sort((a, b) => a - b);
      const avg = sorted.reduce((a, b) => a + b, 0) / sorted.length;
      flightText = `Son uçuş: ortalama ${(1000 / avg).toFixed(0)} fps, en yavaş %5: ${(1000 / sorted[Math.floor(sorted.length * 0.95)]).toFixed(0)} fps`;
    }
  };
  flying = requestAnimationFrame(step);
}

/* ---------- measurements ---------- */

let calls = 0;
let gpuName = '';
let triangles = 0;
let frame = { calls: 0, triangles: 0 };
let flightText = 'Ölçmek için "Uç" düğmesine bas.';
function countDraws(gl: WebGL2RenderingContext) {
  const tri = (mode: number, n: number) => (mode === gl.TRIANGLES ? n / 3 : mode === gl.TRIANGLE_STRIP ? Math.max(0, n - 2) : 0);
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'] as const) {
    const original = (gl[name] as (...a: number[]) => void).bind(gl);
    (gl as unknown as Record<string, unknown>)[name] = (...a: number[]) => {
      calls += 1;
      const count = name.startsWith('drawArrays') ? a[2] : a[1];
      triangles += tri(a[0], count) * (name.endsWith('Instanced') ? a[a.length - 1] : 1);
      original(...a);
    };
  }
}

map.on('load', () => {
  const gl = map.getCanvas().getContext('webgl2')!;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  gpuName = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'Grafik kartı adı okunamadı';
  countDraws(gl);
  map.addSource('points', { type: 'geojson', data: points() });
  map.addLayer(seaLayer, 'land');
  map.addLayer({ id: 'points', type: 'circle', source: 'points', paint: { 'circle-color': '#57e0d2', 'circle-radius': 2, 'circle-opacity': ['interpolate', ['linear'], ['zoom'], 11, 1, 13, 0.25] } });
  map.addSource('target', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: SHIP_AT } } });
  // The ship stays visible as a point until the model is large enough to take over.
  map.addLayer({ id: 'target', type: 'circle', source: 'target', paint: { 'circle-color': '#57e0d2', 'circle-radius': 4, 'circle-opacity': ['interpolate', ['linear'], ['zoom'], 14, 1, 15.5, 0] } });
  map.addLayer(shipLayer);
  map.on('render', () => {
    frame = { calls, triangles };
    calls = 0;
    triangles = 0;
  });
  const stats = document.getElementById('stats')!;
  setInterval(() => {
    const c = map.getCanvas();
    stats.textContent = `${flightText}\n${gpuName}\n${c.width} × ${c.height} piksel\nzoom ${map.getZoom().toFixed(1)}\nçizim çağrısı ${frame.calls}\nüçgen ${Math.round(frame.triangles).toLocaleString('tr-TR')}`;
  }, 300);
  const animate = () => { map.triggerRepaint(); requestAnimationFrame(animate); };
  if (!new URLSearchParams(location.search).has('still')) animate();
  (window as unknown as Record<string, unknown>).__map = map;
  (window as unknown as Record<string, unknown>).__spike = {
    ready: true,
    setT,
    metrics: () => ({ zoom: map.getZoom(), ...frame, jitterPx: jitterPx(), transition: (map.transform as unknown as { projectionTransition?: number }).projectionTransition }),
    project: () => map.project(SHIP_AT),
  };
});
document.getElementById('fly')!.addEventListener('click', () => fly(1));
document.getElementById('back')!.addEventListener('click', () => fly(0));
document.getElementById('full')!.addEventListener('click', () => { void document.documentElement.requestFullscreen().catch(() => {}); });
