/**
 * CAELUS NEON — Physical Sea Shader, Kelvin Wake & Offline Aegean Daylight IBL
 *   - Item 31: Underwater Refraction & Beer-Lambert Depth Attenuation
 *   - Item 32: Lightweight Kelvin Wake & Bow Wave Shader Ribbons (19.47° V-angle)
 *   - Item 33: Bathymetry-Driven Sea Color (#CBD5E1 shallow -> #1E3A5F deep from design_tokens.json)
 *   - Item 35: Offline Pre-Baked Aegean/Mediterranean Daylight IBL (/assets/ibl/aegean_daylight.hdr)
 *   - Item 36: Coastline & Breakwater Contact Line (crisp architectural foam meniscus, zero bloom)
 */
import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

export const DESIGN_SEA_SHALLOW_HEX = '#CBD5E1';
export const DESIGN_SEA_DEEP_HEX = '#1E3A5F';

// ---------------------------------------------------------------------------
// Item 35: Offline Pre-Baked Aegean Daylight IBL Cache & Explicit Disposal
// ---------------------------------------------------------------------------
let cachedAegeanPmremRT: THREE.WebGLRenderTarget | null = null;
let cachedAegeanPending: Promise<THREE.Texture | null> | null = null;

export async function loadOfflineAegeanIbl(
  renderer: THREE.WebGLRenderer
): Promise<THREE.Texture | null> {
  if (cachedAegeanPmremRT) return cachedAegeanPmremRT.texture;
  if (cachedAegeanPending) return cachedAegeanPending;

  cachedAegeanPending = new Promise<THREE.Texture | null>((resolve) => {
    const loader = new RGBELoader();
    loader.load(
      '/assets/ibl/aegean_daylight.hdr',
      (hdrTex) => {
        try {
          hdrTex.mapping = THREE.EquirectangularReflectionMapping;
          const pmrem = new THREE.PMREMGenerator(renderer);
          pmrem.compileEquirectangularShader();
          cachedAegeanPmremRT = pmrem.fromEquirectangular(hdrTex);
          hdrTex.dispose();
          pmrem.dispose();
          resolve(cachedAegeanPmremRT.texture);
        } catch {
          hdrTex.dispose();
          resolve(null);
        }
      },
      undefined,
      () => {
        resolve(null);
      }
    );
  });

  const tex = await cachedAegeanPending;
  cachedAegeanPending = null;
  return tex;
}

export function disposeOfflineAegeanIbl(): void {
  if (cachedAegeanPmremRT) {
    cachedAegeanPmremRT.dispose();
    cachedAegeanPmremRT = null;
  }
  cachedAegeanPending = null;
}

// ---------------------------------------------------------------------------
// Items 31, 33, 36: Bathymetry-Driven Physical Sea with Refraction & Contact Line
// ---------------------------------------------------------------------------
export interface PhysicalSeaOptions {
  sizeMeters: number;
  meanDepthMeters: number;
  sunDirection: THREE.Vector3;
  windSpeedKnots: number;
  nightFactor?: number; // 0 = daylight, 1 = night
  coastRadiusMeters?: number; // optional breakwater/quay contact distance
}

export interface PhysicalSeaHandle {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  update(timeSec: number, sunDirection: THREE.Vector3, nightFactor: number, windKnots: number): void;
  dispose(): void;
}

