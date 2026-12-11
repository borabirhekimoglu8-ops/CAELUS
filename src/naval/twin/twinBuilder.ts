/**
 * Digital twin — geometry. Builds a multi-part ship from the photo measurements and the official record:
 *
 *  hull ............ lofted ship hull at the official LOA / beam / draft; stem and stern outline above water
 *                    and the main-deck height measured in the photo; paint bands measured; underwater body
 *                    (forefoot, bulb, stern cut-up, bilge) from naval-architecture rules.
 *  superstructure .. every block measured in the photo (length, height, raked fore/aft faces), rounded front
 *                    corners; breadth from rules (inset from the shell, bridge wings at full beam).
 *  funnel, masts ... measured position, height and paint bands; round sections from rules.
 *  windows ......... every window measured on the photographed side (and on the other side when that photo
 *                    is given, otherwise mirrored).
 *  lifeboats ....... measured position, size and colour.
 *  containers ...... measured bay by bay and tier by tier with their colours; rows across from the beam.
 *  radar scanner ... separate node so the app can rotate it (SOLAS ships carry radar).
 *
 * Each part carries a provenance tag: official-record, photo-measured or naval-rule.
 */
import { waterplaneFraction } from '../inapp3d/profileReconstruction';
import type { Rgb, TwinBlock, TwinMeasurements, TwinRect } from './twinMeasure';
import type { GlbMaterialSpec, GlbPartSpec } from './multiPartGlbWriter';
import { splitForLivery } from './twinLivery';
import type { RawRgbaImage } from '../silhouetteExtractor';

/** Where a part of a ship model came from. `ai-generated`: a generative model's estimate from the photo (TRELLIS.2). */
export type TwinProvenance = 'official-record' | 'photo-measured' | 'naval-rule' | 'ai-generated';

export interface TwinPartProvenance {
  part: string;
  source: TwinProvenance;
  detail: string;
}

export interface BuiltTwin {
  parts: GlbPartSpec[];
  materials: GlbMaterialSpec[];
  /** Livery textures (the ship's photo per photographed side), referenced by the livery materials. */
  images: RawRgbaImage[];
  provenance: TwinPartProvenance[];
  stats: {
    blocks: number;
    funnels: number;
    masts: number;
    windows: number;
    lifeboats: number;
    containers: number;
    hullBands: number;
    deckHeight: number;
    topHeight: number;
    otherSideMeasured: boolean;
    liverySides: number;
    railingPosts: number;
    triangleCount: number;
  };
}

const MAT_PAINT = 0;
const MAT_GLASS = 1;
const MAT_METAL = 2;

const toLin = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const lin = (c: Rgb): Rgb => [toLin(c[0]), toLin(c[1]), toLin(c[2])];

