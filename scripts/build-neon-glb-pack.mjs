#!/usr/bin/env node
/**
 * CAELUS NEON — High-Craft Offline .GLB Vessel Asset Generator
 * Produces deterministic, Meshopt + KTX2/BasisU (.glb) vessel models for all 6 maritime classes:
 *   0: ropax          (<= 25,000 tris)
 *   1: hsc_catamaran  (<= 25,000 tris)
 *   2: cargo_general  (<= 15,000 tris)
 *   3: tanker         (<= 15,000 tris)
 *   4: container      (<= 15,000 tris)
 *   5: offshore_tug   (<= 15,000 tris)
 *
 * Strictly zero raw cube/block primitives: every hull, superstructure tier, funnel, bridge wing,
 * crane jib, and appendage is built from smooth spline-lofted naval geometry with UV-mapped
 * Corporate Daylight PBR KTX2 (UASTC + Zstd) textures, true waterline seating (y = 0, keel = -draft),
 * Plimsoll & draft marks, LOD0 + LOD1 nodes, ContactAO, and EXT_meshopt_compression.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import {
  ALL_EXTENSIONS,
  EXTMeshoptCompression,
  KHRTextureBasisu,
} from '@gltf-transform/extensions';
import { quantize, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const GLB_DIR = path.join(ROOT, 'public', 'assets', 'glb');
const TEX_DIR = path.join(GLB_DIR, 'textures');

// ---------------------------------------------------------------------------
// Geometry Builder Utilities (Pure Indexed Smooth Lofting, Zero Primitives)
// ---------------------------------------------------------------------------
class MeshBuilder {
  constructor() {
    this.pos = [];
    this.norm = [];
    this.uv = [];
    this.idx = [];
  }

  vertexCount() {
    return this.pos.length / 3;
  }

  triangleCount() {
    return this.idx.length / 3;
  }

  /**
   * Lofts a sequence of closed or open cross-section rings into a watertight smooth mesh.
   * Each ring is an array of { x, y, z, u, v } points (all rings must have equal length).
   */
  addLoft(rings, closedRing = false, capEnds = true) {
    if (rings.length < 2 || rings[0].length < 2) return;
    const base = this.vertexCount();
    const cols = rings[0].length;
    const rows = rings.length;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const pt = rings[r][c];
        this.pos.push(pt.x, pt.y, pt.z);
        this.norm.push(0, 1, 0);
        this.uv.push(pt.u, pt.v);
      }
    }

    const segs = closedRing ? cols : cols - 1;
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < segs; c++) {
        const cNext = (c + 1) % cols;
        const a = base + r * cols + c;
        const b = base + r * cols + cNext;
        const d = base + (r + 1) * cols + c;
        const e = base + (r + 1) * cols + cNext;
        this.idx.push(a, d, b, b, d, e);
      }
    }

    if (capEnds && cols >= 3) {
      // Cap start ring (facing outward)
      const startCenter = this.vertexCount();
      let sx = 0, sy = 0, sz = 0, su = 0, sv = 0;
      for (const p of rings[0]) { sx += p.x; sy += p.y; sz += p.z; su += p.u; sv += p.v; }
      this.pos.push(sx / cols, sy / cols, sz / cols);
      this.norm.push(0, 1, 0);
      this.uv.push(su / cols, sv / cols);
      for (let c = 0; c < segs; c++) {
        const cNext = (c + 1) % cols;
        this.idx.push(startCenter, base + c, base + cNext);
      }

      // Cap end ring
      const endBase = base + (rows - 1) * cols;
      const endCenter = this.vertexCount();
      let ex = 0, ey = 0, ez = 0, eu = 0, ev = 0;
      for (const p of rings[rows - 1]) { ex += p.x; ey += p.y; ez += p.z; eu += p.u; ev += p.v; }
      this.pos.push(ex / cols, ey / cols, ez / cols);
      this.norm.push(0, 1, 0);
      this.uv.push(eu / cols, ev / cols);
      for (let c = 0; c < segs; c++) {
        const cNext = (c + 1) % cols;
        this.idx.push(endCenter, endBase + cNext, endBase + c);
      }
    }
  }

  /**
   * Adds a chamfered/tapered naval deckhouse or architectural tier (rounded/beveled corners, raked front).
   */
  addNavalTier({
    xMin, xMax, zHalfBottom, zHalfTop, yBot, yTop,
    bowRake = 0.0, sternRake = 0.0, chamfer = 0.35,
    vSide0 = 0.66, vSide1 = 0.84, vDeck = 0.89,
    uStart = 0.08, uEnd = 0.92,
  }) {
    const levels = [
      { y: yBot, x0: xMin, x1: xMax, zh: zHalfBottom, v: vSide0 },
      { y: yBot + (yTop - yBot) * 0.5, x0: xMin + sternRake * 0.5, x1: xMax - bowRake * 0.5, zh: (zHalfBottom + zHalfTop) * 0.5, v: (vSide0 + vSide1) * 0.5 },
      { y: yTop, x0: xMin + sternRake, x1: xMax - bowRake, zh: zHalfTop, v: vSide1 },
    ];
    const rings = levels.map((lv) => {
      const ch = Math.min(chamfer, lv.zh * 0.32, (lv.x1 - lv.x0) * 0.15);
      const pts = [
        [lv.x0 + ch, lv.zh],
        [lv.x1 - ch, lv.zh],
        [lv.x1, lv.zh - ch],
        [lv.x1, -(lv.zh - ch)],
        [lv.x1 - ch, -lv.zh],
        [lv.x0 + ch, -lv.zh],
        [lv.x0, -(lv.zh - ch)],
        [lv.x0, lv.zh - ch],
      ];
      return pts.map(([x, z], i) => ({
        x,
        y: lv.y,
        z,
        u: uStart + (uEnd - uStart) * (i / pts.length),
        v: lv.v,
      }));
    });
    this.addLoft(rings, true, false);

    // Top deck plate with dedicated non-skid deck UV band
    const topLv = levels[2];
    const ch = Math.min(chamfer, topLv.zh * 0.32, (topLv.x1 - topLv.x0) * 0.15);
    const perimeter = [
      [topLv.x0 + ch, topLv.zh],
      [topLv.x1 - ch, topLv.zh],
      [topLv.x1, topLv.zh - ch],
      [topLv.x1, -(topLv.zh - ch)],
      [topLv.x1 - ch, -topLv.zh],
      [topLv.x0 + ch, -topLv.zh],
      [topLv.x0, -(topLv.zh - ch)],
      [topLv.x0, topLv.zh - ch],
    ];
    const centerIdx = this.vertexCount();
    const cx = (topLv.x0 + topLv.x1) * 0.5;
    this.pos.push(cx, topLv.y, 0);
    this.norm.push(0, 1, 0);
    this.uv.push(0.5, vDeck);
    const pBase = this.vertexCount();
    for (let i = 0; i < perimeter.length; i++) {
      this.pos.push(perimeter[i][0], topLv.y, perimeter[i][1]);
      this.norm.push(0, 1, 0);
      this.uv.push(0.15 + 0.7 * (i / perimeter.length), vDeck);
    }
    for (let i = 0; i < perimeter.length; i++) {
      const next = (i + 1) % perimeter.length;
      this.idx.push(centerIdx, pBase + next, pBase + i);
    }
  }

  /**
   * Adds a smooth aerodynamic revolved/elliptical profile (funnel casing, mast, radar radome, thruster, crane boom).
   */
  addEllipticalTube({
    cx, cz, y0, y1, rx0, rz0, rx1, rz1, rakeX = 0, segs = 14,
    u0 = 0.08, u1 = 0.45, v0 = 0.94, v1 = 0.99,
  }) {
    const rings = [];
    const steps = 3;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const y = y0 + (y1 - y0) * t;
      const rx = rx0 + (rx1 - rx0) * t;
      const rz = rz0 + (rz1 - rz0) * t;
      const xShift = cx + rakeX * t;
      const ring = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        ring.push({
          x: xShift + Math.cos(a) * rx,
          y,
          z: cz + Math.sin(a) * rz,
          u: u0 + (u1 - u0) * (i / segs),
          v: v0 + (v1 - v0) * t,
        });
      }
      rings.push(ring);
    }
    this.addLoft(rings, true, true);
  }

  /**
   * Adds a streamlined crane jib or radar yardarm between two 3D points.
   */
  addStrut(p0, p1, radius0, radius1, segs = 8, uVal = 0.85, vVal = 0.96) {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return;
    const tx = dx / len, ty = dy / len, tz = dz / len;
    // Pick orthogonal frame
    const up = Math.abs(ty) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let nx = up[1] * tz - up[2] * ty;
    let ny = up[2] * tx - up[0] * tz;
    let nz = up[0] * ty - up[1] * tx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const bx = ty * nz - tz * ny;
    const by = tz * nx - tx * nz;
    const bz = tx * ny - ty * nx;

    const ring0 = [];
    const ring1 = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      ring0.push({
        x: p0[0] + (nx * ca + bx * sa) * radius0,
        y: p0[1] + (ny * ca + by * sa) * radius0,
        z: p0[2] + (nz * ca + bz * sa) * radius0,
        u: uVal, v: vVal,
      });
      ring1.push({
        x: p1[0] + (nx * ca + bx * sa) * radius1,
        y: p1[1] + (ny * ca + by * sa) * radius1,
        z: p1[2] + (nz * ca + bz * sa) * radius1,
        u: uVal, v: vVal,
      });
    }
    this.addLoft([ring0, ring1], true, true);
  }

  /**
   * Computes smooth area-weighted vertex normals across the whole mesh.
   */
  computeNormals() {
    const n = new Float32Array(this.pos.length);
    for (let i = 0; i < this.idx.length; i += 3) {
      const ia = this.idx[i] * 3;
      const ib = this.idx[i + 1] * 3;
      const ic = this.idx[i + 2] * 3;
      const ax = this.pos[ia], ay = this.pos[ia + 1], az = this.pos[ia + 2];
      const bx = this.pos[ib], by = this.pos[ib + 1], bz = this.pos[ib + 2];
      const cx = this.pos[ic], cy = this.pos[ic + 1], cz = this.pos[ic + 2];
      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      const fx = e1y * e2z - e1z * e2y;
      const fy = e1z * e2x - e1x * e2z;
      const fz = e1x * e2y - e1y * e2x;
      n[ia] += fx; n[ia + 1] += fy; n[ia + 2] += fz;
      n[ib] += fx; n[ib + 1] += fy; n[ib + 2] += fz;
      n[ic] += fx; n[ic + 1] += fy; n[ic + 2] += fz;
    }
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    }
    this.norm = Array.from(n);
  }
}

