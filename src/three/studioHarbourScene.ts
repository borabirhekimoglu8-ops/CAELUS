/**
 * Fleet Studio stage: night-harbour sky, a live reflective sea and the operator's holographic logo.
 *
 * - Sky: gradient dome (deep zenith, teal haze on the horizon) with a faint star field.
 * - Sea: three.js `Water` (mirror reflection + animated normals). The normal map is generated here,
 *   so no texture is downloaded. The sea is slightly translucent so the underwater hull, keel grid
 *   and UKC plane stay readable.
 * - Hologram: the selected company's logo (or its name when no logo was uploaded) as a stack of
 *   additive, scan-lined light slices on a projector ring, always kept behind the vessel from the
 *   viewer's side so it never hides the ship.
 */
import * as THREE from 'three';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { detectGpuClass } from '../webgl/renderQuality';

// ---------------------------------------------------------------- sky

export function createStudioSky(radius: number): THREE.Mesh {
  const geo = new THREE.SphereGeometry(radius, 48, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      zenith: { value: new THREE.Color('#02060C') },
      mid: { value: new THREE.Color('#061423') },
      horizon: { value: new THREE.Color('#123A4C') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 zenith; uniform vec3 mid; uniform vec3 horizon;
      varying vec3 vDir;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
      void main() {
        float h = clamp(vDir.y, -0.2, 1.0);
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
        col = mix(col, zenith, smoothstep(0.22, 0.85, h));
        // thin bright haze band right on the horizon
        col += vec3(0.10, 0.22, 0.26) * exp(-abs(h) * 38.0);
        // sparse stars above the haze
        vec3 cell = floor(vDir * 420.0);
        float s = step(0.9975, hash(cell)) * smoothstep(0.12, 0.5, h);
        col += vec3(s * 0.55);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.name = 'STUDIO_SKY_DOME';
  sky.renderOrder = -10;
  return sky;
}

// ---------------------------------------------------------------- sea

const seaNormalCache = new Map<number, THREE.DataTexture>();

/** Tileable ripple normal map (sum of integer-frequency waves), generated once and cached. */
export function createSeaNormalTexture(size?: number): THREE.DataTexture {
  const dim = size ?? (detectGpuClass() === 'integrated' ? 128 : 256);
  const cached = seaNormalCache.get(dim);
  if (cached) return cached;

  const h = new Float32Array(dim * dim);
  const waves: Array<[number, number, number, number]> = [
    [3, 1, 0.9, 0.3], [1, 4, 0.7, 1.7], [5, -2, 0.45, 2.4], [-4, 3, 0.4, 0.8],
    [7, 5, 0.22, 4.1], [-9, 2, 0.18, 5.3], [11, -7, 0.12, 0.6], [2, 13, 0.1, 3.2],
  ];
  for (let y = 0; y < dim; y++) {
    for (let x = 0; x < dim; x++) {
      const u = (x / dim) * Math.PI * 2;
      const v = (y / dim) * Math.PI * 2;
      let s = 0;
      for (const [fx, fy, a, p] of waves) s += a * Math.sin(fx * u + fy * v + p);
      h[y * dim + x] = s;
    }
  }
  const data = new Uint8Array(dim * dim * 4);
  const k = 2.2;
  for (let y = 0; y < dim; y++) {
    for (let x = 0; x < dim; x++) {
      const l = h[y * dim + ((x - 1 + dim) % dim)];
      const r = h[y * dim + ((x + 1) % dim)];
      const d = h[((y - 1 + dim) % dim) * dim + x];
      const u = h[((y + 1) % dim) * dim + x];
      const nx = (l - r) * k;
      const ny = (d - u) * k;
      const len = Math.hypot(nx, ny, 1);
      const o = (y * dim + x) * 4;
      data[o] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      data[o + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, dim, dim, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  tex.userData.caelusLruManaged = true;
  seaNormalCache.set(dim, tex);
  return tex;
}

export function createStudioSea(span: number, sunDirection: THREE.Vector3): Water {
  const geo = new THREE.PlaneGeometry(span, span);
  const water = new Water(geo, {
    textureWidth: 512,
    textureHeight: 512,
    waterNormals: createSeaNormalTexture(),
    sunDirection: sunDirection.clone().normalize(),
    sunColor: 0xbfe6ff,
    waterColor: 0x011722,
    distortionScale: 1.6,
    alpha: 0.86,
    fog: false,
  });
  const mat = water.material as THREE.ShaderMaterial;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.uniforms.size.value = 3.2;
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0;
  water.renderOrder = 1;
  water.name = 'STUDIO_LIVE_SEA';
  return water;
}

// ---------------------------------------------------------------- hologram

export interface CompanyHologram {
  group: THREE.Group;
  /** Places the hologram behind the vessel as seen from the camera and advances its animation. */
  update(timeSec: number, camera: THREE.Camera, target: THREE.Vector3, loaMeters: number, animate: boolean): void;
  dispose(): void;
}

function hologramColor(brandHex: string): THREE.Color {
  // Brand hue, pushed bright and slightly toward cyan so it always reads as light against the night sky.
  const brand = new THREE.Color(/^#[0-9a-fA-F]{6}$/.test(brandHex) ? brandHex : '#38BDF8');
  const hsl = { h: 0, s: 0, l: 0 };
  brand.getHSL(hsl);
  const out = new THREE.Color().setHSL(hsl.h, Math.max(0.65, hsl.s), 0.62);
  return out.lerp(new THREE.Color('#7FE9FF'), 0.35);
}

/** Draws the logo (or the company name) as a white-on-transparent mask; returns its aspect ratio. */
async function drawLogoMask(logoDataUrl: string | null, label: string): Promise<{ canvas: HTMLCanvasElement; aspect: number }> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (logoDataUrl) {
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = logoDataUrl;
      await img.decode();
      const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(16, Math.round(img.naturalWidth * scale));
      const h = Math.max(16, Math.round(img.naturalHeight * scale));
      canvas.width = w;
      canvas.height = h;
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        // Luminance/alpha mask: logos on a white card and transparent PNGs both become shapes of light.
        const d = ctx.getImageData(0, 0, w, h);
        let lightBg = 0, edge = 0;
        for (let x = 0; x < w; x++) {
          for (const y of [0, h - 1]) {
            const o = (y * w + x) * 4;
            edge++;
            if (d.data[o + 3] > 200 && d.data[o] + d.data[o + 1] + d.data[o + 2] > 690) lightBg++;
          }
        }
        const invert = lightBg / Math.max(1, edge) > 0.6;
        for (let i = 0; i < d.data.length; i += 4) {
          const lum = (d.data[i] * 0.299 + d.data[i + 1] * 0.587 + d.data[i + 2] * 0.114) / 255;
          const a = d.data[i + 3] / 255;
          const v = invert ? (1 - lum) * a : a * (0.35 + 0.65 * lum);
          d.data[i] = 255; d.data[i + 1] = 255; d.data[i + 2] = 255;
          d.data[i + 3] = Math.round(Math.min(1, v * 1.25) * 255);
        }
        ctx.putImageData(d, 0, 0);
      }
      return { canvas, aspect: w / h };
    } catch {
      // fall through to the name
    }
  }
  const text = (label || 'CAELUS').toUpperCase().slice(0, 28);
  canvas.width = 1024;
  canvas.height = 256;
  if (ctx) {
    ctx.clearRect(0, 0, 1024, 256);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let size = 150;
    ctx.font = `700 ${size}px Georgia, 'Times New Roman', serif`;
    while (ctx.measureText(text).width > 960 && size > 40) {
      size -= 8;
      ctx.font = `700 ${size}px Georgia, 'Times New Roman', serif`;
    }
    ctx.fillText(text, 512, 132);
  }
  return { canvas, aspect: 4 };
}

const HOLO_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const HOLO_FRAGMENT = /* glsl */ `
  uniform sampler2D logo;
  uniform vec3 tint;
  uniform float time;
  uniform float strength;
  uniform float slice;
  varying vec2 vUv;
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  void main() {
    // horizontal glitch: rows occasionally shift sideways for a frame
    float row = floor(vUv.y * 90.0);
    float glitch = step(0.985, hash(row + floor(time * 9.0))) * (hash(row * 3.1) - 0.5) * 0.04;
    vec2 uv = vec2(vUv.x + glitch, vUv.y);
    float m = texture2D(logo, uv).a;
    // soft outer glow from a few taps
    float g = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398;
      g += texture2D(logo, uv + vec2(cos(a), sin(a)) * 0.012).a;
    }
    g /= 8.0;
    float scan = 0.72 + 0.28 * sin((vUv.y * 260.0) - time * 6.0);
    float sweep = smoothstep(0.045, 0.0, abs(vUv.y - fract(time * 0.12)));
    float flicker = 0.92 + 0.08 * sin(time * 23.0 + slice * 1.7) * sin(time * 7.3);
    float edgeFade = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x)
                   * smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
    float a = (m * scan + g * 0.45 + m * sweep * 0.8) * flicker * strength * edgeFade;
    gl_FragColor = vec4(tint * (1.0 + sweep * 0.6), a);
  }`;

export async function createCompanyHologram(opts: {
  logoDataUrl: string | null;
  label: string;
  brandColorHex: string;
}): Promise<CompanyHologram | null> {
  if (typeof document === 'undefined') return null;
  const { canvas, aspect } = await drawLogoMask(opts.logoDataUrl, opts.label);
  const logoTex = new THREE.CanvasTexture(canvas);
  logoTex.colorSpace = THREE.NoColorSpace;
  logoTex.minFilter = THREE.LinearMipmapLinearFilter;
  logoTex.generateMipmaps = true;
  const tint = hologramColor(opts.brandColorHex);

  const group = new THREE.Group();
  group.name = 'STUDIO_COMPANY_HOLOGRAM';
  const content = new THREE.Group();
  group.add(content);

  // Logo: depth slices give the projection a volume as the camera orbits.
  const w = aspect >= 1 ? 1 : aspect;
  const h = aspect >= 1 ? 1 / aspect : 1;
  const sliceMats: THREE.ShaderMaterial[] = [];
  const SLICES = 7;
  for (let i = 0; i < SLICES; i++) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        logo: { value: logoTex },
        tint: { value: tint },
        time: { value: 0 },
        strength: { value: i === 0 ? 1.0 : 0.34 * (1 - i / SLICES) },
        slice: { value: i },
      },
      vertexShader: HOLO_VERTEX,
      fragmentShader: HOLO_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    sliceMats.push(mat);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    plane.position.z = -i * 0.035;
    plane.renderOrder = 5;
    content.add(plane);
  }

  // Projector ring on the sea and the light column rising to the logo.
  const ringMat = new THREE.MeshBasicMaterial({
    color: tint,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.36, 96), ringMat);
  ring.rotation.x = -Math.PI / 2;
  const ring2 = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.225, 96), ringMat);
  ring2.rotation.x = -Math.PI / 2;
  group.add(ring, ring2);

  const beamMat = new THREE.ShaderMaterial({
    uniforms: { tint: { value: tint }, time: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform float time; varying vec2 vUv;
      void main() {
        float rise = 0.75 + 0.25 * sin(vUv.y * 40.0 - time * 3.0);
        float a = (1.0 - vUv.y) * 0.10 * rise + vUv.y * 0.025;
        gl_FragColor = vec4(tint, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0.35, -0.5), new THREE.Vector2(0.42, 0.5)], 48), beamMat);
  group.add(beam);

  const tmpDir = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();

  return {
    group,
    update(timeSec, camera, target, loaMeters, animate) {
      const L = Math.max(20, loaMeters);
      const size = L * 0.6;
      // Behind the vessel, on the far side from the camera, in the horizontal plane.
      tmpDir.copy(target).sub(camera.position);
      tmpDir.y = 0;
      if (tmpDir.lengthSq() < 1e-6) tmpDir.set(0, 0, -1);
      tmpDir.normalize();
      tmpPos.copy(target).addScaledVector(tmpDir, L * 0.8);
      // Nudge toward screen-right so the metrics overlay (top-left) never covers the emblem.
      tmpPos.x += -tmpDir.z * L * 0.12;
      tmpPos.z += tmpDir.x * L * 0.12;
      group.position.set(tmpPos.x, 0, tmpPos.z);
      const t = animate ? timeSec : 0;
      const lift = L * 0.26 + Math.sin(t * 0.8) * L * 0.006;
      content.position.set(0, lift, 0);
      content.scale.setScalar(size);
      // face the camera around the vertical axis only, with a slow sway
      const yaw = Math.atan2(camera.position.x - tmpPos.x, camera.position.z - tmpPos.z);
      content.rotation.set(0, yaw + Math.sin(t * 0.35) * 0.18, 0);
      ring.scale.setScalar(size);
      ring2.scale.setScalar(size * (1 + 0.04 * Math.sin(t * 1.6)));
      beam.scale.set(size, lift - size * 0.32, size);
      beam.position.y = (lift - size * 0.32) / 2;
      for (const m of sliceMats) m.uniforms.time.value = t;
      beamMat.uniforms.time.value = t;
    },
    dispose() {
      logoTex.dispose();
      for (const m of sliceMats) m.dispose();
      ringMat.dispose();
      beamMat.dispose();
      group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
      });
    },
  };
}
