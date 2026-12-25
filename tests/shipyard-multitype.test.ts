// @vitest-environment node
import { NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { buildShip, type BuildResult, type ShipModel } from '../src/naval/shipyard';
import { shipToGlb, type EncodeImage } from '../src/naval/shipyard/glb';
import { SOURCE, SURFACE, VERTEX_STRIDE } from '../src/naval/shipyard/mesh';
import { KIND_RULES, PROOF_TOLERANCE } from '../src/naval/shipyard/rules';
import type { ExtraViewInput, PhotoPixels, ShipParticulars, ShipyardInput, Waterline } from '../src/naval/shipyard/types';

const encode: EncodeImage = async ({ width, height, rgba }, solid) => {
  const raw = sharp(Buffer.from(rgba), { raw: { width, height, channels: 4 } });
  return solid
    ? { bytes: new Uint8Array(await raw.removeAlpha().jpeg({ quality: 92 }).toBuffer()), mimeType: 'image/jpeg' }
    : { bytes: new Uint8Array(await raw.png().toBuffer()), mimeType: 'image/png' };
};

interface RectBlock {
  /** Normalized along hull [0 = bow, 1 = stern]. */
  readonly u0: number;
  readonly u1: number;
  /** Height above waterline in metres. */
  readonly y0M: number;
  readonly y1M: number;
  readonly rgb: readonly [number, number, number];
}

interface SyntheticSideSpec {
  readonly width?: number;
  readonly height?: number;
  readonly lengthM: number;
  readonly bowFreeboardM: number;
  readonly midFreeboardM: number;
  readonly sternFreeboardM: number;
  /** Share of LOA occupied by raised forecastle from the bow. */
  readonly forecastleShare?: number;
  /** Share of LOA occupied by raised poop deck from the stern. */
  readonly poopShare?: number;
  readonly hullRgb: readonly [number, number, number];
  readonly blocks: readonly RectBlock[];
}

/**
 * Deterministic side-profile synthetic ship photograph renderer (test-only; never shipped in app data).
 * Draws sky gradient, sea surface with wave texture, raked stem & transom hull, and superstructure/deck blocks.
 */
function renderSideProfilePhoto(spec: SyntheticSideSpec): { photo: PhotoPixels; waterline: Waterline } {
  const width = spec.width ?? 960;
  const height = spec.height ?? 540;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const waterY = Math.round(height * 0.72);
  const bowX = Math.round(width * 0.14);
  const sternX = Math.round(width * 0.86);
  const spanPx = sternX - bowX;
  const pxPerM = spanPx / spec.lengthM;

  // Background: crisp daylight sky above waterY, rippled sea below waterY.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (y <= waterY) {
        const t = y / waterY;
        rgba[i] = Math.round(104 + 42 * t);
        rgba[i + 1] = Math.round(158 + 36 * t);
        rgba[i + 2] = Math.round(222 + 16 * t);
        rgba[i + 3] = 255;
      } else {
        const ripple = ((x * 7 + y * 13) % 11) - 5;
        rgba[i] = 24 + ripple;
        rgba[i + 1] = 94 + ripple;
        rgba[i + 2] = 128 + ripple;
        rgba[i + 3] = 255;
      }
    }
  }

  const foreShare = spec.forecastleShare ?? 0.12;
  const poopShare = spec.poopShare ?? 0.14;

  // Hull side silhouette (bow at left `bowX`, stern at right `sternX`).
  for (let x = bowX - 12; x <= sternX + 6; x++) {
    const u = (x - bowX) / spanPx;
    let deckM = spec.midFreeboardM;
    if (u < foreShare) {
      const k = 1 - u / foreShare;
      deckM = spec.midFreeboardM + (spec.bowFreeboardM - spec.midFreeboardM) * (k * k * (3 - 2 * k));
    } else if (u > 1 - poopShare) {
      const k = (u - (1 - poopShare)) / poopShare;
      deckM = spec.midFreeboardM + (spec.sternFreeboardM - spec.midFreeboardM) * (k * k * (3 - 2 * k));
    }
    const topY = Math.round(waterY - deckM * pxPerM);
    for (let y = Math.max(4, topY); y <= waterY; y++) {
      const hFrac = (waterY - y) / Math.max(1, waterY - topY);
      // Forward stem rake leans forward slightly above waterline; transom leans slightly aft.
      const stemX = bowX - hFrac * 0.014 * spanPx;
      const aftX = sternX + hFrac * 0.006 * spanPx;
      if (x >= stemX && x <= aftX) {
        const i = (y * width + x) * 4;
        const bootTop = waterY - y <= Math.max(2, Math.round(1.4 * pxPerM));
        rgba[i] = bootTop ? 132 : spec.hullRgb[0];
        rgba[i + 1] = bootTop ? 36 : spec.hullRgb[1];
        rgba[i + 2] = bootTop ? 32 : spec.hullRgb[2];
        rgba[i + 3] = 255;
      }
    }
  }

  // Superstructure, funnel, hatches, cranes, or container bays.
  for (const b of spec.blocks) {
    const x0 = Math.max(0, Math.round(bowX + b.u0 * spanPx));
    const x1 = Math.min(width - 1, Math.round(bowX + b.u1 * spanPx));
    const y1 = Math.min(waterY, Math.round(waterY - b.y0M * pxPerM));
    const y0 = Math.max(4, Math.round(waterY - b.y1M * pxPerM));
    const isAccommodation = b.rgb[0] > 210;
    const deckPitchPx = Math.max(5, Math.round(2.8 * pxPerM));
    for (let y = y0; y <= y1; y++) {
      const rel = y1 - y;
      const inDeck = rel % deckPitchPx;
      const isRailRow = isAccommodation && inDeck === 0;
      const isWindowRow = isAccommodation && inDeck >= Math.floor(deckPitchPx * 0.45) && inDeck <= Math.ceil(deckPitchPx * 0.72);
      for (let x = x0; x <= x1; x++) {
        const i = (y * width + x) * 4;
        const win = isWindowRow && x > x0 + 2 && x < x1 - 2 && (x - x0) % 4 < 2;
        const shade = ((x * 5 + y * 3) % 7) - 3;
        const baseR = isAccommodation ? 244 : b.rgb[0];
        const baseG = isAccommodation ? 236 : b.rgb[1];
        const baseB = isAccommodation ? 218 : b.rgb[2];
        rgba[i] = win ? 64 : isRailRow ? 186 : Math.max(0, Math.min(255, baseR + shade));
        rgba[i + 1] = win ? 56 : isRailRow ? 178 : Math.max(0, Math.min(255, baseG + shade));
        rgba[i + 2] = win ? 48 : isRailRow ? 162 : Math.max(0, Math.min(255, baseB + shade));
        rgba[i + 3] = 255;
      }
    }
  }

  return {
    photo: { width, height, rgba },
    waterline: { bowX, bowY: waterY, sternX, sternY: waterY },
  };
}