// ---------------------------------------------------------------------------
// Naval Hull Lofting (True Waterline y=0, Keel y=-draft, Bulbous Bow, Bilge)
// ---------------------------------------------------------------------------
function buildMonohull(mb, { loa, beam, draft, freeboard, fullness = 0.72, bowFlare = 1.18, stations = 28, girthSegs = 14, zOffset = 0, halfBeamScale = 1.0 }) {
  const halfL = loa * 0.5;
  const halfB = beam * 0.5 * halfBeamScale;
  const rings = [];

  for (let si = 0; si <= stations; si++) {
    const s = si / stations; // 0 = stern (-halfL), 1 = bow (+halfL)
    const xBase = -halfL + s * loa;

    // Longitudinal beam envelope (smooth naval waterlines: full parallel midbody, transom stern, fine bow)
    let bFactor;
    if (s < 0.18) {
      const t = s / 0.18;
      bFactor = 0.58 + 0.42 * Math.sin(t * Math.PI * 0.5);
    } else if (s > 0.72) {
      const t = (1 - s) / 0.28;
      bFactor = Math.pow(Math.max(0.015, t), 1.0 - fullness * 0.45);
    } else {
      bFactor = 1.0;
    }

    // Sheer curve (graceful rise toward bow forecastle & slight stern sheer)
    const sheer = freeboard * (s > 0.75 ? 0.28 * Math.pow((s - 0.75) / 0.25, 1.6) : s < 0.15 ? 0.08 * Math.pow((0.15 - s) / 0.15, 1.5) : 0);
    const deckY = freeboard + sheer;

    // Keel rise at stern (skeg cut-up) & bow bulbous stem
    let keelY = -draft;
    if (s < 0.12) {
      keelY = -draft * (0.48 + 0.52 * (s / 0.12));
    } else if (s > 0.92) {
      // Bulbous bow protrusion below waterline
      keelY = -draft * (1.0 - 0.65 * Math.pow((s - 0.92) / 0.08, 1.8));
    }

    const ring = [];
    // Cross-section from starboard deck -> starboard bilge -> keel -> port bilge -> port deck
    // Total points = girthSegs * 2 + 1
    for (let gi = -girthSegs; gi <= girthSegs; gi++) {
      const side = gi >= 0 ? 1 : -1;
      const g = Math.abs(gi) / girthSegs; // 0 = keel, 1 = gunwale deck edge

      let y, halfW;
      if (g < 0.55) {
        // Underwater hull (keel to waterline/bilge turn)
        const u = g / 0.55;
        const bilgePow = 0.35 + (1 - fullness) * 0.45;
        halfW = halfB * bFactor * Math.pow(Math.sin(u * Math.PI * 0.5), bilgePow);
        y = keelY + (0 - keelY) * Math.pow(u, 1.15);
      } else {
        // Above-water topsides (waterline y=0 to gunwale deckY) with bow flare
        const u = (g - 0.55) / 0.45;
        const flare = s > 0.68 ? 1.0 + (bowFlare - 1.0) * ((s - 0.68) / 0.32) * u : 1.0;
        halfW = halfB * bFactor * flare;
        y = deckY * u;
      }

      // Bulbous bow forward sweep
      let x = xBase;
      if (s > 0.88 && y < 0.25 && y > -draft * 0.92) {
        const bulbProfile = Math.sin(((y + draft * 0.92) / (draft * 0.92 + 0.25)) * Math.PI);
        x += loa * 0.032 * ((s - 0.88) / 0.12) * Math.max(0, bulbProfile);
      } else if (s > 0.85 && y >= 0.25) {
        // Raked stem above waterline
        x += (y / Math.max(1, deckY)) * loa * 0.035 * ((s - 0.85) / 0.15);
      }

      // Map Y strictly into PBR Atlas V coordinates so Plimsoll & waterline sit EXACTLY at y = 0!
      // y = -draft -> v = 0.02 (antifouling red)
      // y = 0.00   -> v = 0.33 (boot-top & Plimsoll mark centerline!)
      // y = deckY  -> v = 0.63 (topside gunwale)
      let vTex;
      if (y <= 0) {
        const frac = Math.max(0, Math.min(1, (y + draft) / Math.max(0.5, draft)));
        vTex = 0.02 + frac * 0.305; // 0.02 .. 0.325
      } else {
        const frac = Math.max(0, Math.min(1, y / Math.max(0.5, deckY)));
        vTex = 0.335 + frac * 0.295; // 0.335 .. 0.63
      }

      ring.push({
        x,
        y,
        z: zOffset + side * halfW,
        u: 0.04 + s * 0.92,
        v: vTex,
      });
    }
    rings.push(ring);
  }

  mb.addLoft(rings, false, true);

  // Main Weather Deck closing surface (crisp non-skid deck UV band v=0.89)
  const deckRings = rings.map((r) => {
    const stbd = r[r.length - 1];
    const port = r[0];
    return [
      { x: port.x, y: port.y, z: port.z, u: port.u, v: 0.87 },
      { x: (port.x + stbd.x) * 0.5, y: (port.y + stbd.y) * 0.5 + 0.14, z: zOffset, u: port.u, v: 0.90 },
      { x: stbd.x, y: stbd.y, z: stbd.z, u: stbd.u, v: 0.87 },
    ];
  });
  mb.addLoft(deckRings, false, false);

  // Underwater Rudder Blade & Propeller Bossing (visible below waterline in dry-dock & clear water refraction)
  if (stations >= 20) {
    const rX = -halfL * 0.89;
    mb.addNavalTier({
      xMin: rX - loa * 0.022,
      xMax: rX + loa * 0.018,
      zHalfBottom: Math.max(0.18, beam * 0.015),
      zHalfTop: Math.max(0.22, beam * 0.018),
      yBot: -draft * 0.92,
      yTop: -draft * 0.28,
      chamfer: 0.12,
      vSide0: 0.06,
      vSide1: 0.14,
      vDeck: 0.10,
    });
    // Shaft bossing
    mb.addStrut(
      [-halfL * 0.72, -draft * 0.62, zOffset],
      [-halfL * 0.85, -draft * 0.62, zOffset],
      Math.max(0.28, draft * 0.09),
      Math.max(0.34, draft * 0.11),
      10,
      0.86,
      0.96
    );
  }
}

