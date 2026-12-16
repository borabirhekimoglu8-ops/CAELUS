/**
 * Fleet Studio stage: the company logo as the scene's backdrop and a dark reflective sea disc that
 * fades into it, in the manner of a product launch stage (black field, one light, the object).
 *
 * The backdrop is a screen-space background texture, so the logo always sits behind the ship whatever
 * the camera does, and the sea reflects it. It is rebuilt at the canvas' aspect ratio, so the logo is
 * never stretched.
 */
import * as THREE from 'three';
import { detectGpuClass } from '../webgl/renderQuality';

export const STAGE_VOID_HEX = '#03060A';
/** Centre of the mark on the backdrop: right of centre and high, clear of the headline at the left. */
const LOGO_CX = 0.66;
const LOGO_CY = 0.36;

export interface LogoBackdropOptions {
  logoDataUrl: string | null;
  /** Company name; drawn as large outlined type when there is no logo image. */
  label: string;
  brandColorHex: string;
  width: number;
  height: number;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

const safeHex = (hex: string) => (/^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#38BDF8');

/**
 * The logo as a light silhouette: an opaque backdrop colour in the image (white or coloured box
 * around the mark) is keyed out by sampling the corners, and the mark keeps its own shape and alpha.
 */
export function logoSilhouette(img: CanvasImageSource & { width: number; height: number }, maxW: number, maxH: number): HTMLCanvasElement {
  const scale = Math.min(maxW / img.width, maxH / img.height);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return c;
  g.drawImage(img, 0, 0, w, h);
  const data = g.getImageData(0, 0, w, h);
  const px = data.data;
  const corner = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return [px[i], px[i + 1], px[i + 2], px[i + 3]];
  };
  const corners = [corner(0, 0), corner(w - 1, 0), corner(0, h - 1), corner(w - 1, h - 1)];
  const opaqueBg = corners.every((k) => k[3] > 240);
  const bg = corners.reduce((acc, k) => [acc[0] + k[0] / 4, acc[1] + k[1] / 4, acc[2] + k[2] / 4], [0, 0, 0]);
  for (let i = 0; i < px.length; i += 4) {
    let a = px[i + 3] / 255;
    if (opaqueBg) {
      const d = Math.hypot(px[i] - bg[0], px[i + 1] - bg[1], px[i + 2] - bg[2]) / 441;
      a *= Math.min(1, Math.max(0, (d - 0.08) / 0.22));
    }
    px[i] = 236;
    px[i + 1] = 241;
    px[i + 2] = 247;
    px[i + 3] = Math.round(a * 255);
  }
  g.putImageData(data, 0, 0);
  return c;
}

/** Paints the backdrop: void field, hairline grid, brand glow, and the logo (or name) large and quiet. */
export async function paintLogoBackdrop(canvas: HTMLCanvasElement, opts: LogoBackdropOptions): Promise<void> {
  const W = canvas.width;
  const H = canvas.height;
  const g = canvas.getContext('2d');
  if (!g) return;
  const brand = safeHex(opts.brandColorHex);

  const base = g.createRadialGradient(W * 0.5, H * 0.4, 0, W * 0.5, H * 0.4, Math.max(W, H) * 0.75);
  base.addColorStop(0, '#0B121B');
  base.addColorStop(0.55, '#060A10');
  base.addColorStop(1, '#020305');
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);

  // Hairline survey grid, fading out towards the floor.
  const step = Math.max(32, Math.round(Math.min(W, H) / 18));
  g.lineWidth = 1;
  for (let x = (W / 2) % step; x < W; x += step) {
    g.strokeStyle = 'rgba(148, 163, 184, 0.045)';
    g.beginPath();
    g.moveTo(x + 0.5, 0);
    g.lineTo(x + 0.5, H * 0.72);
    g.stroke();
  }
  for (let y = step; y < H * 0.72; y += step) {
    g.strokeStyle = `rgba(148, 163, 184, ${0.05 * (1 - y / (H * 0.72))})`;
    g.beginPath();
    g.moveTo(0, y + 0.5);
    g.lineTo(W, y + 0.5);
    g.stroke();
  }