/** Deterministic end-on (bow or stern) synthetic photograph renderer for multi-photo tests. */
function renderEndProfilePhoto(opts: {
  readonly beamM: number;
  readonly hullHeightM: number;
  readonly houseHeightM: number;
  readonly houseBeamShare: number;
  readonly hullRgb: readonly [number, number, number];
  readonly houseRgb: readonly [number, number, number];
}): { photo: PhotoPixels; waterline: Waterline } {
  const width = 640;
  const height = 480;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const waterY = Math.round(height * 0.74);
  const beamPx = Math.round(width * 0.36);
  const pxPerM = beamPx / opts.beamM;
  const midX = width >> 1;
  const leftX = midX - (beamPx >> 1);
  const rightX = midX + (beamPx >> 1);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (y <= waterY) {
        rgba[i] = 196;
        rgba[i + 1] = 218;
        rgba[i + 2] = 238;
        rgba[i + 3] = 255;
      } else {
        rgba[i] = 26;
        rgba[i + 1] = 62;
        rgba[i + 2] = 92;
        rgba[i + 3] = 255;
      }
    }
  }

  const hullTopY = Math.max(8, Math.round(waterY - opts.hullHeightM * pxPerM));
  for (let y = hullTopY; y <= waterY; y++) {
    const t = (waterY - y) / Math.max(1, waterY - hullTopY);
    const half = Math.round((beamPx / 2) * (0.86 + 0.14 * t));
    for (let x = midX - half; x <= midX + half; x++) {
      const i = (y * width + x) * 4;
      rgba[i] = opts.hullRgb[0];
      rgba[i + 1] = opts.hullRgb[1];
      rgba[i + 2] = opts.hullRgb[2];
      rgba[i + 3] = 255;
    }
  }

  const houseTopY = Math.max(6, Math.round(waterY - (opts.hullHeightM + opts.houseHeightM) * pxPerM));
  const houseHalf = Math.round((beamPx / 2) * opts.houseBeamShare);
  for (let y = houseTopY; y < hullTopY; y++) {
    for (let x = midX - houseHalf; x <= midX + houseHalf; x++) {
      const i = (y * width + x) * 4;
      rgba[i] = opts.houseRgb[0];
      rgba[i + 1] = opts.houseRgb[1];
      rgba[i + 2] = opts.houseRgb[2];
      rgba[i + 3] = 255;
    }
  }

  return {
    photo: { width, height, rgba },
    waterline: { bowX: leftX, bowY: waterY, sternX: rightX, sternY: waterY },
  };
}