// ---------------------------------------------------------------------------
// Class-Specific Full Naval Vessel Generators (LOD0 + LOD1)
// ---------------------------------------------------------------------------
const VESSEL_SPECS = [
  {
    vesselClassId: 0,
    classKey: 'ropax',
    label: 'Mediterranean Ro-Pax Ferry',
    loa: 145, beam: 23.0, draft: 5.6, freeboard: 6.4,
    maxTriBudget: 25000,
    buildLod0(mb) {
      buildMonohull(mb, { loa: 145, beam: 23.0, draft: 5.6, freeboard: 6.4, fullness: 0.74, bowFlare: 1.15, stations: 32, girthSegs: 14 });
      // Deck 1-3 main passenger & vehicle superstructure
      mb.addNavalTier({ xMin: -61, xMax: 44, zHalfBottom: 11.0, zHalfTop: 10.6, yBot: 6.4, yTop: 12.2, bowRake: 4.5, sternRake: 1.5, chamfer: 1.4 });
      // Deck 4 promenade deckhouse with panoramic windows
      mb.addNavalTier({ xMin: -48, xMax: 37, zHalfBottom: 10.1, zHalfTop: 9.6, yBot: 12.2, yTop: 16.4, bowRake: 3.5, sternRake: 2.0, chamfer: 1.3 });
      // Navigation Bridge deck + cantilevered bridge wings extending slightly past beam
      mb.addNavalTier({ xMin: 16, xMax: 35, zHalfBottom: 11.8, zHalfTop: 11.5, yBot: 16.4, yTop: 19.6, bowRake: 2.2, sternRake: 0.8, chamfer: 0.9 });
      // Aft Sun Deck lounge
      mb.addNavalTier({ xMin: -40, xMax: 14, zHalfBottom: 8.6, zHalfTop: 8.2, yBot: 16.4, yTop: 19.0, bowRake: 1.0, sternRake: 2.5, chamfer: 1.1 });
      // Twin aerodynamic corporate funnels
      mb.addEllipticalTube({ cx: -14, cz: 4.2, y0: 18.8, y1: 26.2, rx0: 4.8, rz0: 2.1, rx1: 3.2, rz1: 1.5, rakeX: -2.4, segs: 16, u0: 0.05, u1: 0.45, v0: 0.95, v1: 0.98 });
      mb.addEllipticalTube({ cx: -14, cz: -4.2, y0: 18.8, y1: 26.2, rx0: 4.8, rz0: 2.1, rx1: 3.2, rz1: 1.5, rakeX: -2.4, segs: 16, u0: 0.05, u1: 0.45, v0: 0.95, v1: 0.98 });
      // Radar & comms mast above bridge
      mb.addEllipticalTube({ cx: 24, cz: 0, y0: 19.5, y1: 30.5, rx0: 1.3, rz0: 0.9, rx1: 0.35, rz1: 0.35, rakeX: -1.8, segs: 10, u0: 0.78, u1: 0.95, v0: 0.95, v1: 0.98 });
      mb.addStrut([22.8, 27.0, -4.2], [22.8, 27.0, 4.2], 0.16, 0.16, 8);
      mb.addStrut([23.0, 29.8, -1.6], [23.0, 29.8, 1.6], 0.18, 0.18, 8);
      // 4 SOLAS rescue lifeboats tucked along promenade port & starboard
      for (const side of [-1, 1]) {
        for (const lx of [-28, -8]) {
          mb.addEllipticalTube({ cx: lx, cz: side * 9.8, y0: 12.6, y1: 14.2, rx0: 4.2, rz0: 1.1, rx1: 3.6, rz1: 0.85, segs: 12, u0: 0.54, u1: 0.72, v0: 0.95, v1: 0.98 });
        }
      }
      // Stern Ro-Ro folding vehicle ramp (folded at stern transom)
      mb.addNavalTier({ xMin: -72.8, xMax: -70.6, zHalfBottom: 7.4, zHalfTop: 7.2, yBot: 3.2, yTop: 9.8, chamfer: 0.35, vSide0: 0.86, vSide1: 0.92, vDeck: 0.90 });
    },
    buildLod1(mb) {
      buildMonohull(mb, { loa: 145, beam: 23.0, draft: 5.6, freeboard: 6.4, fullness: 0.74, stations: 10, girthSegs: 5 });
      mb.addNavalTier({ xMin: -56, xMax: 40, zHalfBottom: 10.6, zHalfTop: 9.6, yBot: 6.4, yTop: 17.8, bowRake: 5.5, sternRake: 2.0, chamfer: 1.2 });
      mb.addEllipticalTube({ cx: -14, cz: 0, y0: 17.8, y1: 25.0, rx0: 4.4, rz0: 3.8, rx1: 3.0, rz1: 2.6, rakeX: -2.0, segs: 8, u0: 0.05, u1: 0.45, v0: 0.95, v1: 0.98 });
    },
  },
  {
    vesselClassId: 1,
    classKey: 'hsc_catamaran',
    label: 'High-Speed Wave-Piercing Catamaran',
    loa: 72, beam: 17.5, draft: 2.4, freeboard: 3.6,
    maxTriBudget: 25000,
    buildLod0(mb) {
      // Twin slender wave-piercing demi-hulls
      buildMonohull(mb, { loa: 72, beam: 5.2, draft: 2.4, freeboard: 3.6, fullness: 0.55, bowFlare: 1.05, stations: 28, girthSegs: 12, zOffset: 6.1 });
      buildMonohull(mb, { loa: 72, beam: 5.2, draft: 2.4, freeboard: 3.6, fullness: 0.55, bowFlare: 1.05, stations: 28, girthSegs: 12, zOffset: -6.1 });
      // Wet-deck cross-structure bridging twin hulls
      mb.addNavalTier({ xMin: -33, xMax: 25, zHalfBottom: 8.6, zHalfTop: 8.4, yBot: 2.3, yTop: 4.4, bowRake: 4.2, sternRake: 0.5, chamfer: 1.2, vSide0: 0.42, vSide1: 0.58, vDeck: 0.88 });
      // Aerodynamic curved passenger salon
      mb.addNavalTier({ xMin: -28, xMax: 20, zHalfBottom: 8.0, zHalfTop: 7.1, yBot: 4.4, yTop: 8.4, bowRake: 5.5, sternRake: 1.8, chamfer: 1.6 });
      // Upper sky-lounge & raked panoramic cockpit bridge
      mb.addNavalTier({ xMin: -12, xMax: 16, zHalfBottom: 6.2, zHalfTop: 5.0, yBot: 8.4, yTop: 11.4, bowRake: 3.8, sternRake: 2.2, chamfer: 1.3 });
      // Aerodynamic radar wing & mast
      mb.addEllipticalTube({ cx: 2, cz: 0, y0: 11.3, y1: 16.5, rx0: 1.4, rz0: 0.6, rx1: 0.5, rz1: 0.35, rakeX: -2.2, segs: 12, u0: 0.78, u1: 0.96, v0: 0.95, v1: 0.98 });
      mb.addStrut([0.5, 14.8, -3.4], [0.5, 14.8, 3.4], 0.14, 0.14, 8);
    },
    buildLod1(mb) {
      buildMonohull(mb, { loa: 72, beam: 5.2, draft: 2.4, freeboard: 3.6, fullness: 0.55, stations: 9, girthSegs: 4, zOffset: 6.1 });
      buildMonohull(mb, { loa: 72, beam: 5.2, draft: 2.4, freeboard: 3.6, fullness: 0.55, stations: 9, girthSegs: 4, zOffset: -6.1 });
      mb.addNavalTier({ xMin: -30, xMax: 20, zHalfBottom: 8.4, zHalfTop: 6.4, yBot: 2.8, yTop: 10.6, bowRake: 6.5, sternRake: 1.5, chamfer: 1.4 });
    },
  },
  {
    vesselClassId: 2,
    classKey: 'cargo_general',
    label: 'General Cargo Coaster',
    loa: 118, beam: 18.2, draft: 6.8, freeboard: 4.8,
    maxTriBudget: 15000,
    buildLod0(mb) {
      buildMonohull(mb, { loa: 118, beam: 18.2, draft: 6.8, freeboard: 4.8, fullness: 0.78, bowFlare: 1.16, stations: 26, girthSegs: 12 });
      // Raised forecastle breakwater
      mb.addNavalTier({ xMin: 42, xMax: 56, zHalfBottom: 7.4, zHalfTop: 6.2, yBot: 4.8, yTop: 7.1, bowRake: 3.2, chamfer: 1.2, vSide0: 0.42, vSide1: 0.58, vDeck: 0.88 });
      // 3 Cargo Hold Hatch Coamings
      for (const hx of [-18, 4, 26]) {
        mb.addNavalTier({ xMin: hx - 8.5, xMax: hx + 8.5, zHalfBottom: 6.8, zHalfTop: 6.6, yBot: 4.8, yTop: 7.2, chamfer: 0.45, vSide0: 0.86, vSide1: 0.91, vDeck: 0.89 });
      }
      // 2 Slewing Deck Cranes with Luffing Jibs (port side)
      for (const cx of [-7, 15]) {
        mb.addEllipticalTube({ cx, cz: -7.4, y0: 4.8, y1: 14.2, rx0: 1.35, rz0: 1.35, rx1: 1.1, rz1: 1.1, segs: 12, u0: 0.05, u1: 0.45, v0: 0.95, v1: 0.98 });
        mb.addStrut([cx, 13.6, -7.4], [cx + 14.5, 19.4, -3.2], 0.42, 0.24, 8, 0.25, 0.96);
      }
      // Aft 5-tier Bridge & Accommodation Block
      mb.addNavalTier({ xMin: -51, xMax: -33, zHalfBottom: 7.6, zHalfTop: 7.2, yBot: 4.8, yTop: 15.8, bowRake: 1.4, sternRake: 1.0, chamfer: 0.8 });
      mb.addNavalTier({ xMin: -44, xMax: -34, zHalfBottom: 9.6, zHalfTop: 9.4, yBot: 15.8, yTop: 18.4, bowRake: 0.8, chamfer: 0.5 });
      // Funnel & Radar Mast
      mb.addEllipticalTube({ cx: -48, cz: 0, y0: 15.6, y1: 22.8, rx0: 2.6, rz0: 1.7, rx1: 1.9, rz1: 1.2, rakeX: -1.1, segs: 14, u0: 0.05, u1: 0.45, v0: 0.95, v1: 0.98 });
      mb.addEllipticalTube({ cx: -38, cz: 0, y0: 18.4, y1: 27.0, rx0: 0.65, rz0: 0.65, rx1: 0.2, rz1: 0.2, rakeX: -0.9, segs: 8, u0: 0.78, u1: 0.95, v0: 0.95, v1: 0.98 });
    },
    buildLod1(mb) {
      buildMonohull(mb, { loa: 118, beam: 18.2, draft: 6.8, freeboard: 4.8, fullness: 0.78, stations: 10, girthSegs: 5 });
      mb.addNavalTier({ xMin: -51, xMax: -33, zHalfBottom: 7.8, zHalfTop: 7.4, yBot: 4.8, yTop: 18.2, bowRake: 1.2, chamfer: 0.6 });
    },
  },
  {
    vesselClassId: 3,
    classKey: 'tanker',
    label: 'IMO II Product / Chemical Tanker',
    loa: 158, beam: 26.0, draft: 9.2, freeboard: 5.4,
    maxTriBudget: 15000,
    buildLod0(mb) {
      buildMonohull(mb, { loa: 158, beam: 26.0, draft: 9.2, freeboard: 5.4, fullness: 0.84, bowFlare: 1.12, stations: 26, girthSegs: 12 });
      // Continuous Deck Cargo Pipe-Rack & Catwalk
      mb.addNavalTier({ xMin: -44, xMax: 58, zHalfBottom: 2.6, zHalfTop: 2.4, yBot: 5.4, yTop: 7.1, chamfer: 0.3, vSide0: 0.86, vSide1: 0.92, vDeck: 0.90 });
      // Midship Transverse Cargo Manifold & Hose Crane
      mb.addNavalTier({ xMin: -4, xMax: 10, zHalfBottom: 11.4, zHalfTop: 11.2, yBot: 5.4, yTop: 7.8, chamfer: 0.35, vSide0: 0.88, vSide1: 0.93, vDeck: 0.91 });
      mb.addEllipticalTube({ cx: 3, cz: 0, y0: 7.6, y1: 15.8, rx0: 1.2, rz0: 1.2, rx1: 0.9, rz1: 0.9, segs: 10, u0: 0.78, u1: 0.95, v0: 0.95, v1: 0.98 });
      mb.addStrut([3, 15.2, 0], [3, 19.6, 11.2], 0.38, 0.22, 8);
      // Aft Bridge Accommodation Tower + Wing Bridge
      mb.addNavalTier({ xMin: -70, xMax: -46, zHalfBottom: 10.6, zHalfTop: 9.8, yBot: 5.4, yTop: 20.2, bowRake: 2.2, sternRake: 1.4, chamfer: 0.9 });
      mb.addNavalTier({ xMin: -58, xMax: -47, zHalfBottom: 13.4, zHalfTop: 13.0, yBot: 20.2, yTop: 23.0, bowRake: 1.0, chamfer: 0.6 });
      // Funnel + Free-fall Lifeboat Aft + Mast
      mb.addEllipticalTube({ cx: -67, cz: 0, y0: 19.6, y1: 28.4, rx0: 3.4, rz0: 2.2, rx1: 2.4, rz1: 1.6, rakeX: -1.4, segs: 14, u0: 0.05, u1: 0.45, v0: 0.95, v1: 0.98 });
      mb.addEllipticalTube({ cx: -52, cz: 0, y0: 23.0, y1: 32.5, rx0: 0.75, rz0: 0.75, rx1: 0.24, rz1: 0.24, rakeX: -1.2, segs: 8, u0: 0.78, u1: 0.95, v0: 0.95, v1: 0.98 });
      mb.addStrut([-71, 10.8, 0], [-77.5, 6.4, 0], 1.15, 0.85, 8, 0.62, 0.96);
    },
    buildLod1(mb) {
      buildMonohull(mb, { loa: 158, beam: 26.0, draft: 9.2, freeboard: 5.4, fullness: 0.84, stations: 10, girthSegs: 5 });
      mb.addNavalTier({ xMin: -70, xMax: -46, zHalfBottom: 10.6, zHalfTop: 9.6, yBot: 5.4, yTop: 22.8, bowRake: 2.0, chamfer: 0.8 });
    },
  },
  {
    vesselClassId: 4,
    classKey: 'container',
    label: 'Mediterranean Container Feeder',
    loa: 168, beam: 25.4, draft: 8.8, freeboard: 6.2,
    maxTriBudget: 15000,
    buildLod0(mb) {
      buildMonohull(mb, { loa: 168, beam: 25.4, draft: 8.8, freeboard: 6.2, fullness: 0.68, bowFlare: 1.24, stations: 26, girthSegs: 12 });
      // Forecastle breakwater
      mb.addNavalTier({ xMin: 60, xMax: 78, zHalfBottom: 8.8, zHalfTop: 7.4, yBot: 6.2, yTop: 9.6, bowRake: 4.5, chamfer: 1.2, vSide0: 0.42, vSide1: 0.58, vDeck: 0.88 });
      // 5 Cellular Container Bays (stepped architectural heights for bridge line-of-sight SOLAS V/22)
      const bays = [
        { x: 44, h: 10.2, w: 9.6, v0: 0.44, v1: 0.56 },
        { x: 24, h: 12.8, w: 11.4, v0: 0.86, v1: 0.91 },
        { x: 4, h: 14.2, w: 11.8, v0: 0.46, v1: 0.58 },
        { x: -16, h: 14.2, w: 11.8, v0: 0.88, v1: 0.93 },
        { x: -36, h: 12.6, w: 11.2, v0: 0.44, v1: 0.56 },
      ];
      for (const b of bays) {
        mb.addNavalTier({ xMin: b.x - 8.2, xMax: b.x + 8.2, zHalfBottom: b.w, zHalfTop: b.w, yBot: 6.2, yTop: 6.2 + b.h, chamfer: 0.25, vSide0: b.v0, vSide1: b.v1, vDeck: 0.89 });
      }
      // Aft Narrow High-Clearance Accommodation & Bridge Tower
      mb.addNavalTier({ xMin: -68, xMax: -52, zHalfBottom: 11.2, zHalfTop: 10.6, yBot: 6.2, yTop: 25.4, bowRake: 0.8, sternRake: 0.8, chamfer: 0.7 });
      mb.addNavalTier({ xMin: -62, xMax: -52, zHalfBottom: 13.4, zHalfTop: 13.2, yBot: 25.4, yTop: 28.4, bowRake: 0.6, chamfer: 0.5 });
      mb.addEllipticalTube({ cx: -66, cz: 4.2, y0: 25.0, y1: 32.8, rx0: 2.8, rz0: 1.9, rx1: 2.1, rz1: 1.5, rakeX: -0.9, segs: 12, u0: 0.05, u1: 0.45, v0: 0.95, v1: 0.98 });
      mb.addEllipticalTube({ cx: -56, cz: 0, y0: 28.4, y1: 36.8, rx0: 0.7, rz0: 0.7, rx1: 0.22, rz1: 0.22, rakeX: -0.8, segs: 8, u0: 0.78, u1: 0.95, v0: 0.95, v1: 0.98 });
    },
    buildLod1(mb) {
      buildMonohull(mb, { loa: 168, beam: 25.4, draft: 8.8, freeboard: 6.2, fullness: 0.68, stations: 10, girthSegs: 5 });
      mb.addNavalTier({ xMin: -44, xMax: 52, zHalfBottom: 11.4, zHalfTop: 11.2, yBot: 6.2, yTop: 19.2, bowRake: 3.0, chamfer: 0.5, vSide0: 0.44, vSide1: 0.56, vDeck: 0.89 });
      mb.addNavalTier({ xMin: -68, xMax: -52, zHalfBottom: 11.4, zHalfTop: 10.8, yBot: 6.2, yTop: 28.0, chamfer: 0.6 });
    },
  },
  {
    vesselClassId: 5,
    classKey: 'offshore_tug',
    label: 'Harbor Escort & ASD Tug',
    loa: 34, beam: 11.4, draft: 4.6, freeboard: 2.6,
    maxTriBudget: 15000,
    buildLod0(mb) {
      buildMonohull(mb, { loa: 34, beam: 11.4, draft: 4.6, freeboard: 2.6, fullness: 0.72, bowFlare: 1.22, stations: 24, girthSegs: 12 });
      // Molded rubber bow push fender collar
      mb.addNavalTier({ xMin: 12.5, xMax: 17.6, zHalfBottom: 4.6, zHalfTop: 4.8, yBot: 1.4, yTop: 3.3, bowRake: 0.4, chamfer: 1.6, vSide0: 0.31, vSide1: 0.35, vDeck: 0.33 });
      // Main Deckhouse
      mb.addNavalTier({ xMin: -5.5, xMax: 8.5, zHalfBottom: 4.4, zHalfTop: 4.1, yBot: 2.6, yTop: 5.8, bowRake: 1.2, sternRake: 0.8, chamfer: 1.1 });
      // 360° Panoramic Escort Wheelhouse
      mb.addNavalTier({ xMin: -3.2, xMax: 6.4, zHalfBottom: 3.6, zHalfTop: 3.2, yBot: 5.8, yTop: 8.6, bowRake: 1.0, sternRake: 0.8, chamfer: 1.0 });
      // Twin Exhaust Stacks & Firefighting Mast
      mb.addEllipticalTube({ cx: -5.2, cz: 2.1, y0: 5.6, y1: 10.4, rx0: 0.72, rz0: 0.55, rx1: 0.52, rz1: 0.42, rakeX: -0.6, segs: 10, u0: 0.05, u1: 0.45, v0: 0.95, v1: 0.98 });
      mb.addEllipticalTube({ cx: -5.2, cz: -2.1, y0: 5.6, y1: 10.4, rx0: 0.72, rz0: 0.55, rx1: 0.52, rz1: 0.42, rakeX: -0.6, segs: 10, u0: 0.05, u1: 0.45, v0: 0.95, v1: 0.98 });
      mb.addEllipticalTube({ cx: 1.2, cz: 0, y0: 8.6, y1: 14.8, rx0: 0.42, rz0: 0.42, rx1: 0.16, rz1: 0.16, rakeX: -0.7, segs: 8, u0: 0.78, u1: 0.95, v0: 0.95, v1: 0.98 });
      mb.addStrut([0.8, 12.6, -2.2], [0.8, 12.6, 2.2], 0.1, 0.1, 8);
      // Aft Towing Winch drum
      mb.addStrut([-9.8, 3.6, -2.2], [-9.8, 3.6, 2.2], 0.95, 0.95, 10, 0.82, 0.96);
    },
    buildLod1(mb) {
      buildMonohull(mb, { loa: 34, beam: 11.4, draft: 4.6, freeboard: 2.6, fullness: 0.72, stations: 9, girthSegs: 4 });
      mb.addNavalTier({ xMin: -5.5, xMax: 8.0, zHalfBottom: 4.2, zHalfTop: 3.2, yBot: 2.6, yTop: 8.6, bowRake: 1.6, chamfer: 0.9 });
    },
  },
];

