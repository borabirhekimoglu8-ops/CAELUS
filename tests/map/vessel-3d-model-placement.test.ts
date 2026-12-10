import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  MAX_VESSEL_EXAGGERATION,
  MIN_VESSEL_SCREEN_LENGTH_PX,
  aisTargetModelKey,
  buildRenderableVesselFromAisTarget,
  computeVesselRtcScale,
  computeVesselVisualExaggeration,
  hullCategoryFromAisLabel,
  metersPerPixelAtZoom,
  moveRtcGroupTo,
  pluginLngLatToWorld,
  pluginUnitsPerMeter,
} from '../../src/map/vesselModelPlacement';
import { loadImoVesselGlbFromVault } from '../../src/three/glbVault';
import type { LiveAisVesselTarget } from '../../src/services/liveMaritimeFeeds';
import type { VerifiedImoVessel } from '../../src/data/imoVesselsRegistry';

// Same constants the @dvt3d/maplibre-three-plugin uses for its world frame
const PLUGIN_EARTH_CIRCUMFERENCE = 2 * Math.PI * 6_371_008.8;

function aisTarget(overrides: Partial<LiveAisVesselTarget> = {}): LiveAisVesselTarget {
  return {
    id: 'ais-271000001',
    imo: '',
    mmsi: '271000001',
    name: 'AIS TARGET',
    vessel_type: 'ROPAX_FERRY',
    lat: 40.98,
    lon: 28.97,
    sog_knots: 12,
    cog_deg: 45,
    heading_deg: 44,
    destination: 'ISTANBUL',
    colreg_status: 'CLEAR',
    source_mode: 'LIVE AIS',
    source_name: 'test',
    source_url: 'https://example.invalid',
    fetched_at: '2026-12-10T12:00:00Z',
    sha256: 'x',
    ...overrides,
  };
}

describe('3D vessel placement on MapLibre (metric RTC scale)', () => {
  it('converts metres to plugin world units like the plugin itself (never 1 unit per metre)', () => {
    const atEquator = pluginUnitsPerMeter(0);
    expect(atEquator).toBeCloseTo(1_024_000 / PLUGIN_EARTH_CIRCUMFERENCE, 8);
    // ~0.0256 units per metre: a raw scale of 1 would have drawn a 120 m ship ~4.7 km long
    expect(atEquator).toBeLessThan(0.03);
    expect(pluginUnitsPerMeter(60)).toBeCloseTo(atEquator * 2, 6);
  });

  it('renders true metric size when zoomed in close', () => {
    expect(computeVesselVisualExaggeration(41, 15, 150)).toBe(1);
    expect(computeVesselRtcScale(41, 15, 150)).toBeCloseTo(pluginUnitsPerMeter(41), 10);
  });

  it('exaggerates a far-away hull just enough to stay visible, within a hard cap', () => {
    const zoom = 8;
    const lat = 41;
    const loa = 150;
    const ex = computeVesselVisualExaggeration(lat, zoom, loa);
    expect(ex).toBeGreaterThan(1);
    expect(ex).toBeLessThanOrEqual(MAX_VESSEL_EXAGGERATION);
    const screenPx = (loa * ex) / metersPerPixelAtZoom(lat, zoom);
    expect(screenPx).toBeCloseTo(MIN_VESSEL_SCREEN_LENGTH_PX, 4);
    expect(computeVesselVisualExaggeration(lat, 2, loa)).toBe(MAX_VESSEL_EXAGGERATION);
  });

  it('keeps every hull a few dozen px long, not kilometres, at the old fixed-scale zooms', () => {
    for (const zoom of [9, 11, 12.5, 14]) {
      const s = computeVesselRtcScale(41, zoom, 120);
      const renderedMeters = (120 * s) / pluginUnitsPerMeter(41);
      const px = renderedMeters / metersPerPixelAtZoom(41, zoom);
      expect(px).toBeGreaterThanOrEqual(MIN_VESSEL_SCREEN_LENGTH_PX - 1e-6);
      // Exactly the visibility floor (or true size), never the old fixed 4.5x-10x raw scale (tens of km)
      const floorMeters = Math.max(120, MIN_VESSEL_SCREEN_LENGTH_PX * metersPerPixelAtZoom(41, zoom));
      expect(renderedMeters).toBeCloseTo(floorMeters, 3);
    }
  });

  it('moves a plain THREE.Group RTC anchor (no setPosition) to a new lng/lat', () => {
    const pos = { x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } };
    const grp: any = { position: pos, userData: {} };
    expect(moveRtcGroupTo(grp, 28.97, 40.98)).toBe(true);
    const [x, y] = pluginLngLatToWorld(28.97, 40.98);
    expect(pos.x).toBeCloseTo(x, 6);
    expect(pos.y).toBeCloseTo(y, 6);
    expect(grp.userData.caelusLat).toBe(40.98);
    expect(moveRtcGroupTo(grp, Number.NaN, 1)).toBe(false);
  });
});

