/**
 * The porthole emblem (`K2`): a brass ship's porthole with a time-of-day sea behind its glass and
 * the three sacred crescents standing in front of the glass.
 *
 * The crescent curves, gradient stops and compass ticks are never copied into source files: they
 * are read at runtime from the untouched `/brand/caelus-logo.svg`.
 */

export type PortholeLightMode = 'day' | 'dusk' | 'night' | 'bridge';

export interface EmblemGradientStop {
  readonly offset: string;
  readonly color: string;
}

export interface SacredCrescent {
  readonly d: string;
  readonly x1: string;
  readonly y1: string;
  readonly x2: string;
  readonly y2: string;
  readonly stops: readonly EmblemGradientStop[];
  readonly bevelColor: string;
  readonly ridgeColor: string;
}

export interface CompassTick {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly cardinal: boolean;
}

export interface SacredEmblemGeometry {
  readonly viewBox: readonly [number, number, number, number];
  readonly crescents: readonly [SacredCrescent, SacredCrescent, SacredCrescent];
  readonly ticks: readonly CompassTick[];
}

export interface PortholePalette {
  readonly mode: PortholeLightMode;
  readonly skyTop: string;
  readonly skyMid: string;
  readonly skyLow: string;
  readonly horizonGlow: string;
  readonly horizonLine: string;
  readonly seaHorizon: string;
  readonly seaMid: string;
  readonly seaDeep: string;
  readonly glintColor: string;
  readonly rimLight: string;
  readonly rimMid: string;
  readonly rimShadow: string;
  readonly glassArc: string;
  readonly tickCardinal: string;
  readonly tickMinor: string;
}

export interface OpeningPose {
  readonly risePx: number;
  readonly yawDeg: number;
  readonly scale: number;
  readonly reflectionOpacity: number;
}

/** Where the porthole's internal sea meets its sky in the 256×256 coordinate space (`u = -0.40` in `amblem.js`). */
export const PORTHOLE_HORIZON_Y = 176;

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}="([^"]*)"`, 'i').exec(tag);
  return m ? m[1] : null;
}

function hasValidCubicCommands(d: string): boolean {
  const tokens = d.trim().match(/[MCZ]|-?\d+(?:\.\d+)?/gi);
  if (!tokens || tokens.length < 10 || tokens[0]?.toUpperCase() !== 'M') return false;
  const nums = tokens.filter((t) => !/^[MCZ]$/i.test(t)).map(Number);
  return nums.length >= 8 && nums.every(Number.isFinite);
}

function parseGradients(svgText: string): Map<
  string,
  { x1: string; y1: string; x2: string; y2: string; stops: EmblemGradientStop[] }
> {
  const map = new Map<
    string,
    { x1: string; y1: string; x2: string; y2: string; stops: EmblemGradientStop[] }
  >();
  const gradRe = /<linearGradient\b([^>]*)>([\s\S]*?)<\/linearGradient>/gi;
  let match: RegExpExecArray | null;
  while ((match = gradRe.exec(svgText)) !== null) {
    const [, openAttrs, inner] = match;
    const id = attr(openAttrs, 'id');
    if (!id) continue;
    const stops: EmblemGradientStop[] = [];
    const stopRe = /<stop\b([^>]*)\/?>/gi;
    let stopMatch: RegExpExecArray | null;
    while ((stopMatch = stopRe.exec(inner)) !== null) {
      const offset = attr(stopMatch[1], 'offset');
      const color = attr(stopMatch[1], 'stop-color');
      if (offset && color) stops.push({ offset, color });
    }
    if (stops.length > 0) {
      map.set(id, {
        x1: attr(openAttrs, 'x1') ?? '0%',
        y1: attr(openAttrs, 'y1') ?? '0%',
        x2: attr(openAttrs, 'x2') ?? '100%',
        y2: attr(openAttrs, 'y2') ?? '100%',
        stops,
      });
    }
  }
  return map;
}

/**
 * Extracts the three sacred crescent paths, their original linear gradients and the 12 compass
 * ticks directly from the XML text of `/brand/caelus-logo.svg`. Returns `null` on missing or
 * malformed data so callers fall back cleanly to the underlying `<img>` without inventing shapes.
 */