const expectBuilt = (res: BuildResult): ShipModel => {
  if (!res.ok) throw new Error(`Expected shipyard build to succeed, got: ${res.reason}`);
  return res.ship;
};

function assertSoundMesh(ship: ShipModel, p: ShipParticulars) {
  const vertexCount = ship.vertices.length / VERTEX_STRIDE;
  expect(vertexCount).toBeGreaterThan(500);
  expect(ship.vertices.every(Number.isFinite)).toBe(true);
  expect(ship.cardVertices.every(Number.isFinite)).toBe(true);
  expect(ship.indices.every((i) => i < vertexCount)).toBe(true);

  let maxAbsX = 0;
  let maxAbsZ = 0;
  let worstNormalErr = 0;
  for (let v = 0; v < ship.vertices.length; v += VERTEX_STRIDE) {
    maxAbsX = Math.max(maxAbsX, Math.abs(ship.vertices[v]));
    maxAbsZ = Math.max(maxAbsZ, Math.abs(ship.vertices[v + 2]));
    const nLen = Math.hypot(ship.vertices[v + 3], ship.vertices[v + 4], ship.vertices[v + 5]);
    worstNormalErr = Math.max(worstNormalErr, Math.abs(nLen - 1));
  }
  expect(maxAbsX).toBeLessThanOrEqual(p.lengthM / 2 + 0.05);
  expect(maxAbsZ).toBeLessThanOrEqual(p.beamM / 2 + 1.1);
  expect(worstNormalErr).toBeLessThan(0.02);
}