function buildContactAoQuad(loa, beam) {
  const hx = loa * 0.56;
  const hz = beam * 0.68;
  return {
    positions: new Float32Array([-hx, 0.03, -hz, hx, 0.03, -hz, hx, 0.03, hz, -hx, 0.03, hz]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint16Array([0, 2, 1, 0, 3, 2]),
  };
}

function addBuilderToMesh(doc, buffer, mesh, mb, material, name) {
  mb.computeNormals();
  const posAcc = doc.createAccessor(`${name}_pos`).setType('VEC3').setArray(new Float32Array(mb.pos)).setBuffer(buffer);
  const normAcc = doc.createAccessor(`${name}_norm`).setType('VEC3').setArray(new Float32Array(mb.norm)).setBuffer(buffer);
  const uvAcc = doc.createAccessor(`${name}_uv`).setType('VEC2').setArray(new Float32Array(mb.uv)).setBuffer(buffer);
  const idxArr = mb.vertexCount() > 65535 ? new Uint32Array(mb.idx) : new Uint16Array(mb.idx);
  const idxAcc = doc.createAccessor(`${name}_idx`).setType('SCALAR').setArray(idxArr).setBuffer(buffer);
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', posAcc)
    .setAttribute('NORMAL', normAcc)
    .setAttribute('TEXCOORD_0', uvAcc)
    .setIndices(idxAcc)
    .setMaterial(material);
  mesh.addPrimitive(prim);
}

async function main() {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);

  const normalKtx2 = fs.readFileSync(path.join(TEX_DIR, 'shared_vessel_normal.ktx2'));
  const mrAoKtx2 = fs.readFileSync(path.join(TEX_DIR, 'shared_vessel_mr_ao.ktx2'));
  const contactAoKtx2 = fs.readFileSync(path.join(TEX_DIR, 'shared_contact_ao.ktx2'));

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
    });

  const manifest = {
    schema: 'CAELUS_NEON_GLB_MANIFEST_V1',
    generatedAtUtc: '2026-12-02T00:00:00.000Z',
    compression: {
      geometry: 'EXT_meshopt_compression',
      textures: 'KHR_texture_basisu (UASTC + Zstd)',
      maxTextureResolution: 512,
    },
    assets: [],
  };

  for (const spec of VESSEL_SPECS) {
    const doc = new Document();
    doc.createExtension(KHRTextureBasisu).setRequired(true);
    const buffer = doc.createBuffer('main');

    const albedoKtx2 = fs.readFileSync(path.join(TEX_DIR, `${spec.classKey}_albedo.ktx2`));

    const baseColorTex = doc.createTexture(`${spec.classKey}_albedo`)
      .setImage(albedoKtx2)
      .setMimeType('image/ktx2');
    const normalTex = doc.createTexture('vessel_normal')
      .setImage(normalKtx2)
      .setMimeType('image/ktx2');
    const mrAoTex = doc.createTexture('vessel_mr_ao')
      .setImage(mrAoKtx2)
      .setMimeType('image/ktx2');
    const aoPlaneTex = doc.createTexture('contact_ao')
      .setImage(contactAoKtx2)
      .setMimeType('image/ktx2');

    // Corporate Daylight PBR Material
    const hullMat = doc.createMaterial(`${spec.classKey}_pbr`)
      .setBaseColorTexture(baseColorTex)
      .setNormalTexture(normalTex)
      .setNormalScale(0.65)
      .setMetallicRoughnessTexture(mrAoTex)
      .setOcclusionTexture(mrAoTex)
      .setOcclusionStrength(0.75)
      .setMetallicFactor(1.0)
      .setRoughnessFactor(1.0);

    const aoMat = doc.createMaterial('contact_ao_mat')
      .setBaseColorTexture(aoPlaneTex)
      .setAlphaMode('BLEND')
      .setRoughnessFactor(1.0)
      .setMetallicFactor(0.0)
      .setDoubleSided(true);

    // Build LOD0 & LOD1
    const mb0 = new MeshBuilder();
    spec.buildLod0(mb0);
    const mb1 = new MeshBuilder();
    spec.buildLod1(mb1);

    if (mb0.triangleCount() > spec.maxTriBudget) {
      throw new Error(`${spec.classKey} LOD0 tris ${mb0.triangleCount()} exceeds budget ${spec.maxTriBudget}`);
    }

    const lod0Mesh = doc.createMesh('LOD0_Mesh');
    addBuilderToMesh(doc, buffer, lod0Mesh, mb0, hullMat, `${spec.classKey}_lod0`);

    const lod1Mesh = doc.createMesh('LOD1_Mesh');
    addBuilderToMesh(doc, buffer, lod1Mesh, mb1, hullMat, `${spec.classKey}_lod1`);

    const aoQuad = buildContactAoQuad(spec.loa, spec.beam);
    const aoMesh = doc.createMesh('ContactAO_Mesh');
    aoMesh.addPrimitive(
      doc.createPrimitive()
        .setAttribute('POSITION', doc.createAccessor('ao_pos').setType('VEC3').setArray(aoQuad.positions).setBuffer(buffer))
        .setAttribute('NORMAL', doc.createAccessor('ao_norm').setType('VEC3').setArray(aoQuad.normals).setBuffer(buffer))
        .setAttribute('TEXCOORD_0', doc.createAccessor('ao_uv').setType('VEC2').setArray(aoQuad.uvs).setBuffer(buffer))
        .setIndices(doc.createAccessor('ao_idx').setType('SCALAR').setArray(aoQuad.indices).setBuffer(buffer))
        .setMaterial(aoMat)
    );

    const rootNode = doc.createNode(`CAELUS_${spec.classKey.toUpperCase()}`);
    rootNode.setExtras({
      vesselClassId: spec.vesselClassId,
      classKey: spec.classKey,
      loaMeters: spec.loa,
      beamMeters: spec.beam,
      draftMeters: spec.draft,
      waterlineY: 0,
    });
    rootNode.addChild(doc.createNode('LOD0').setMesh(lod0Mesh));
    rootNode.addChild(doc.createNode('LOD1').setMesh(lod1Mesh));
    rootNode.addChild(doc.createNode('ContactAO').setMesh(aoMesh));
    doc.createScene('Scene').addChild(rootNode);

    // Quantize & compress geometry with EXT_meshopt_compression
    await doc.transform(
      weld({ tolerance: 0.0005 }),
      quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 })
    );
    doc.createExtension(EXTMeshoptCompression)
      .setRequired(true)
      .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });

    const glbBytes = await io.writeBinary(doc);
    const outName = `${spec.classKey}.glb`;
    const outPath = path.join(GLB_DIR, outName);
    fs.writeFileSync(outPath, glbBytes);

    const sha256 = crypto.createHash('sha256').update(glbBytes).digest('hex');
    manifest.assets.push({
      vesselClassId: spec.vesselClassId,
      classKey: spec.classKey,
      label: spec.label,
      file: `/assets/glb/${outName}`,
      bytes: glbBytes.byteLength,
      sha256,
      glbAssetHash16: sha256.slice(0, 32), // 16 bytes hex for Arrow fixed_size_binary(16)
      loaMeters: spec.loa,
      beamMeters: spec.beam,
      draftMeters: spec.draft,
      waterlineY: 0,
      lod0Triangles: mb0.triangleCount(),
      lod1Triangles: mb1.triangleCount(),
      maxTriBudget: spec.maxTriBudget,
      extensions: ['EXT_meshopt_compression', 'KHR_mesh_quantization', 'KHR_texture_basisu'],
    });
  }

  fs.writeFileSync(path.join(GLB_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify(manifest, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