describe('Selected live AIS targets get a renderable 3D vessel', () => {
  it('maps edge AIS labels to hull classes', () => {
    expect(hullCategoryFromAisLabel('CONTAINER_SHIP')).toBe('container_ulcv');
    expect(hullCategoryFromAisLabel('CARGO_TANKER')).toBe('product_tanker');
    expect(hullCategoryFromAisLabel('HSC_CATAMARAN')).toBe('catamaran_hsc');
    expect(hullCategoryFromAisLabel('ROPAX_FERRY')).toBe('monohull_ropax');
    expect(hullCategoryFromAisLabel('BULK_CARRIER')).toBe('bulk_carrier');
    expect(hullCategoryFromAisLabel('CARGO_TANKER', 'GASLOG LNG')).toBe('lng_carrier');
  });

  it('builds an envelope with zero fabricated particulars for an AIS target without IMO', () => {
    const v = buildRenderableVesselFromAisTarget(aisTarget({ vessel_type: 'CONTAINER_SHIP' }));
    expect(v.imo).toBe('');
    expect(v.mmsi).toBe('271000001');
    expect(v.hullType).toBe('container_ulcv');
    expect(v.loaMeters).toBe(0);
    expect(v.hasVerifiedParticulars).toBe(false);
  });

  it('prefers the resolved registry record when the AIS target carries a known IMO', () => {
    const registered = { imo: '9811000', name: 'REGISTERED' } as VerifiedImoVessel;
    const v = buildRenderableVesselFromAisTarget(aisTarget({ imo: '9811000' }), (imo) =>
      imo === '9811000' ? registered : null
    );
    expect(v).toBe(registered);
  });

  it('uses IMO, then MMSI, as the model identity', () => {
    expect(aisTargetModelKey(aisTarget({ imo: '9811000' }))).toBe('imo:9811000');
    expect(aisTargetModelKey(aisTarget())).toBe('mmsi:271000001');
  });
});

describe('glbVault returns a hull for every selected ship', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('serves the hull-class GLB for a selected AIS target without a 7-digit IMO', async () => {
    const modelsDir = path.resolve(__dirname, '../../public/assets/models');
    const requested: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requested.push(url);
        const m = url.match(/^\/assets\/models\/([a-z_]+)\.glb$/);
        if (m) {
          const buf = readFileSync(path.join(modelsDir, `${m[1]}.glb`));
          return new Response(new Uint8Array(buf), {
            status: 200,
            headers: { 'content-type': 'model/gltf-binary' },
          });
        }
        return new Response('<html></html>', { status: 404, headers: { 'content-type': 'text/html' } });
      })
    );
    const envelope = buildRenderableVesselFromAisTarget(aisTarget({ vessel_type: 'CARGO_TANKER' }));
    const bytes = await loadImoVesselGlbFromVault(envelope.imo, envelope);
    expect(requested).toContain('/assets/models/tanker.glb');
    expect(bytes).not.toBeNull();
    expect(new TextDecoder().decode(bytes!.slice(0, 4))).toBe('glTF');
    expect(bytes!.byteLength).toBe(readFileSync(path.join(modelsDir, 'tanker.glb')).byteLength);
  });

  it('returns null without throwing when no class GLB is reachable (map then draws the silhouette)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const envelope = buildRenderableVesselFromAisTarget(aisTarget());
    await expect(loadImoVesselGlbFromVault(envelope.imo, envelope)).resolves.toBeNull();
  });

  it('still returns null when there is neither an IMO nor a vessel envelope', async () => {
    expect(await loadImoVesselGlbFromVault('', undefined)).toBeNull();
  });
});