describe('K1b(3)(h) — CAELUS Shipyard multi-type cargo validation (fixed tolerances, zero loosening)', () => {
  it(' keeps PROOF_TOLERANCE and KIND_RULES locked at their canonical thresholds', () => {
    expect(PROOF_TOLERANCE).toEqual({ length: 0.04, tonnageHolds: 0.1, tonnageRoughly: 0.2 });
    expect(KIND_RULES.cargo.block).toEqual([0.68, 0.88]);
  });

  it('1. Oil / product tanker (MR2 183 m × 32.2 m × 11.0 m): low tank deck, aft accommodation, sound mesh & proof', async () => {
    const particulars: ShipParticulars = { lengthM: 183, beamM: 32.2, draftM: 11.0, grossTonnage: 29_800 };
    const { photo, waterline } = renderSideProfilePhoto({
      lengthM: particulars.lengthM,
      bowFreeboardM: 9.2,
      midFreeboardM: 6.6,
      sternFreeboardM: 7.4,
      forecastleShare: 0.11,
      poopShare: 0.18,
      hullRgb: [38, 46, 58],
      blocks: [
        // Midship manifold crossover pipes (low above main deck)
        { u0: 0.46, u1: 0.51, y0M: 6.5, y1M: 8.6, rgb: [164, 52, 46] },
        // Aft accommodation tower (4 levels) + funnel + radar mast
        { u0: 0.77, u1: 0.91, y0M: 7.2, y1M: 18.8, rgb: [236, 238, 240] },
        { u0: 0.85, u1: 0.90, y0M: 18.8, y1M: 24.4, rgb: [178, 46, 38] },
        { u0: 0.80, u1: 0.81, y0M: 18.8, y1M: 27.5, rgb: [215, 220, 225] },
      ],
    });

    const ship = expectBuilt(buildShip({ ...photo, kind: 'cargo', bowTo: 'left', particulars, waterline }));
    assertSoundMesh(ship, particulars);

    expect(ship.proof.length).toBe('holds');
    expect(ship.proof.fullness).toBe('holds');
    expect(ship.proof.blockCoefficient).toBeGreaterThanOrEqual(KIND_RULES.cargo.block[0]);
    expect(ship.proof.blockCoefficient).toBeLessThanOrEqual(KIND_RULES.cargo.block[1]);
    expect(['holds', 'roughly']).toContain(ship.proof.verdict);
    expect(ship.measured.deckCount).toBeGreaterThanOrEqual(2);
    expect(ship.measured.deckCount + ship.measured.funnelCount).toBeGreaterThanOrEqual(3);

    const glb = await shipToGlb(ship, 'SYNTHETIC MR2 TANKER', encode);
    const doc = await new NodeIO().readBinary(glb);
    expect(doc.getRoot().listMeshes().length).toBeGreaterThan(0);
  }, 30_000);

  it('2. Geared bulk carrier (Supramax 190 m × 32.26 m × 12.2 m): hatch coamings, thin deck cranes, aft house & proof', async () => {
    const particulars: ShipParticulars = { lengthM: 190, beamM: 32.26, draftM: 12.2, grossTonnage: 33_200 };
    const { photo, waterline } = renderSideProfilePhoto({
      lengthM: particulars.lengthM,
      bowFreeboardM: 9.8,
      midFreeboardM: 7.0,
      sternFreeboardM: 7.6,
      forecastleShare: 0.12,
      poopShare: 0.17,
      hullRgb: [44, 52, 64],
      blocks: [
        // 5 cargo hatch coamings (~1.6 m above main deck)
        { u0: 0.16, u1: 0.25, y0M: 7.0, y1M: 8.6, rgb: [118, 46, 42] },
        { u0: 0.28, u1: 0.37, y0M: 7.0, y1M: 8.6, rgb: [118, 46, 42] },
        { u0: 0.41, u1: 0.50, y0M: 7.0, y1M: 8.6, rgb: [118, 46, 42] },
        { u0: 0.54, u1: 0.63, y0M: 7.0, y1M: 8.6, rgb: [118, 46, 42] },
        { u0: 0.66, u1: 0.74, y0M: 7.0, y1M: 8.6, rgb: [118, 46, 42] },
        // Thin geared deck crane pedestals (filtered out of solid house blocks, kept as thin photo cards)
        { u0: 0.262, u1: 0.272, y0M: 7.0, y1M: 19.5, rgb: [212, 168, 62] },
        { u0: 0.515, u1: 0.525, y0M: 7.0, y1M: 19.5, rgb: [212, 168, 62] },
        // Aft accommodation block + funnel
        { u0: 0.78, u1: 0.91, y0M: 7.4, y1M: 19.2, rgb: [238, 240, 242] },
        { u0: 0.86, u1: 0.905, y0M: 19.2, y1M: 24.6, rgb: [42, 86, 134] },
      ],
    });

    const ship = expectBuilt(buildShip({ ...photo, kind: 'cargo', bowTo: 'left', particulars, waterline }));
    assertSoundMesh(ship, particulars);

    expect(ship.proof.length).toBe('holds');
    expect(ship.proof.fullness).toBe('holds');
    expect(ship.proof.blockCoefficient).toBeGreaterThanOrEqual(KIND_RULES.cargo.block[0]);
    expect(ship.proof.blockCoefficient).toBeLessThanOrEqual(KIND_RULES.cargo.block[1]);
    expect(['holds', 'roughly']).toContain(ship.proof.verdict);
  }, 30_000);

  it('3. Container ship (210 m × 30.2 m × 11.5 m): ballast hull passes proof; loaded deck stacks honestly report GT inflation', () => {
    const particulars: ShipParticulars = { lengthM: 210, beamM: 30.2, draftM: 11.5, grossTonnage: 28_900 };

    // (a) Unloaded / clean hull profile (moulded depth 17.2 m = 11.5 m draft + 5.7 m freeboard, plus 3/4-aft tower).
    const clean = renderSideProfilePhoto({
      lengthM: particulars.lengthM,
      bowFreeboardM: 8.6,
      midFreeboardM: 5.7,
      sternFreeboardM: 6.2,
      forecastleShare: 0.11,
      poopShare: 0.15,
      hullRgb: [58, 54, 52],
      blocks: [
        // Three-quarter aft bridge & accommodation tower + separate aft funnel
        { u0: 0.68, u1: 0.78, y0M: 5.7, y1M: 21.2, rgb: [238, 240, 242] },
        { u0: 0.81, u1: 0.86, y0M: 5.7, y1M: 18.0, rgb: [168, 58, 42] },
      ],
    });
    const cleanShip = expectBuilt(buildShip({ ...clean.photo, kind: 'cargo', bowTo: 'left', particulars, waterline: clean.waterline }));
    assertSoundMesh(cleanShip, particulars);
    expect(cleanShip.proof.length).toBe('holds');
    expect(cleanShip.proof.fullness).toBe('holds');
    expect(['holds', 'roughly']).toContain(cleanShip.proof.verdict);

    // (b) Same container ship loaded with tall 5-high on-deck container stacks:
    // Because ICTM 1969 Official GT excludes open-air deck containers while a single 2D side silhouette
    // cannot distinguish solid deckhouses from 5-high container bays, builtTonnage rises above official GT.
    // Tolerances are NOT widened to hide this physical limitation; the engine reports the gap honestly.
    const loaded = renderSideProfilePhoto({
      lengthM: particulars.lengthM,
      bowFreeboardM: 8.6,
      midFreeboardM: 5.7,
      sternFreeboardM: 6.2,
      forecastleShare: 0.11,
      poopShare: 0.15,
      hullRgb: [58, 54, 52],
      blocks: [
        { u0: 0.12, u1: 0.66, y0M: 5.7, y1M: 18.6, rgb: [168, 66, 48] },
        { u0: 0.68, u1: 0.78, y0M: 5.7, y1M: 21.2, rgb: [238, 240, 242] },
        { u0: 0.81, u1: 0.86, y0M: 5.7, y1M: 18.0, rgb: [168, 58, 42] },
        { u0: 0.87, u1: 0.95, y0M: 6.2, y1M: 16.8, rgb: [152, 92, 46] },
      ],
    });
    const loadedShip = expectBuilt(buildShip({ ...loaded.photo, kind: 'cargo', bowTo: 'left', particulars, waterline: loaded.waterline }));
    assertSoundMesh(loadedShip, particulars);
    expect(loadedShip.proof.length).toBe('holds');
    expect(loadedShip.proof.fullness).toBe('holds');
    expect(loadedShip.proof.builtTonnage).toBeGreaterThan(cleanShip.proof.builtTonnage);
    expect(loadedShip.proof.tonnageGap!).toBeGreaterThan(PROOF_TOLERANCE.tonnageRoughly);
    expect(loadedShip.proof.verdict).toBe('fails');
  });
});