  // Brand light behind the mark.
  const glow = g.createRadialGradient(W * LOGO_CX, H * LOGO_CY, 0, W * LOGO_CX, H * LOGO_CY, Math.min(W, H) * 0.62);
  const c = new THREE.Color(brand);
  const rgb = `${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}`;
  glow.addColorStop(0, `rgba(${rgb}, 0.20)`);
  glow.addColorStop(1, `rgba(${rgb}, 0)`);
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);

  const img = opts.logoDataUrl ? await loadImage(opts.logoDataUrl) : null;
  if (img && img.width > 0) {
    const mark = logoSilhouette(img, W * 0.56, H * 0.38);
    g.save();
    g.globalAlpha = 0.4;
    g.drawImage(mark, W * LOGO_CX - mark.width / 2, H * LOGO_CY - mark.height / 2);
    g.restore();
  } else if (opts.label.trim()) {
    const text = opts.label.trim().toUpperCase();
    let size = Math.round(H * 0.24);
    g.font = `700 ${size}px "Inter Variable", "IBM Plex Sans", system-ui, sans-serif`;
    const track = size * 0.08;
    const measure = () => g.measureText(text).width + track * (text.length - 1);
    while (measure() > W * 0.62 && size > 24) {
      size -= 4;
      g.font = `700 ${size}px "Inter Variable", "IBM Plex Sans", system-ui, sans-serif`;
    }
    const total = g.measureText(text).width + size * 0.08 * (text.length - 1);
    let x = W * LOGO_CX - total / 2;
    g.textBaseline = 'middle';
    g.lineWidth = Math.max(1, size / 70);
    g.strokeStyle = 'rgba(236, 241, 247, 0.26)';
    g.fillStyle = 'rgba(236, 241, 247, 0.06)';
    for (const ch of text) {
      g.fillText(ch, x, H * LOGO_CY);
      g.strokeText(ch, x, H * LOGO_CY);
      x += g.measureText(ch).width + size * 0.08;
    }
  }

  // Vignette to the void at the edges.
  const vig = g.createLinearGradient(0, 0, 0, H);
  vig.addColorStop(0, 'rgba(2, 3, 5, 0.55)');
  vig.addColorStop(0.22, 'rgba(2, 3, 5, 0)');
  vig.addColorStop(0.78, 'rgba(2, 3, 5, 0)');
  vig.addColorStop(1, 'rgba(2, 3, 5, 0.7)');
  g.fillStyle = vig;
  g.fillRect(0, 0, W, H);
}

export async function createLogoBackdropTexture(opts: LogoBackdropOptions): Promise<THREE.CanvasTexture | null> {
  if (typeof document === 'undefined') return null;
  const aspect = Math.max(0.3, opts.width / Math.max(1, opts.height));
  const W = Math.min(2048, Math.max(512, Math.round(opts.width)));
  const H = Math.max(256, Math.round(W / aspect));
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  await paintLogoBackdrop(canvas, opts);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface StageSeaHandle {
  mesh: THREE.Object3D;
  updateTime: (elapsedSec: number) => void;
}

/**
 * Lightweight single-pass studio sea disc for integrated GPUs (zero planar reflection FBO,
 * zero double scene draw, < 3 ms shader compile on ANGLE D3D11).
 */
function createLightweightStageSea(radius: number): StageSeaHandle {
  const geo = new THREE.CircleGeometry(radius, 64);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      time: { value: 0 },
      deepColor: { value: new THREE.Color('#02080d') },
      sheenColor: { value: new THREE.Color('#0f2740') },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float time;
      uniform vec3 deepColor;
      uniform vec3 sheenColor;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 14.0;
        float w1 = sin(p.x * 1.4 + time * 1.1) * cos(p.y * 1.2 - time * 0.8);
        float w2 = sin((p.x + p.y) * 2.1 - time * 1.35) * 0.5;
        float ripple = smoothstep(-0.2, 1.1, (w1 + w2) * 0.5 + 0.35);
        float radial = 1.0 - smoothstep(0.15, 0.5, length(vUv - 0.5));
        vec3 col = mix(deepColor, sheenColor, ripple * 0.34 * radial);
        gl_FragColor = vec4(col, 0.92);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 1;
  mesh.name = 'STUDIO_STAGE_SEA';
  return {
    mesh,
    updateTime: (elapsedSec: number) => {
      mat.uniforms.time.value = elapsedSec * 0.45;
    },
  };
}

/** Reflective sea on a disc around the ship; uses single-pass shader on integrated GPUs. */
export async function createStageSea(radius: number, sunDirection: THREE.Vector3): Promise<StageSeaHandle> {
  if (detectGpuClass() === 'integrated') {
    return createLightweightStageSea(radius);
  }
  const [{ Water }, { createSeaNormalTexture }] = await Promise.all([
    import('three/examples/jsm/objects/Water.js'),
    import('./studioHarbourScene'),
  ]);
  const geo = new THREE.CircleGeometry(radius, 96);
  const water = new Water(geo, {
    textureWidth: 512,
    textureHeight: 512,
    waterNormals: createSeaNormalTexture(),
    sunDirection: sunDirection.clone().normalize(),
    sunColor: 0xdbeafe,
    waterColor: 0x02080d,
    distortionScale: 1.2,
    alpha: 0.92,
    fog: false,
  });
  const mat = water.material as THREE.ShaderMaterial;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.uniforms.size.value = 3.2;
  water.rotation.x = -Math.PI / 2;
  water.renderOrder = 1;
  water.name = 'STUDIO_STAGE_SEA';
  return {
    mesh: water,
    updateTime: (elapsedSec: number) => {
      mat.uniforms.time.value = elapsedSec * 0.45;
    },
  };
}

/** Ring over the edge of the sea disc that fades it into the void, so the disc has no hard rim. */
export function createStageSeaFade(innerRadius: number, outerRadius: number): THREE.Mesh {
  const geo = new THREE.RingGeometry(innerRadius, outerRadius, 96, 1);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      inner: { value: innerRadius },
      outer: { value: outerRadius },
      voidColor: { value: new THREE.Color(STAGE_VOID_HEX) },
    },
    vertexShader: `
      varying vec2 vXY;
      void main() {
        vXY = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float inner;
      uniform float outer;
      uniform vec3 voidColor;
      varying vec2 vXY;
      void main() {
        float r = length(vXY);
        float a = smoothstep(inner, outer, r);
        gl_FragColor = vec4(voidColor, a);
        #include <colorspace_fragment>
      }`,
  });
  const ring = new THREE.Mesh(geo, mat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  ring.renderOrder = 2;
  ring.name = 'STUDIO_STAGE_SEA_FADE';
  return ring;
}