const PHYSICAL_SEA_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uWaveAmp;
  varying vec3 vWorldPos;
  varying vec2 vUv;
  varying float vWaveHeight;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    // Subtle multi-directional Gerstner-inspired swell (gentle executive daylight sea)
    float w1 = sin(wp.x * 0.042 + uTime * 0.95) * cos(wp.z * 0.031 + uTime * 0.72);
    float w2 = sin((wp.x * 0.085 - wp.z * 0.064) + uTime * 1.45) * 0.45;
    float h = (w1 + w2) * uWaveAmp;
    wp.y += h;
    vWaveHeight = h;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const PHYSICAL_SEA_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uMeanDepth;
  uniform float uNightFactor;
  uniform float uCoastRadius;
  uniform vec3 uSunDir;
  uniform vec3 uShallowColor;
  uniform vec3 uDeepColor;
  uniform vec3 uSkyHorizon;
  varying vec3 vWorldPos;
  varying vec2 vUv;
  varying float vWaveHeight;

  void main() {
    // Analytical micro-normal perturbation for crisp daylight sky/sun reflection
    float nx = cos(vWorldPos.x * 0.09 + uTime * 1.15) * 0.055 + sin(vWorldPos.z * 0.17 - uTime * 1.6) * 0.03;
    float nz = sin(vWorldPos.z * 0.085 + uTime * 0.92) * 0.055 + cos(vWorldPos.x * 0.15 + uTime * 1.3) * 0.03;
    vec3 N = normalize(vec3(nx, 1.0, nz));
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    // Bathymetry profile: shallow near quay/coastline edges, deeper offshore
    float distFromCenter = length(vWorldPos.xz);
    float depthM = max(1.2, uMeanDepth * smoothstep(uCoastRadius * 0.4, uCoastRadius * 1.65, distFromCenter) + 1.5);

    // Item 31: Beer-Lambert Underwater Depth Attenuation & Refraction Tint
    vec3 absorption = exp(-depthM * vec3(0.24, 0.095, 0.045));
    float shallowMix = clamp(1.0 - exp(-depthM * 0.085), 0.0, 1.0);
    vec3 waterBody = mix(uShallowColor, uDeepColor, shallowMix);
    vec3 refractedSeabed = mix(waterBody, uShallowColor * 0.92, absorption.g * 0.35);

    // Fresnel Schlick sky reflection (daylight Swiss crispness, attenuated cleanly at night)
    float NdotV = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.04 + 0.96 * pow(1.0 - NdotV, 4.2);
    vec3 skyTint = mix(uSkyHorizon, vec3(0.06, 0.11, 0.19), uNightFactor);
    vec3 baseCol = mix(refractedSeabed * mix(1.0, 0.28, uNightFactor), skyTint, fresnel * 0.52);

    // Subtle crisp daylight sun specular (strictly zero neon bloom)
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 120.0) * (1.0 - uNightFactor * 0.85) * 0.55;
    baseCol += vec3(1.0, 0.99, 0.96) * spec;

    // Item 36: Subtle Coastline & Breakwater Contact Line Meniscus
    float contactBand = smoothstep(3.2, 0.4, abs(distFromCenter - uCoastRadius));
    float foamRipple = 0.5 + 0.5 * sin(distFromCenter * 1.8 - uTime * 2.2);
    float meniscus = contactBand * (0.35 + 0.3 * foamRipple) * (1.0 - uNightFactor * 0.65);
    baseCol = mix(baseCol, vec3(0.95, 0.97, 0.99), meniscus * 0.55);

    // Clean atmospheric distance fade into horizon fog
    float camDist = length(cameraPosition - vWorldPos);
    float fogT = smoothstep(350.0, 2600.0, camDist);
    vec3 fogCol = mix(vec3(0.93, 0.95, 0.98), vec3(0.07, 0.11, 0.18), uNightFactor);
    vec3 finalCol = mix(baseCol, fogCol, fogT * 0.72);

    // Translucent in shallow water so submerged antifouling hull & bulbous bow remain legible!
    float alpha = mix(0.76, 0.94, shallowMix);
    gl_FragColor = vec4(finalCol, alpha);
  }
`;

export function createPhysicalSeaSurface(options: PhysicalSeaOptions): PhysicalSeaHandle {
  const geo = new THREE.PlaneGeometry(options.sizeMeters, options.sizeMeters, 64, 64);
  geo.rotateX(-Math.PI / 2);

  const material = new THREE.ShaderMaterial({
    vertexShader: PHYSICAL_SEA_VERT,
    fragmentShader: PHYSICAL_SEA_FRAG,
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uWaveAmp: { value: Math.min(0.45, Math.max(0.05, options.windSpeedKnots * 0.012)) },
      uMeanDepth: { value: Math.max(4, options.meanDepthMeters) },
      uNightFactor: { value: options.nightFactor ?? 0 },
      uCoastRadius: { value: options.coastRadiusMeters ?? options.sizeMeters * 0.34 },
      uSunDir: { value: options.sunDirection.clone().normalize() },
      uShallowColor: { value: new THREE.Color(DESIGN_SEA_SHALLOW_HEX) },
      uDeepColor: { value: new THREE.Color(DESIGN_SEA_DEEP_HEX) },
      uSkyHorizon: { value: new THREE.Color('#E2ECF5') },
    },
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'CAELUS_PHYSICAL_SEA';
  mesh.position.y = 0;
  mesh.receiveShadow = true;

  return {
    mesh,
    material,
    update(timeSec, sunDir, nightFactor, windKnots) {
      material.uniforms.uTime.value = timeSec;
      material.uniforms.uSunDir.value.copy(sunDir).normalize();
      material.uniforms.uNightFactor.value = Math.max(0, Math.min(1, nightFactor));
      material.uniforms.uWaveAmp.value = Math.min(0.45, Math.max(0.05, windKnots * 0.012));
    },
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Item 32: Lightweight Kelvin Wake & Bow Wave Shader Ribbon (19.47° Half-Angle)
// ---------------------------------------------------------------------------
const KELVIN_WAKE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const KELVIN_WAKE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSpeedNorm; // 0 = stationary, 1 = full service speed
  uniform float uNightFactor;
  varying vec2 vUv;

  void main() {
    // vUv.x = 0 (stern) -> 1 (far aft), vUv.y = 0..1 across wake width (0.5 centerline)
    float x = vUv.x;
    float yAbs = abs(vUv.y - 0.5) * 2.0; // 0 at centerline, 1 at outer ribbon edge

    // Kelvin half-angle tan(19.47 deg) = 0.3535 -> linear V-wedge envelope
    float wedgeEdge = clamp(0.12 + x * 0.86, 0.0, 1.0);
    float insideWedge = 1.0 - smoothstep(wedgeEdge - 0.08, wedgeEdge + 0.03, yAbs);

    // Divergent cusp crests along V-boundary + subtle turbulent propeller wash centerline
    float cuspDist = abs(yAbs - wedgeEdge * 0.88);
    float cuspWave = exp(-cuspDist * 14.0) * (0.6 + 0.4 * sin(x * 34.0 - uTime * 5.2));
    float propWash = exp(-yAbs * 8.5) * (0.55 + 0.45 * sin(x * 48.0 - uTime * 6.8)) * (1.0 - x * 0.72);

    float fadeAft = (1.0 - smoothstep(0.55, 1.0, x)) * smoothstep(0.0, 0.05, x);
    float intensity = (cuspWave * 0.78 + propWash * 0.62) * insideWedge * fadeAft * uSpeedNorm;

    if (intensity < 0.015) discard;

    vec3 foamCol = mix(vec3(0.95, 0.97, 0.99), vec3(0.45, 0.55, 0.68), uNightFactor * 0.75);
    gl_FragColor = vec4(foamCol, clamp(intensity * 0.68, 0.0, 0.72));
  }
`;