describe('K1b(3)(e) — Multi-photo surface updates, tonnage re-solve, and confirmed sister-ship provenance', () => {
  const particulars: ShipParticulars = { lengthM: 140, beamM: 23.0, draftM: 6.4, grossTonnage: 15_200 };
  const baseSide = renderSideProfilePhoto({
    lengthM: particulars.lengthM,
    bowFreeboardM: 9.4,
    midFreeboardM: 8.6,
    sternFreeboardM: 8.4,
    hullRgb: [32, 58, 92],
    blocks: [
      { u0: 0.22, u1: 0.84, y0M: 8.4, y1M: 17.2, rgb: [240, 242, 245] },
      { u0: 0.66, u1: 0.74, y0M: 17.2, y1M: 22.0, rgb: [186, 52, 42] },
    ],
  });
  const baseInput: ShipyardInput = {
    ...baseSide.photo,
    kind: 'passenger',
    bowTo: 'left',
    particulars,
    waterline: baseSide.waterline,
  };

  it('updates only the added view surfaces (otherSide, bow, stern) and re-solves tonnage', () => {
    const single = expectBuilt(buildShip(baseInput));
    expect(single.farFromPhoto).toBe(false);
    expect(single.ownPhotoCount).toBe(1);

    // Opposite-side photo with slightly higher side enclosure + distinct livery colour, plus narrow end-on bow/stern views.
    const otherSideRender = renderSideProfilePhoto({
      lengthM: particulars.lengthM,
      bowFreeboardM: 10.2,
      midFreeboardM: 9.3,
      sternFreeboardM: 9.1,
      hullRgb: [46, 88, 122],
      blocks: [
        { u0: 0.22, u1: 0.84, y0M: 9.1, y1M: 17.6, rgb: [236, 240, 244] },
        { u0: 0.66, u1: 0.74, y0M: 17.6, y1M: 22.2, rgb: [186, 52, 42] },
      ],
    });
    const bowEnd = renderEndProfilePhoto({
      beamM: particulars.beamM,
      hullHeightM: 9.4,
      houseHeightM: 8.8,
      houseBeamShare: 0.87,
      hullRgb: [28, 72, 108],
      houseRgb: [242, 244, 246],
    });
    const sternEnd = renderEndProfilePhoto({
      beamM: particulars.beamM,
      hullHeightM: 8.4,
      houseHeightM: 8.6,
      houseBeamShare: 0.87,
      hullRgb: [148, 44, 48],
      houseRgb: [235, 238, 240],
    });

    const extraViews: ExtraViewInput[] = [
      { ...otherSideRender.photo, view: 'otherSide', waterline: otherSideRender.waterline },
      { ...bowEnd.photo, view: 'bow', waterline: bowEnd.waterline },
      { ...sternEnd.photo, view: 'stern', waterline: sternEnd.waterline },
    ];
    const multi = expectBuilt(buildShip({ ...baseInput, extraViews }));

    expect(multi.farFromPhoto).toBe(true);
    expect(multi.ownPhotoCount).toBe(4);
    expect(multi.surfaceOrigins).toEqual([
      { region: 'nearSide', source: 'photo', view: 'primary' },
      { region: 'farSide', source: 'photo', view: 'otherSide' },
      { region: 'bow', source: 'photo', view: 'bow' },
      { region: 'stern', source: 'photo', view: 'stern' },
      { region: 'underwaterAndDecks', source: 'rule' },
    ]);

    // Near-side skin texture comes from the primary photo unchanged; far-side skin comes from otherSide.
    expect(Buffer.compare(Buffer.from(multi.texture.near), Buffer.from(single.texture.near))).toBe(0);
    expect(Buffer.compare(Buffer.from(multi.texture.far), Buffer.from(single.texture.far))).not.toBe(0);

    // Near-side midship hull vertices remain SOURCE.photo + SURFACE.photo (untouched by bow/stern/otherSide),
    // while dry transom vertices move from SOURCE.rule to SOURCE.photo.
    let nearMidPhotoVerts = 0;
    let sternTransomPhotoVerts = 0;
    for (let v = 0; v < multi.vertices.length; v += VERTEX_STRIDE) {
      const x = multi.vertices[v];
      const y = multi.vertices[v + 1];
      const z = multi.vertices[v + 2];
      const nx = multi.vertices[v + 3];
      const surface = multi.vertices[v + 11];
      const source = Math.round(multi.vertices[v + 12]);
      if (Math.abs(x) < 20 && y > 1 && z < -2 && surface === SURFACE.photo && source === SOURCE.photo) {
        nearMidPhotoVerts++;
      }
      if (x < -particulars.lengthM * 0.45 && y > 1 && nx < -0.9 && source === SOURCE.photo) {
        sternTransomPhotoVerts++;
      }
    }
    expect(nearMidPhotoVerts).toBeGreaterThan(50);
    expect(sternTransomPhotoVerts).toBeGreaterThan(20);

    // Tonnage and solved superstructure width are genuinely re-solved from the added views.
    expect(multi.proof.builtTonnage).not.toBeCloseTo(single.proof.builtTonnage, 0);
  });

  it('rejects any sister-ship photo without explicit confirmation, and tags every confirmed sister surface "kardeş gemi: <ad>" without counting it as own photo', async () => {
    // 1. Primary sister-ship photo WITHOUT confirmation -> rejected.
    expect(buildShip({ ...baseInput, sisterOf: 'NORDIC SISTER' })).toEqual({ ok: false, reason: 'sister-unconfirmed' });
    expect(buildShip({ ...baseInput, sisterOf: 'NORDIC SISTER', sisterConfirmed: false })).toEqual({
      ok: false,
      reason: 'sister-unconfirmed',
    });

    // 2. Extra sister-ship view WITHOUT confirmation -> rejected.
    const sternEnd = renderEndProfilePhoto({
      beamM: particulars.beamM,
      hullHeightM: 8.4,
      houseHeightM: 8.6,
      houseBeamShare: 0.88,
      hullRgb: [130, 48, 48],
      houseRgb: [236, 238, 240],
    });
    expect(
      buildShip({
        ...baseInput,
        extraViews: [{ ...sternEnd.photo, view: 'stern', waterline: sternEnd.waterline, sisterOf: 'BALTIC TWIN' }],
      }),
    ).toEqual({ ok: false, reason: 'sister-unconfirmed' });

    // 3. Own primary photo + confirmed sister-ship stern photo:
    //    - ownPhotoCount stays 1 (sister photo is NOT counted as this ship's own photo!)
    //    - ONLY stern surfaces get SOURCE.sister ("kardeş gemi: BALTIC TWIN"); nearSide stays SOURCE.photo!
    const mixed = expectBuilt(
      buildShip({
        ...baseInput,
        extraViews: [
          {
            ...sternEnd.photo,
            view: 'stern',
            waterline: sternEnd.waterline,
            sisterConfirmed: true,
            sisterOf: 'BALTIC TWIN',
          },
        ],
      }),
    );
    expect(mixed.ownPhotoCount).toBe(1);
    expect(mixed.sisterShips).toEqual(['BALTIC TWIN']);
    expect(mixed.surfaceOrigins?.find((o) => o.region === 'nearSide')).toMatchObject({ source: 'photo' });
    expect(mixed.surfaceOrigins?.find((o) => o.region === 'stern')).toEqual({
      region: 'stern',
      source: 'sister',
      view: 'stern',
      sisterName: 'BALTIC TWIN',
      sisterTag: 'kardeş gemi: BALTIC TWIN',
    });

    let sisterVerts = 0;
    let nearSisterVerts = 0;
    for (let v = 0; v < mixed.vertices.length; v += VERTEX_STRIDE) {
      const nx = mixed.vertices[v + 3];
      const source = Math.round(mixed.vertices[v + 12]);
      if (source === SOURCE.sister) {
        sisterVerts++;
        if (nx > 0.2) nearSisterVerts++;
      }
    }
    expect(sisterVerts).toBeGreaterThan(20);
    expect(nearSisterVerts).toBe(0);

    const mixedGlb = await shipToGlb(mixed, 'OWN WITH SISTER STERN', encode);
    const { json } = await new NodeIO().binaryToJSON(mixedGlb);
    expect(json.materials!.some((m) => m.name?.includes('kardeş gemi: BALTIC TWIN'))).toBe(true);
    expect(json.extras).toMatchObject({ sisterShips: ['kardeş gemi: BALTIC TWIN'] });

    // 4. Primary photo itself is a confirmed sister ship -> ownPhotoCount === 0!
    const allSister = expectBuilt(buildShip({ ...baseInput, sisterConfirmed: true, sisterOf: 'NORDIC SISTER' }));
    expect(allSister.ownPhotoCount).toBe(0);
    expect(allSister.surfaceOrigins?.find((o) => o.region === 'nearSide')?.sisterTag).toBe('kardeş gemi: NORDIC SISTER');
    expect(allSister.surfaceOrigins?.find((o) => o.region === 'farSide')?.sisterTag).toBe('kardeş gemi: NORDIC SISTER');
  });
});