/**
 * Task 11 PR 5 (`ocean_intro`): Deep-ocean studio background texture painted on an unattached
 * offscreen canvas (0 DOM `<canvas>` nodes), mirroring `public/brand/logo-okyanus-sahnesi.html`.
 */
export function createOceanStudioBackdropTexture(
  width = 1280,
  height = 720
): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  try {
    const c = document.createElement('canvas');
    const W = Math.max(320, Math.min(1280, Math.round(width)));
    const H = Math.max(200, Math.min(720, Math.round(height)));
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    if (!g) return null;

    g.fillStyle = '#02050A';
    g.fillRect(0, 0, W, H);

    const sea = g.createLinearGradient(0, 0, 0, H);
    sea.addColorStop(0, 'rgba(14, 78, 146, 0.34)');
    sea.addColorStop(0.38, 'rgba(7, 23, 41, 0.28)');
    sea.addColorStop(1, 'rgba(0, 3, 8, 0.92)');
    g.fillStyle = sea;
    g.fillRect(0, 0, W, H);

    const cx = W * 0.5;
    const cy = H * 0.44;
    const neb = g.createRadialGradient(cx, cy, 0, cx, cy, Math.min(W, H) * 0.72);
    neb.addColorStop(0, 'rgba(20, 70, 120, 0.36)');
    neb.addColorStop(0.55, 'rgba(6, 40, 60, 0.14)');
    neb.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = neb;
    g.fillRect(0, 0, W, H);

    g.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 7; k += 1) {
      const x0 = W * (k / 6);
      const halfW = W * 0.045;
      const sh = g.createLinearGradient(0, 0, 0, H * 0.85);
      sh.addColorStop(0, 'rgba(120, 190, 255, 0.09)');
      sh.addColorStop(1, 'rgba(120, 190, 255, 0)');
      g.fillStyle = sh;
      g.beginPath();
      g.moveTo(x0 - halfW, 0);
      g.lineTo(x0 + halfW, 0);
      g.lineTo(cx + (x0 - cx) * 0.18 + halfW * 0.25, H * 0.88);
      g.lineTo(cx + (x0 - cx) * 0.18 - halfW * 0.25, H * 0.88);
      g.closePath();
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';

    const vig = g.createRadialGradient(cx, H * 0.5, Math.min(W, H) * 0.24, cx, H * 0.5, Math.max(W, H) * 0.72);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(0, 0, 0, 0.78)');
    g.fillStyle = vig;
    g.fillRect(0, 0, W, H);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}