export interface KelvinWakeHandle {
  readonly group: THREE.Group;
  update(timeSec: number, speedKnots: number, nightFactor: number): void;
  dispose(): void;
}

export function createKelvinWakeRibbon(loaMeters: number, beamMeters: number): KelvinWakeHandle {
  const group = new THREE.Group();
  group.name = 'CAELUS_KELVIN_WAKE';

  const wakeLen = Math.max(40, loaMeters * 1.9);
  const wakeWidth = Math.max(24, beamMeters * 3.8);

  // Aft wake ribbon seated cleanly just above sea plane (y = 0.06 m)
  const wakeGeo = new THREE.PlaneGeometry(wakeLen, wakeWidth, 1, 1);
  wakeGeo.rotateX(-Math.PI / 2);
  // Shift so x=0 is at stern (-loa*0.48) and extends aft to -loa*0.48 - wakeLen
  wakeGeo.translate(-loaMeters * 0.48 - wakeLen * 0.5, 0.06, 0);

  // Flip UV.x so 0 is at stern and 1 is far aft
  const uvAttr = wakeGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uvAttr.count; i++) {
    uvAttr.setX(i, 1 - uvAttr.getX(i));
  }
  uvAttr.needsUpdate = true;

  const wakeMat = new THREE.ShaderMaterial({
    vertexShader: KELVIN_WAKE_VERT,
    fragmentShader: KELVIN_WAKE_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSpeedNorm: { value: 0.75 },
      uNightFactor: { value: 0 },
    },
  });

  const wakeMesh = new THREE.Mesh(wakeGeo, wakeMat);
  wakeMesh.name = 'KELVIN_WAKE_RIBBON';
  group.add(wakeMesh);

  // Subtle Bow Wave Collar right at the stem (+loa * 0.48)
  const bowGeo = new THREE.PlaneGeometry(loaMeters * 0.32, beamMeters * 1.45, 1, 1);
  bowGeo.rotateX(-Math.PI / 2);
  bowGeo.translate(loaMeters * 0.41, 0.07, 0);
  const bowMat = wakeMat.clone();
  const bowMesh = new THREE.Mesh(bowGeo, bowMat);
  bowMesh.name = 'BOW_WAVE_COLLAR';
  group.add(bowMesh);

  return {
    group,
    update(timeSec, speedKnots, nightFactor) {
      const speedNorm = Math.max(0, Math.min(1, speedKnots / 24));
      group.visible = speedNorm > 0.04;
      wakeMat.uniforms.uTime.value = timeSec;
      wakeMat.uniforms.uSpeedNorm.value = speedNorm;
      wakeMat.uniforms.uNightFactor.value = nightFactor;
      bowMat.uniforms.uTime.value = timeSec * 1.15;
      bowMat.uniforms.uSpeedNorm.value = speedNorm * 0.75;
      bowMat.uniforms.uNightFactor.value = nightFactor;
    },
    dispose() {
      wakeGeo.dispose();
      bowGeo.dispose();
      wakeMat.dispose();
      bowMat.dispose();
    },
  };
}