export function extractSacredEmblem(svgText: string): SacredEmblemGeometry | null {
  if (!svgText || !svgText.includes('<svg')) return null;

  const vbMatch = /\bviewBox="([^"]+)"/i.exec(svgText);
  const vbNums = vbMatch ? vbMatch[1].trim().split(/[\s,]+/).map(Number) : [0, 0, 256, 256];
  if (vbNums.length !== 4 || vbNums.some((n) => !Number.isFinite(n)) || vbNums[2] <= 0 || vbNums[3] <= 0) {
    return null;
  }
  const viewBox: readonly [number, number, number, number] = [
    vbNums[0],
    vbNums[1],
    vbNums[2],
    vbNums[3],
  ];

  const gradients = parseGradients(svgText);
  const pathTags = [...svgText.matchAll(/<path\b([\s\S]*?)\/?>/gi)].map((m) => m[1]);
  if (pathTags.length < 3) return null;

  const bevelDefaults = ['#021330', '#453216', '#614822'] as const;
  const ridgeDefaults = ['#A8DCFF', '#FFF9E6', '#FFFDF4'] as const;

  const parsedCrescents: SacredCrescent[] = [];
  for (let i = 0; i < 3; i += 1) {
    const tag = pathTags[i];
    const d = attr(tag, 'd')?.trim() ?? '';
    if (!hasValidCubicCommands(d)) return null;
    const fillAttr = attr(tag, 'fill') ?? '';
    const urlId = /^url\(#([^)]+)\)$/i.exec(fillAttr.trim())?.[1] ?? null;
    const grad = urlId ? gradients.get(urlId) : undefined;
    if (!grad || grad.stops.length === 0) return null;
    parsedCrescents.push({
      d,
      x1: grad.x1,
      y1: grad.y1,
      x2: grad.x2,
      y2: grad.y2,
      stops: grad.stops,
      bevelColor: bevelDefaults[i],
      ridgeColor: ridgeDefaults[i],
    });
  }

  const ticks: CompassTick[] = [];
  for (const m of svgText.matchAll(/<line\b([^>]*)\/?>/gi)) {
    const t = m[1];
    const x1 = Number(attr(t, 'x1'));
    const y1 = Number(attr(t, 'y1'));
    const x2 = Number(attr(t, 'x2'));
    const y2 = Number(attr(t, 'y2'));
    if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len <= 0 || len > 40) continue;
    ticks.push({ x1, y1, x2, y2, cardinal: len >= 9 });
  }

  return {
    viewBox,
    crescents: [parsedCrescents[0], parsedCrescents[1], parsedCrescents[2]],
    ticks,
  };
}

/** Evaluates an `M x y C ... Z` cubic Bézier path into closed 2D polygon vertices (as in `amblem.js`). */
export function sampleCubicPath(d: string, stepsPerCurve = 24): readonly [number, number][] {
  if (!d || stepsPerCurve < 1) return [];
  const tokens = d.trim().match(/[MCZ]|-?\d+(?:\.\d+)?/gi);
  if (!tokens || tokens[0]?.toUpperCase() !== 'M') return [];

  const points: [number, number][] = [];
  let idx = 1;
  let x = Number(tokens[idx++]);
  let y = Number(tokens[idx++]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return [];

  while (idx < tokens.length) {
    const tok = tokens[idx].toUpperCase();
    if (tok === 'Z') break;
    if (tok === 'C') {
      idx += 1;
      continue;
    }
    if (idx + 5 >= tokens.length) return [];
    const nums = tokens.slice(idx, idx + 6).map(Number);
    if (nums.some((n) => !Number.isFinite(n))) return [];
    const [x1, y1, x2, y2, x3, y3] = nums;
    idx += 6;
    for (let s = 0; s < stepsPerCurve; s += 1) {
      const u = s / stepsPerCurve;
      const v = 1 - u;
      const px = v * v * v * x + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x3;
      const py = v * v * v * y + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y3;
      points.push([px, py]);
    }
    x = x3;
    y = y3;
  }
  return points;
}

/**
 * Signed Euclidean distance to a closed polygon ring (`< 0` inside the crescent, `> 0` outside),
 * matching the distance field `sd` in `amblem.js` that drives ridge thickness `2.2 + min(-d, 11) * 0.62`.
 */
export function crescentSignedDistance(points: readonly [number, number][], x: number, y: number): number {
  const n = points.length;
  if (n < 3 || !Number.isFinite(x) || !Number.isFinite(y)) return Number.POSITIVE_INFINITY;
  let minSq = Number.POSITIVE_INFINITY;
  let inside = 0;
  for (let i = 0; i < n; i += 1) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % n];
    const ex = bx - ax;
    const ey = by - ay;
    const lenSq = ex * ex + ey * ey;
    const dx = x - ax;
    const dy = y - ay;
    const t = lenSq > 0 ? Math.min(1, Math.max(0, (dx * ex + dy * ey) / lenSq)) : 0;
    const ux = dx - ex * t;
    const uy = dy - ey * t;
    const distSq = ux * ux + uy * uy;
    if (distSq < minSq) minSq = distSq;
    if (ay > y !== by > y && x < ax + (ex * (y - ay)) / ey) {
      inside ^= 1;
    }
  }
  return Math.sqrt(minSq) * (inside ? -1 : 1);
}