class PartMesh {
  P: number[] = [];
  N: number[] = [];
  C: number[] = [];
  I: number[] = [];
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: Rgb): number {
    const l = Math.hypot(nx, ny, nz) || 1;
    this.P.push(x, y, z);
    this.N.push(nx / l, ny / l, nz / l);
    this.C.push(c[0], c[1], c[2]);
    return this.P.length / 3 - 1;
  }
  /** Quad a-b-c-d counter-clockwise seen from outside. */
  quad(a: number, b: number, c: number, d: number, flip = false) {
    if (flip) this.I.push(a, c, b, a, d, c);
    else this.I.push(a, b, c, a, c, d);
  }
  /** Axis-aligned box, flat shaded. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: Rgb) {
    const f = (pts: number[][], n: [number, number, number]) => {
      const ids = pts.map((p) => this.vert(p[0], p[1], p[2], n[0], n[1], n[2], c));
      this.quad(ids[0], ids[1], ids[2], ids[3]);
    };
    f([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]);
    f([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]);
    f([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]);
    f([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]);
    f([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]);
    f([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]);
  }
  part(name: string, material: number, extras?: Record<string, unknown>, translation?: [number, number, number]): GlbPartSpec {
    return {
      name,
      material,
      positions: new Float32Array(this.P),
      normals: new Float32Array(this.N),
      colors: new Float32Array(this.C),
      indices: new Uint32Array(this.I),
      extras,
      translation,
    };
  }
}

function interp(xs: number[], ys: number[], x: number): number {
  if (xs.length === 0) return 0;
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (x <= xs[i]) {
      const t = (x - xs[i - 1]) / Math.max(1e-9, xs[i] - xs[i - 1]);
      return ys[i - 1] + t * (ys[i] - ys[i - 1]);
    }
  }
  return ys[ys.length - 1];
}

export function buildTwinGeometry(m: TwinMeasurements): BuiltTwin {
  const L = m.loa, B = m.beam, T = m.draft, D = m.deckHeight;
  const provenance: TwinPartProvenance[] = [];
  const otherMeasured = Boolean(m.sides.far);

  // ------------------------------------------------------------------ hull form
  const cat = m.catamaran;
  const hasBulb = L >= 70 && !cat;
  // Catamaran: two demi-hulls under a wet-deck. Wet-deck clearance and demi-hull breadth are naval
  // rules of thumb for high-speed craft (clearance ≈ 4.5 % of length, each demi-hull ≈ 18 % of beam).
  const wetDeck = cat ? Math.max(1.2, Math.min(D - 0.4, Math.max(1.8, 0.045 * L))) : -Infinity;
  const demiW = 0.18 * B;
  const demiZ = B / 2 - demiW / 2;
  const stemAt = (h: number): number => {
    const s0 = m.profileHeights.length ? interp(m.profileHeights, m.stemX, Math.max(0, h)) : L / 2;
    if (h >= 0) return s0;
    const t = Math.min(1, -h / T);
    const base = interp(m.profileHeights, m.stemX, 0) - 0.025 * L * t * t;
    return base + (hasBulb ? 0.022 * L * Math.exp(-(((t - 0.62) / 0.2) ** 2)) : 0);
  };
  const sternAt = (h: number): number => {
    const s0 = m.profileHeights.length ? interp(m.profileHeights, m.sternX, Math.max(0, h)) : -L / 2;
    if (h >= 0) return s0;
    const t = Math.min(1, -h / T);
    return interp(m.profileHeights, m.sternX, 0) + 0.05 * L * Math.pow(t, 1.6);
  };
  const halfBreadth = (s: number, h: number): number => {
    const sc = Math.min(1, Math.max(0, s));
    const wp = waterplaneFraction(sc);
    let frac: number;
    if (h >= 0) {
      const k = Math.min(1, h / Math.max(0.5, D));
      frac = Math.pow(wp, 1 - 0.4 * k);
    } else {
      const t = Math.min(1, -h / T);
      frac = Math.pow(wp, 1 + 0.9 * t);
      if (t > 0.7) frac *= 1 - 0.6 * ((t - 0.7) / 0.3) ** 2;
      if (sc < 0.15) frac *= 1 - 0.7 * t * (1 - sc / 0.15);
    }
    return (B / 2) * frac;
  };
  /** Half-breadth of one demi-hull about its own centreline: slender, fine-ended, round bilge. */
  const demiHalf = (s: number, h: number): number => {
    const sc = Math.min(1, Math.max(0, s));
    // fine, knife-like entry over the forward 15 %; square transom aft
    const wp = Math.pow(waterplaneFraction(sc), 1.6) * Math.pow(Math.min(1, (1 - sc) / 0.15), 0.7);
    let frac: number;
    if (h >= 0) frac = wp;
    else {
      const t = Math.min(1, -h / T);
      frac = wp * Math.sqrt(Math.max(0, 1 - t * t * 0.85));
    }
    return Math.max(0.05, (demiW / 2) * frac);
  };
  const sOf = (x: number, h: number) => (x - sternAt(h)) / Math.max(1e-6, stemAt(h) - sternAt(h));
  /** Outer half-breadth of the shell at (x, h): the outboard face of a demi-hull below the wet-deck. */
  const hullHalfAt = (x: number, h: number) =>
    cat && h < wetDeck ? demiZ + demiHalf(sOf(x, Math.max(h, wetDeck)), h) : halfBreadth(sOf(x, h), h);

  // rings: underwater levels, then above-water levels with sharp paint-band boundaries
  const bands = m.hullBands;
  const lowest = bands[0]?.color ?? [90, 40, 40];
  const reddish = lowest[0] > lowest[1] + 30 && lowest[0] > lowest[2] + 30;
  const antifouling: Rgb = reddish ? lowest : [128, 40, 36];
  provenance.push({ part: 'hull', source: 'official-record', detail: 'length, beam and draft' });
  provenance.push({ part: 'hull', source: 'photo-measured', detail: `stem and stern outline, main deck at ${D.toFixed(1)} m, ${bands.length} paint bands` });
  if (m.outlineWarning) {
    provenance.push({
      part: 'hull',
      source: 'photo-measured',
      detail: `hull outline uncertain: the hull merges with the water in this photo (${Math.round(m.outlineWarning.hullCover * 100)} % of the length at the waterline, ${Math.round(m.outlineWarning.upperCover * 100)} % higher up)`,
    });
  }
  if (m.deckRule) {
    provenance.push({
      part: 'hull',
      source: 'naval-rule',
      detail: `main deck held at ${m.deckRule.capM.toFixed(1)} m, the highest freeboard of a ${m.deckRule.kind} of this length (photo read ${m.deckRule.measuredM.toFixed(1)} m)`,
    });
  }
  if (m.heightCalibration) {
    const hc = m.heightCalibration;
    provenance.push({
      part: 'heights',
      source: 'naval-rule',
      detail: `photo taken at an angle: heights scaled ×${hc.factor.toFixed(2)} so the ${hc.decks} window decks stand ${hc.standardPitchM.toFixed(1)} m apart (measured ${hc.measuredPitchM.toFixed(1)} m)`,
    });
  }
  if (cat) {
    provenance.push({
      part: 'hull',
      source: 'naval-rule',
      detail: `catamaran: two demi-hulls ${demiW.toFixed(1)} m wide under a wet-deck ${wetDeck.toFixed(1)} m above the waterline${reddish ? '' : ', antifouling colour'}`,
    });
  } else {
    provenance.push({ part: 'hull', source: 'naval-rule', detail: `underwater body (forefoot${hasBulb ? ', bulbous bow' : ''}, stern cut-up, bilge)${reddish ? '' : ', antifouling colour'}` });
  }
  const rings: { h: number; c: Rgb }[] = [];
  for (let i = 8; i >= 1; i--) rings.push({ h: (-T * i) / 8, c: antifouling });
  rings.push({ h: 0, c: antifouling });
  for (let bi = 0; bi < bands.length; bi++) {
    const band = bands[bi];
    const y0 = Math.max(0, band.y0), y1 = Math.min(D, band.y1);
    if (y1 <= y0) continue;
    const n = Math.max(1, Math.ceil((y1 - y0) / 0.5));
    for (let k = 0; k <= n; k++) rings.push({ h: y0 + ((y1 - y0) * k) / n, c: band.color });
  }
  if (rings[rings.length - 1].h < D - 1e-3) rings.push({ h: D, c: bands[bands.length - 1]?.color ?? [200, 200, 200] });
  const colorAtH = (h: number): Rgb => {
    let c = rings[0].c;
    for (const r of rings) if (r.h <= h + 1e-6) c = r.c;
    return c;
  };
  // Catamaran: the full-breadth hull starts at the wet-deck; the demi-hulls carry the rings below it.
  const demiRings = cat ? [...rings.filter((r) => r.h < wetDeck - 1e-3), { h: wetDeck, c: colorAtH(wetDeck) }] : [];
  if (cat) {
    const upper = [{ h: wetDeck, c: colorAtH(wetDeck) }, ...rings.filter((r) => r.h > wetDeck + 1e-3)];
    rings.length = 0;
    rings.push(...upper);
  }

  const NS = 150;
  const sj = Array.from({ length: NS }, (_, j) => (1 - Math.cos((Math.PI * j) / (NS - 1))) / 2);
  const hull = new PartMesh();
  const posAt = (s: number, h: number): [number, number, number] => {
    const x = sternAt(h) + s * (stemAt(h) - sternAt(h));
    return [x, h, halfBreadth(s, h)];
  };
  for (const side of [1, -1] as const) {
    const ids: number[][] = [];
    for (const ring of rings) {
      const row: number[] = [];
      const cl = lin(ring.c);
      for (let j = 0; j < NS; j++) {
        const s = sj[j];
        const p = posAt(s, ring.h);
        const ds = 0.004;
        const pa = posAt(Math.max(0, s - ds), ring.h), pb = posAt(Math.min(1, s + ds), ring.h);
        const ha = posAt(s, ring.h - 0.05), hb = posAt(s, ring.h + 0.05);
        const t1 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
        const t2 = [hb[0] - ha[0], hb[1] - ha[1], hb[2] - ha[2]];
        const n = [t1[1] * t2[2] - t1[2] * t2[1], t1[2] * t2[0] - t1[0] * t2[2], t1[0] * t2[1] - t1[1] * t2[0]];
        row.push(hull.vert(p[0], p[1], side * p[2], n[0], n[1], side * n[2], cl));
      }
      ids.push(row);
    }
    for (let k = 0; k + 1 < ids.length; k++) {
      if (Math.abs(rings[k + 1].h - rings[k].h) < 1e-6) continue;
      for (let j = 0; j + 1 < NS; j++) hull.quad(ids[k][j], ids[k][j + 1], ids[k + 1][j + 1], ids[k + 1][j], side < 0);
    }
  }
  // keel flat, deck, transom and stem closures
  const strip = (h: number, c: Rgb, ny: number) => {
    const cl = lin(c);
    const a: number[] = [], b: number[] = [];
    for (let j = 0; j < NS; j++) {
      const p = posAt(sj[j], h);
      a.push(hull.vert(p[0], h, p[2], 0, ny, 0, cl));
      b.push(hull.vert(p[0], h, -p[2], 0, ny, 0, cl));
    }
    for (let j = 0; j + 1 < NS; j++) hull.quad(a[j], a[j + 1], b[j + 1], b[j], ny < 0);
  };
  if (cat) strip(wetDeck, colorAtH(wetDeck), -1); // wet-deck underside
  else strip(-T, antifouling, -1);
  strip(D, m.deckColor, 1);
  for (const [j, nx] of [[0, -1], [NS - 1, 1]] as const) {
    for (let k = 0; k + 1 < rings.length; k++) {
      if (Math.abs(rings[k + 1].h - rings[k].h) < 1e-6) continue;
      const cl = lin(rings[k].c);
      const p0 = posAt(sj[j], rings[k].h), p1 = posAt(sj[j], rings[k + 1].h);
      const a = hull.vert(p0[0], p0[1], p0[2], nx, 0, 0, cl);
      const b = hull.vert(p0[0], p0[1], -p0[2], nx, 0, 0, cl);
      const c = hull.vert(p1[0], p1[1], -p1[2], nx, 0, 0, cl);
      const d = hull.vert(p1[0], p1[1], p1[2], nx, 0, 0, cl);
      hull.quad(a, b, c, d, nx < 0);
    }
  }
  if (cat) {
    // two demi-hulls, each lofted about its own centreline z = ±demiZ
    // Demi-hull ends follow the hull ends at the wet-deck: in an angled photo the far demi-hull's bow
    // shows well ahead of the near one, which is perspective, not the ship. A wave-piercing bow leans
    // forward to the waterline (rule: 1.5 % of length) and cuts back below it; the transoms are upright.
    const stemTop = stemAt(wetDeck), sternTop = sternAt(wetDeck);
    const demiStem = (h: number) => {
      if (h >= 0) return stemTop + 0.015 * L * (1 - h / wetDeck);
      const t = Math.min(1, -h / T);
      return stemTop + 0.015 * L - 0.03 * L * t * t;
    };
    const demiStern = (h: number) => (h >= 0 ? sternTop : sternTop + 0.02 * L * Math.pow(Math.min(1, -h / T), 1.6));
    const posDemi = (s: number, h: number): [number, number, number] => {
      const x = demiStern(h) + s * (demiStem(h) - demiStern(h));
      return [x, h, demiHalf(s, h)];
    };
    for (const zc of [demiZ, -demiZ]) {
      for (const side of [1, -1] as const) {
        const ids: number[][] = [];
        for (const ring of demiRings) {
          const row: number[] = [];
          const cl = lin(ring.c);
          for (let j = 0; j < NS; j++) {
            const sv = sj[j];
            const p = posDemi(sv, ring.h);
            const pa = posDemi(Math.max(0, sv - 0.004), ring.h), pb = posDemi(Math.min(1, sv + 0.004), ring.h);
            const ha = posDemi(sv, ring.h - 0.05), hb = posDemi(sv, ring.h + 0.05);
            const t1 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
            const t2 = [hb[0] - ha[0], hb[1] - ha[1], hb[2] - ha[2]];
            const n = [t1[1] * t2[2] - t1[2] * t2[1], t1[2] * t2[0] - t1[0] * t2[2], t1[0] * t2[1] - t1[1] * t2[0]];
            row.push(hull.vert(p[0], p[1], zc + side * p[2], n[0], n[1], side * n[2], cl));
          }
          ids.push(row);
        }
        for (let k = 0; k + 1 < ids.length; k++) {
          if (Math.abs(demiRings[k + 1].h - demiRings[k].h) < 1e-6) continue;
          for (let j = 0; j + 1 < NS; j++) hull.quad(ids[k][j], ids[k][j + 1], ids[k + 1][j + 1], ids[k + 1][j], side < 0);
        }
      }
      // keel and end closures of this demi-hull
      const ka: number[] = [], kb: number[] = [];
      const kc = lin(antifouling);
      for (let j = 0; j < NS; j++) {
        const p = posDemi(sj[j], -T);
        ka.push(hull.vert(p[0], -T, zc + p[2], 0, -1, 0, kc));
        kb.push(hull.vert(p[0], -T, zc - p[2], 0, -1, 0, kc));
      }
      for (let j = 0; j + 1 < NS; j++) hull.quad(ka[j], ka[j + 1], kb[j + 1], kb[j], true);
      for (const [j, nx] of [[0, -1], [NS - 1, 1]] as const) {
        for (let k = 0; k + 1 < demiRings.length; k++) {
          if (Math.abs(demiRings[k + 1].h - demiRings[k].h) < 1e-6) continue;
          const cl = lin(demiRings[k].c);
          const p0 = posDemi(sj[j], demiRings[k].h), p1 = posDemi(sj[j], demiRings[k + 1].h);
          const a = hull.vert(p0[0], p0[1], zc + p0[2], nx, 0, 0, cl);
          const b = hull.vert(p0[0], p0[1], zc - p0[2], nx, 0, 0, cl);
          const c = hull.vert(p1[0], p1[1], zc - p1[2], nx, 0, 0, cl);
          const d = hull.vert(p1[0], p1[1], zc + p1[2], nx, 0, 0, cl);
          hull.quad(a, b, c, d, nx < 0);
        }
      }
    }
  }

  // ------------------------------------------------------------------ superstructure, funnel, masts
  const supers = m.blocks.filter((b) => b.kind === 'superstructure');
  let bridge: TwinBlock | null = null;
  for (const b of supers) if (b.length > 0.06 * L && (!bridge || b.y1 > bridge.y1)) bridge = b;
  interface Shape { w: number; rFront: number; rAft: number }
  const shapeOf = (b: TwinBlock): Shape => {
    if (b.kind === 'funnel') {
      const w = Math.min(0.21 * B, 0.4 * b.length + 0.5);
      return { w, rFront: w, rAft: Math.min(w, 0.35 * b.length) };
    }
    if (b.kind === 'mast') {
      const w = Math.max(0.2, Math.min(0.6, b.length / 2));
      return { w, rFront: w, rAft: w };
    }
    // Bridge wings reach the ship's side; 0.1 m in, so window glass (0.06 m proud) stays inside the official beam.
    let w = b === bridge ? 0.5 * B - 0.1 : 0.47 * B;
    if (b.length < 6) w = Math.max(1.2, 0.5 * b.length + 0.6);
    return { w, rFront: Math.min(0.3 * w, 2.5), rAft: Math.min(0.15 * w, 1.2) };
  };
  /** Half-breadth of a block at x (rounded corners, never outside the hull at deck level). */
  const blockHalfAt = (b: TwinBlock, sh: Shape, x0: number, x1: number, x: number): number => {
    let w = sh.w;
    if (b.kind === 'superstructure' && b !== bridge) w = Math.min(w, hullHalfAt(Math.min(Math.max(x, -L / 2), L / 2), D) - 0.25);
    w = Math.max(0.15, w);
    const rf = Math.min(sh.rFront, w, (x1 - x0) / 2), ra = Math.min(sh.rAft, w, (x1 - x0) / 2);
    if (x > x1 - rf) return w - rf + rf * Math.sqrt(Math.max(0, 1 - ((x - (x1 - rf)) / rf) ** 2));
    if (x < x0 + ra) return w - ra + ra * Math.sqrt(Math.max(0, 1 - ((x0 + ra - x) / ra) ** 2));
    return w;
  };
  const blockLevels = (b: TwinBlock): { y: number; x0: number; x1: number }[] => {
    const rows = b.rows;
    const med = (arr: number[]) => [...arr].sort((p, q) => p - q)[Math.floor(arr.length / 2)];
    const sm = rows.map((_, i) => {
      const win = rows.slice(Math.max(0, i - 2), i + 3);
      return { x0: med(win.map((r) => r.x0)), x1: med(win.map((r) => r.x1)) };
    });
    const step = Math.max(1, Math.round(0.45 / Math.max(1e-3, rows.length > 1 ? (rows[rows.length - 1].y - rows[0].y) / (rows.length - 1) : 0.45)));
    // each level takes the median extent of the rows around it: railing rows and open-deck edges
    // don't turn into floating slabs
    const around = (i: number) => {
      const win = sm.slice(Math.max(0, i - step), Math.min(sm.length, i + step + 1));
      return { x0: med(win.map((r) => r.x0)), x1: med(win.map((r) => r.x1)) };
    };
    if (b.kind === 'funnel' && rows.length >= 4) {
      // A funnel casing is a straight, raked prism: fit its fore and aft edges as straight lines
      // through the measured rows instead of following every pixel of a jagged outline.
      const ys = rows.map((r) => r.y);
      const fit = (vals: number[]) => {
        const n = vals.length, my = ys.reduce((p, q) => p + q, 0) / n, mv = vals.reduce((p, q) => p + q, 0) / n;
        let sxy = 0, sxx = 0;
        for (let i = 0; i < n; i++) { sxy += (ys[i] - my) * (vals[i] - mv); sxx += (ys[i] - my) ** 2; }
        const k = sxx > 1e-9 ? sxy / sxx : 0;
        return (y: number) => mv + k * (y - my);
      };
      const f0 = fit(sm.map((r) => r.x0)), f1 = fit(sm.map((r) => r.x1));
      const n = Math.max(2, Math.ceil((b.y1 - b.y0) / 1.0));
      return Array.from({ length: n + 1 }, (_, i) => {
        const y = b.y0 + ((b.y1 - b.y0) * i) / n;
        const x0 = f0(y), x1 = Math.max(f0(y) + 0.5, f1(y));
        return { y, x0, x1 };
      });
    }
    const lv: { y: number; x0: number; x1: number }[] = [{ y: b.y0, ...around(0) }];
    for (let i = step; i < rows.length - 1; i += step) lv.push({ y: rows[i].y, ...around(i) });
    lv.push({ y: b.y1, ...around(sm.length - 1) });
    return lv;
  };
  const superMesh = new PartMesh();
  const blockGeom = new Map<TwinBlock, { levels: { y: number; x0: number; x1: number }[]; shape: Shape }>();
  for (const b of m.blocks) {
    if (b.kind === 'cargo') continue;
    const levels = blockLevels(b);
    const shape = shapeOf(b);
    blockGeom.set(b, { levels, shape });
    const M = Math.max(6, Math.min(48, Math.round((b.x1 - b.x0) / 1.2) + 6));
    const us = Array.from({ length: M }, (_, i) => (1 - Math.cos((Math.PI * i) / (M - 1))) / 2);
    const ringAt = (lv: { y: number; x0: number; x1: number }) =>
      us.map((u) => {
        const x = lv.x0 + u * (lv.x1 - lv.x0);
        return { x, w: blockHalfAt(b, shape, lv.x0, lv.x1, x) };
      });
    const ringsB = levels.map(ringAt);
    for (const side of [1, -1] as const) {
      const sideName = side > 0 ? 'near' : 'far';
      for (let k = 0; k + 1 < levels.length; k++) {
        const r0 = ringsB[k], r1 = ringsB[k + 1];
        const rect: TwinRect = { x0: Math.min(levels[k].x0, levels[k + 1].x0), x1: Math.max(levels[k].x1, levels[k + 1].x1), y0: levels[k].y, y1: levels[k + 1].y };
        const c = lin(m.sampleColor(sideName, rect) ?? b.color);
        const a0: number[] = [], a1: number[] = [];
        for (let i = 0; i < M; i++) {
          const dwdx = (r0[Math.min(M - 1, i + 1)].w - r0[Math.max(0, i - 1)].w) / Math.max(1e-6, r0[Math.min(M - 1, i + 1)].x - r0[Math.max(0, i - 1)].x);
          a0.push(superMesh.vert(r0[i].x, levels[k].y, side * r0[i].w, -dwdx, 0, side, c));
          a1.push(superMesh.vert(r1[i].x, levels[k + 1].y, side * r1[i].w, -dwdx, 0, side, c));
        }
        for (let i = 0; i + 1 < M; i++) superMesh.quad(a0[i], a0[i + 1], a1[i + 1], a1[i], side < 0);
        if (side > 0) {
          // flat ends (fore and aft faces) where the rounded corner leaves a width
          for (const [i, nx] of [[0, -1], [M - 1, 1]] as const) {
            if (r0[i].w < 0.05 && r1[i].w < 0.05) continue;
            const p = superMesh.vert(r0[i].x, levels[k].y, r0[i].w, nx, 0, 0, c);
            const q = superMesh.vert(r0[i].x, levels[k].y, -r0[i].w, nx, 0, 0, c);
            const r = superMesh.vert(r1[i].x, levels[k + 1].y, -r1[i].w, nx, 0, 0, c);
            const s = superMesh.vert(r1[i].x, levels[k + 1].y, r1[i].w, nx, 0, 0, c);
            superMesh.quad(p, q, r, s, nx < 0);
          }
        }
      }
    }
    // roof and underside
    const top = ringsB[ringsB.length - 1], bot = ringsB[0];
    const roofC = lin(m.sampleColor('near', { x0: b.x0, x1: b.x1, y0: Math.max(b.y0, b.y1 - 0.8), y1: b.y1 }, false) ?? b.color);
    const botC = lin(b.color);
    for (const [ring, y, ny, c] of [[top, b.y1, 1, roofC], [bot, b.y0, -1, botC]] as const) {
      const a: number[] = [], z: number[] = [];
      for (const p of ring) {
        a.push(superMesh.vert(p.x, y, p.w, 0, ny, 0, c));
        z.push(superMesh.vert(p.x, y, -p.w, 0, ny, 0, c));
      }
      for (let i = 0; i + 1 < ring.length; i++) superMesh.quad(a[i], a[i + 1], z[i + 1], z[i], ny < 0);
    }
  }
  const funnels = m.blocks.filter((b) => b.kind === 'funnel').length;
  const masts = m.blocks.filter((b) => b.kind === 'mast').length;
  provenance.push({ part: 'superstructure', source: 'photo-measured', detail: `${supers.length} blocks: position, length, height, raked faces, paint` });
  provenance.push({ part: 'superstructure', source: 'naval-rule', detail: 'breadth (inset from the shell, bridge wings at full beam)' });
  if (funnels) provenance.push({ part: 'funnel', source: 'photo-measured', detail: 'position, height, profile and colour bands; breadth from rules' });
  if (masts) provenance.push({ part: 'masts', source: 'photo-measured', detail: `${masts} masts/posts: position and height` });

  // ------------------------------------------------------------------ containers
  const boxes = new PartMesh();
  let containerCount = 0;
  const across = Math.max(1, Math.floor((0.94 * B) / 2.55));
  for (const b of m.blocks) {
    if (b.kind !== 'cargo' || !b.containers) continue;
    for (const cell of b.containers) {
      const c = lin(cell.color);
      for (let r = 0; r < across; r++) {
        const zc = (r - (across - 1) / 2) * 2.55;
        boxes.box(cell.x0 + 0.1, cell.y0 + 0.03, zc - 1.21, cell.x1 - 0.1, cell.y1 - 0.03, zc + 1.21, c);
        containerCount++;
      }
    }
  }
  if (containerCount) {
    provenance.push({ part: 'containers', source: 'photo-measured', detail: 'bays, tiers and colours along the photographed side' });
    provenance.push({ part: 'containers', source: 'naval-rule', detail: `${across} rows across the beam` });
  }

  // ------------------------------------------------------------------ windows (glass) and lifeboats
  const surfaceHalfAt = (x: number, y: number): number | null => {
    for (const [b, g] of blockGeom) {
      if (b.kind === 'mast' || y < b.y0 || y > b.y1) continue;
      let lv0 = g.levels[0];
      for (const lv of g.levels) if (lv.y <= y) lv0 = lv;
      if (x < lv0.x0 - 0.2 || x > lv0.x1 + 0.2) continue;
      return blockHalfAt(b, g.shape, lv0.x0, lv0.x1, Math.min(lv0.x1, Math.max(lv0.x0, x)));
    }
    if (y <= D + 0.05 && y >= 0) return hullHalfAt(x, y);
    return null;
  };
  const glass = new PartMesh();
  const glassC: Rgb = [0.012, 0.022, 0.034];
  let windowCount = 0;
  const lifeboats = new PartMesh();
  let boatCount = 0;
  for (const side of [1, -1] as const) {
    const meas = side > 0 ? m.sides.near : (m.sides.far ?? m.sides.near);
    // a side that wears its photo already shows its real windows: glass panes would cover them
    const photographed = m.livery.some((l) => l.zSign === side);
    for (const w of photographed ? [] : meas.windows) {
      // under a catamaran's wet-deck the dark patch is the sea seen through the tunnel, not glass
      if (cat && w.y0 < wetDeck + 0.3) continue;
      const za = surfaceHalfAt(w.x0, (w.y0 + w.y1) / 2);
      const zb = surfaceHalfAt(w.x1, (w.y0 + w.y1) / 2);
      if (za === null || zb === null) continue;
      const a = glass.vert(w.x0, w.y0, side * (za + 0.06), 0, 0, side, glassC);
      const b = glass.vert(w.x1, w.y0, side * (zb + 0.06), 0, 0, side, glassC);
      const c = glass.vert(w.x1, w.y1, side * (zb + 0.06), 0, 0, side, glassC);
      const d = glass.vert(w.x0, w.y1, side * (za + 0.06), 0, 0, side, glassC);
      glass.quad(a, b, c, d, side < 0);
      windowCount++;
    }
    for (const lb of meas.lifeboats) {
      const cx = (lb.x0 + lb.x1) / 2, cy = (lb.y0 + lb.y1) / 2;
      const ry = (lb.y1 - lb.y0) / 2, rz = ry * 0.95;
      const zc = side * ((surfaceHalfAt(cx, cy) ?? 0.45 * B) + rz + 0.35);
      const c = lin(lb.color);
      const NSt = 10, NR = 10;
      const ids: number[][] = [];
      for (let i = 0; i < NSt; i++) {
        const u = -1 + (2 * i) / (NSt - 1);
        const taper = Math.pow(Math.max(0, 1 - u * u), 0.45);
        const x = cx + u * (lb.x1 - lb.x0) / 2;
        const row: number[] = [];
        for (let k = 0; k < NR; k++) {
          const a = (2 * Math.PI * k) / NR;
          const ny = Math.cos(a), nz = Math.sin(a);
          row.push(lifeboats.vert(x, cy + ny * ry * taper, zc + nz * rz * taper, u * 0.6, ny, nz, c));
        }
        ids.push(row);
      }
      for (let i = 0; i + 1 < NSt; i++) {
        for (let k = 0; k < NR; k++) {
          const k2 = (k + 1) % NR;
          lifeboats.quad(ids[i][k], ids[i + 1][k], ids[i + 1][k2], ids[i][k2], true);
        }
      }
      boatCount++;
    }
  }
  if (windowCount) {
    provenance.push({
      part: 'windows',
      source: 'photo-measured',
      detail: otherMeasured ? 'each window on both sides' : 'each window on the photographed side; the other side mirrors it',
    });
  }
  if (boatCount) provenance.push({ part: 'lifeboats', source: 'photo-measured', detail: 'position, size and colour' });

  // ------------------------------------------------------------------ radar scanner (animated node)
  let radarX = 0, radarTop = m.topHeight;
  const tallest = m.blocks.filter((b) => b.kind === 'mast').sort((a, b) => b.y1 - a.y1)[0];
  if (tallest) {
    radarX = (tallest.x0 + tallest.x1) / 2;
    radarTop = tallest.y1;
  } else if (bridge) {
    radarX = bridge.x1 - Math.min(6, bridge.length * 0.2);
    radarTop = bridge.y1 + 1.5;
  }
  const radar = new PartMesh();
  const rl = Math.min(7, Math.max(2.5, 0.03 * L)) / 2;
  const radarC: Rgb = lin([46, 50, 56]);
  radar.box(-0.18, -0.2, -0.18, 0.18, 0.15, 0.18, radarC);
  radar.box(-0.16, 0.15, -rl, 0.16, 0.42, rl, lin([228, 230, 232]));
  provenance.push({ part: 'radar', source: 'naval-rule', detail: 'SOLAS navigation radar on the highest mast' });

  // ------------------------------------------------------------------ guard rails
  // Exposed deck edges carry 1 m guard rails (ICLL Reg. 25 / SOLAS): main deck along the shell and
  // the roof edges of each superstructure tier. Posts every 1.5 m, a top rail and a mid rail.
  const rails = new PartMesh();
  const railC: Rgb = lin([232, 234, 236]);
  let railingPosts = 0;
  const railRun = (pts: [number, number][], y: number) => {
    if (pts.length < 2) return;
    for (const [x, z] of pts) {
      rails.box(x - 0.03, y, z - 0.03, x + 0.03, y + 1.0, z + 0.03, railC);
      railingPosts++;
    }
    for (const yr of [y + 0.5, y + 0.97]) {
      for (let i = 0; i + 1 < pts.length; i++) {
        const [xa, za] = pts[i], [xb, zb] = pts[i + 1];
        const dx = xb - xa, dz = zb - za, l = Math.hypot(dx, dz) || 1;
        const nx = -dz / l, nz = dx / l;
        for (const sgn of [1, -1]) {
          const a = rails.vert(xa, yr - 0.03, za, sgn * nx, 0, sgn * nz, railC);
          const b = rails.vert(xb, yr - 0.03, zb, sgn * nx, 0, sgn * nz, railC);
          const c = rails.vert(xb, yr + 0.03, zb, sgn * nx, 0, sgn * nz, railC);
          const d = rails.vert(xa, yr + 0.03, za, sgn * nx, 0, sgn * nz, railC);
          rails.quad(a, b, c, d, sgn < 0);
        }
      }
    }
  };
  const stations = (x0: number, x1: number) => {
    const n = Math.max(1, Math.round((x1 - x0) / 1.5));
    return Array.from({ length: n + 1 }, (_, i) => x0 + ((x1 - x0) * i) / n);
  };
  {
    const xs = stations(sternAt(D) + 0.6, stemAt(D) - Math.max(1.5, 0.02 * L));
    for (const side of [1, -1] as const) railRun(xs.map((x) => [x, side * Math.max(0.2, hullHalfAt(x, D) - 0.08)] as [number, number]), D);
  }
  for (const [b, g] of blockGeom) {
    if (b.kind !== 'superstructure' || b.length < 4) continue;
    const top = g.levels[g.levels.length - 1];
    if (top.x1 - top.x0 < 4) continue;
    const xs = stations(top.x0 + 0.3, top.x1 - 0.3);
    for (const side of [1, -1] as const) {
      railRun(xs.map((x) => [x, side * Math.max(0.2, blockHalfAt(b, g.shape, top.x0, top.x1, x) - 0.08)] as [number, number]), top.y);
    }
  }
  if (railingPosts) provenance.push({ part: 'railings', source: 'naval-rule', detail: `${railingPosts} posts: 1 m guard rails on the main deck and superstructure roofs (ICLL Reg. 25)` });

  const parts: GlbPartSpec[] = [
    hull.part('TWIN_HULL', MAT_PAINT, { provenance: 'official-record+photo-measured+naval-rule' }),
    superMesh.part('TWIN_SUPERSTRUCTURE', MAT_PAINT, { provenance: 'photo-measured+naval-rule' }),
    rails.part('TWIN_RAILINGS', MAT_METAL, { provenance: 'naval-rule' }),
    boxes.part('TWIN_CONTAINERS', MAT_PAINT, { provenance: 'photo-measured' }),
    lifeboats.part('TWIN_LIFEBOATS', MAT_PAINT, { provenance: 'photo-measured' }),
    glass.part('TWIN_GLASS', MAT_GLASS, { provenance: 'photo-measured' }),
    radar.part('TWIN_RADAR_SCANNER', MAT_METAL, { provenance: 'naval-rule' }, [radarX, radarTop + 0.25, 0]),
  ];
  const materials: GlbMaterialSpec[] = [
    { name: 'twin-paint', baseColor: [1, 1, 1, 1], metallic: 0.08, roughness: 0.55 },
    // glass: dark, smooth and metallic enough to mirror the sky and the harbour around it
    { name: 'twin-glass', baseColor: [1, 1, 1, 1], metallic: 0.9, roughness: 0.06 },
    { name: 'twin-metal', baseColor: [1, 1, 1, 1], metallic: 0.5, roughness: 0.35 },
  ];
  // Livery: every face that looks towards a photographed side wears that photo (hull, superstructure,
  // funnel, masts, cargo, lifeboats).
  const images: RawRgbaImage[] = [];
  for (const liv of m.livery) {
    const texture = images.length;
    images.push(liv.image);
    const mat = materials.length;
    materials.push({ name: texture === 0 ? 'twin-livery' : `twin-livery-${texture}`, baseColor: [1, 1, 1, 1], metallic: 0.08, roughness: 0.5, texture });
    for (const name of ['TWIN_HULL', 'TWIN_SUPERSTRUCTURE', 'TWIN_CONTAINERS', 'TWIN_LIFEBOATS']) {
      const idx = parts.findIndex((p) => p.name === name);
      if (idx < 0) continue;
      const { rest, livery } = splitForLivery(parts[idx], liv);
      if (livery.indices.length === 0) continue;
      parts[idx] = { ...parts[idx], indices: rest.indices };
      parts.push({ name: `${name}_LIVERY${texture ? `_${texture}` : ''}`, ...livery, material: mat, extras: { provenance: 'photo-measured' } });
    }
  }
  if (images.length) {
    provenance.push({
      part: 'livery',
      source: 'photo-measured',
      detail: `the ship's own photo on the photographed side${images.length > 1 ? 's' : ''}: names, logos, stripes and window bands`,
    });
  }
  if (m.view) {
    provenance.push({
      part: 'camera',
      source: m.view.source === 'ship-proportions' ? 'naval-rule' : 'photo-measured',
      detail: m.view.detail,
    });
  }
  let triangleCount = 0;
  for (const p of parts) triangleCount += p.indices.length / 3;
  return {
    parts,
    materials,
    images,
    provenance,
    stats: {
      blocks: supers.length,
      funnels,
      masts,
      windows: windowCount,
      lifeboats: boatCount,
      containers: containerCount,
      hullBands: bands.length,
      deckHeight: D,
      topHeight: m.topHeight,
      otherSideMeasured: otherMeasured,
      liverySides: images.length,
      railingPosts,
      triangleCount,
    },
  };
}