/** Extruded ridge half-thickness at signed distance `sd`, matching `amblem.js` (`2.2 + min(max(-d, 0), 11) * 0.62`). */
export function ridgeHalfThickness(sd: number): number {
  if (!Number.isFinite(sd) || sd > 0) return 0;
  return 2.2 + Math.min(Math.max(-sd, 0), 11) * 0.62;
}

/** Maps solar sine elevation (`sun.y` in `[-1, 1]`) and red-bridge night flag to the porthole's light mode. */
export function portholeLightFromSun(sunY: number, bridgeRed = false): PortholeLightMode {
  if (bridgeRed) return 'bridge';
  if (!Number.isFinite(sunY) || sunY <= -0.09) return 'night';
  if (sunY <= 0.12) return 'dusk';
  return 'day';
}

const PALETTE_ROWS: Record<PortholeLightMode, readonly [
  string, string, string, string, string,
  string, string, string, string, string,
  string, string, string, string, string,
]> = {
  bridge: [
    '#050100', '#180400', '#3D0B00', '#7A1A00', '#B82E00',
    '#471000', '#1A0400', '#050100', '#D43800', '#E04800',
    '#8F2400', '#330A00', '#9E2800', '#E04800', '#9E2800',
  ],
  day: [
    '#153B61', '#376F9C', '#8CB6D2', '#D7E7F0', '#F2F8FB',
    '#235C80', '#0B2D47', '#03101D', '#EBF5FA', '#FFF3D4',
    '#C7A86F', '#594220', '#B8D8EE', '#F7E7C2', '#C9AB74',
  ],
  night: [
    '#030811', '#071425', '#0F2440', '#1C3B5E', '#426B94',
    '#102842', '#061322', '#02070E', '#7EA8CE', '#F0DFB8',
    '#B59660', '#4A3619', '#7FA5C7', '#EAD8AE', '#B59660',
  ],
  dusk: [
    '#040913', '#0C1829', '#292D3C', '#B67940', '#ECC183',
    '#47301C', '#0B1723', '#030810', '#EAB972', '#FFF2D2',
    '#C8A86E', '#57401E', '#8DB4D2', '#F5E4BE', '#C4A66F',
  ],
};

/**
 * Sky, horizon, sea, sun-glint and brass-rim palette inside the porthole glass for each lighting
 * mode. Bridge red-light mode keeps every RGB blue channel strictly at `#00` to preserve dark
 * adaptation on the bridge.
 */
export function portholePalette(mode: PortholeLightMode): PortholePalette {
  const [
    skyTop, skyMid, skyLow, horizonGlow, horizonLine,
    seaHorizon, seaMid, seaDeep, glintColor, rimLight,
    rimMid, rimShadow, glassArc, tickCardinal, tickMinor,
  ] = PALETTE_ROWS[mode];
  return {
    mode,
    skyTop,
    skyMid,
    skyLow,
    horizonGlow,
    horizonLine,
    seaHorizon,
    seaMid,
    seaDeep,
    glintColor,
    rimLight,
    rimMid,
    rimShadow,
    glassArc,
    tickCardinal,
    tickMinor,
  };
}

/**
 * Opening trajectory (`0..1`) as the porthole emblem rises from the sea horizon and turns toward
 * the viewer (`sayfa.js` `acil` curve). Under `prefers-reduced-motion: reduce`, zero motion occurs.
 */
export function openingPoseAt(progress: number, reducedMotion: boolean): OpeningPose {
  if (reducedMotion) {
    return { risePx: 0, yawDeg: 0, scale: 1, reflectionOpacity: 0.55 };
  }
  const p = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 1;
  const easeOut = 1 - (1 - p) ** 3;
  return {
    risePx: (1 - easeOut) * 74,
    yawDeg: (1 - easeOut) * -32,
    scale: 0.72 + 0.28 * easeOut,
    reflectionOpacity: 0.2 + 0.42 * easeOut,
  };
}

const emblemCache = new Map<string, Promise<SacredEmblemGeometry | null>>();

export function resetSacredEmblemCacheForTests(): void {
  emblemCache.clear();
}

/**
 * Fetches and parses `/brand/caelus-logo.svg` once per session. Skips unstubbed automatic fetches
 * under `jsdom` so unrelated unit tests that spy on `globalThis.fetch` never see unexpected calls.
 */
export function loadSacredEmblem(
  url = '/brand/caelus-logo.svg',
  fetcher?: typeof fetch
): Promise<SacredEmblemGeometry | null> {
  if (!fetcher && typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    return Promise.resolve(null);
  }
  const runFetch = fetcher ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!runFetch) return Promise.resolve(null);

  if (!fetcher) {
    const existing = emblemCache.get(url);
    if (existing) return existing;
  }

  const pending = runFetch(url)
    .then((res) => (res.ok ? res.text() : ''))
    .then((txt) => extractSacredEmblem(txt))
    .catch(() => null);

  if (!fetcher) emblemCache.set(url, pending);
  return pending;
}
