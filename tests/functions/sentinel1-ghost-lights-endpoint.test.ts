import { describe, expect, it } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import {
  onRequestGet,
  SENTINEL1_GHOST_LIGHTS_PACK_URL,
  type Sentinel1GhostLightsResponse,
} from '../../functions/api/v1/sea-layers/sentinel1-ghost-lights';
import worker from '../../deploy/cloudflare/worker-app';
import {
  COPERNICUS_SENTINEL_CREDIT,
  GHOST_LIGHT_LABEL,
  parseGhostLightPack,
} from '../../src/world/data/ghostLights';

const NOW_MS = Date.parse('2026-12-25T05:00:00Z');
const BANNED_ACCUSATION_RE =
  /\b(dark\s*ship|dark\s*vessel|karanlık\s*gemi|illegal|yasa\s*dışı|smuggl|kaçak|suspect|şüpheli|asistan|assistant)\b/i;

function makeCtx(path: string, env: Record<string, unknown> = {}): PagesContext {
  return {
    request: new Request(`https://app.caelusmaritime.dev${path}`),
    env,
    params: {},
  } as unknown as PagesContext;
}

function kvFromEntries(entries: Record<string, unknown>) {
  return {
    get: async (key: string) => {
      if (!(key in entries)) return null;
      const bytes = new TextEncoder().encode(JSON.stringify(entries[key]));
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
  };
}

function samplePublishedPack() {
  return {
    schema_version: 1,
    status: 'ok',
    label_tr: GHOST_LIGHT_LABEL.tr,
    label_en: GHOST_LIGHT_LABEL.en,
    not_live_tracking: true,
    attribution: `${COPERNICUS_SENTINEL_CREDIT}; Coastline/pier mask: OpenStreetMap contributors (ODbL) & Natural Earth`,
    fetched_at_utc: '2026-12-25T04:15:30Z',
    land_mask_source: 'osm_overpass+ne_10m',
    osm_feature_count: 312,
    azimuth_ambiguities_dropped: 7,
    hand_checked_false_alarm_pct: null,
    sha256: 'a'.repeat(64),
    data: {
      areas: [
        {
          area: 'marmara_istanbul',
          scene: 'S1A_IW_GRDH_1SDV_20261225T041000',
          scene_utc: '2026-12-25T04:10:00Z',
          credit: COPERNICUS_SENTINEL_CREDIT,
          ais_checked: true,
          land_mask_source: 'osm_overpass+ne_10m',
          osm_feature_count: 190,
          azimuth_ambiguities_dropped: 7,
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [28.91234, 40.85123] },
              properties: {
                label_tr: GHOST_LIGHT_LABEL.tr,
                label_en: GHOST_LIGHT_LABEL.en,
                size_px_20m: 8,
                peak_dn: 440,
                ais_matched: false,
              },
            },
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [28.96, 40.88] },
              properties: {
                size_px_20m: 14,
                peak_dn: 710,
                ais_matched: true,
              },
            },
          ],
        },
        {
          area: 'dover_strait',
          scene: 'S1A_IW_GRDH_1SDV_20261225T055800',
          scene_utc: '2026-12-25T05:58:00Z',
          credit: COPERNICUS_SENTINEL_CREDIT,
          ais_checked: false,
          land_mask_source: 'osm_overpass+ne_10m',
          osm_feature_count: 122,
          azimuth_ambiguities_dropped: 0,
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [1.45123, 51.01234] },
              properties: { size_px_20m: 6, peak_dn: 390 },
            },
          ],
        },
      ],
    },
  };
}

describe('Paket N — GET /api/v1/sea-layers/sentinel1-ghost-lights', () => {
  it('returns 404 FEATURE_OFF when disabled via URL query (?flags=-sentinel1_ghost_lights) or KV flags:v1', async () => {
    const queryOff = await onRequestGet(
      makeCtx('/api/v1/sea-layers/sentinel1-ghost-lights?flags=-sentinel1_ghost_lights'),
      {
        fetchFn: (async () => {
          throw new Error('must not fetch when flag is off');
        }) as unknown as typeof fetch,
      }
    );
    expect(queryOff.status).toBe(404);
    expect(queryOff.headers.get('Cache-Control')).toBe('no-store');
    await expect(queryOff.json()).resolves.toEqual({
      ok: false,
      error: 'FEATURE_OFF',
      flag: 'sentinel1_ghost_lights',
    });

    const kvOff = await onRequestGet(
      makeCtx('/api/v1/sea-layers/sentinel1-ghost-lights', {
        CAELUS_FLAGS: kvFromEntries({ 'flags:v1': { sentinel1_ghost_lights: false } }),
      }),
      {
        fetchFn: (async () => {
          throw new Error('must not fetch when KV disables flag');
        }) as unknown as typeof fetch,
      }
    );
    expect(kvOff.status).toBe(404);
    await expect(kvOff.json()).resolves.toEqual({
      ok: false,
      error: 'FEATURE_OFF',
      flag: 'sentinel1_ghost_lights',
    });
  });

  it('serves published pack from Cloudflare KV mirror matching parseGhostLightPack with zero banned wording', async () => {
    const kv = kvFromEntries({
      'files:sea-layers-latest/sentinel1_ghost_lights.json': samplePublishedPack(),
    });

    const res = await onRequestGet(
      makeCtx('/api/v1/sea-layers/sentinel1-ghost-lights?view=world', { CAELUS_FLAGS: kv }),
      {
        nowFn: () => NOW_MS,
        fetchFn: (async () => {
          throw new Error('KV mirror hit must not perform GitHub network fetch');
        }) as unknown as typeof fetch,
      }
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('application/json');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300');
    expect(res.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('X-Caelus-Source')).toBe('kv-mirror');

    const body = (await res.json()) as Sentinel1GhostLightsResponse;
    expect(body.status).toBe('ok');
    expect(body.label_tr).toBe('denizde parlak cisim');
    expect(body.label_en).toBe('bright object at sea');
    expect(body.not_live_tracking).toBe(true);
    expect(body.land_mask_source).toBe('osm_overpass+ne_10m');
    expect(body.osm_feature_count).toBe(312);
    expect(body.azimuth_ambiguities_dropped).toBe(7);
    expect(body.hand_checked_false_alarm_pct).toBeNull();
    expect(body.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(body.attribution).toContain('OpenStreetMap contributors');

    // AIS-matched vessel stripped from Marmara area; unmatched & Dover detections preserved
    expect(body.data.areas).toHaveLength(2);
    expect(body.data.areas[0]!.features).toHaveLength(1);
    expect(body.data.areas[1]!.features).toHaveLength(1);

    // Round-trip through frontend contract `parseGhostLightPack`
    const parsed = parseGhostLightPack(body);
    expect(parsed.status).toBe('ok');
    if (parsed.status === 'ok') {
      expect(parsed.scenes).toHaveLength(2);
      expect(parsed.detections).toHaveLength(2);
      expect(parsed.detections[0]).toMatchObject({
        area: 'marmara_istanbul',
        lon: 28.91234,
        lat: 40.85123,
        aisMatchState: 'unmatched',
      });
      expect(parsed.detections[1]).toMatchObject({
        area: 'dover_strait',
        aisMatchState: 'not_checked',
      });
    }

    expect(JSON.stringify(body)).not.toMatch(BANNED_ACCUSATION_RE);
  });

  it('falls back to GitHub Release when KV misses and sanitizes any accusatory upstream strings', async () => {
    const requested: string[] = [];
    const dirtyPack = {
      ...samplePublishedPack(),
      attribution: 'Dark vessel tracker report',
    };
    const res = await onRequestGet(makeCtx('/api/v1/sea-layers/sentinel1-ghost-lights'), {
      nowFn: () => NOW_MS,
      fetchFn: (async (url: RequestInfo | URL) => {
        requested.push(String(url));
        return new Response(JSON.stringify(dirtyPack), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as unknown as typeof fetch,
    });

    expect(requested).toEqual([SENTINEL1_GHOST_LIGHTS_PACK_URL]);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Sentinel1GhostLightsResponse;
    expect(body.status).toBe('ok');
    expect(body.attribution).toBe(COPERNICUS_SENTINEL_CREDIT);
    expect(JSON.stringify(body)).not.toMatch(BANNED_ACCUSATION_RE);
  });

  it('returns honest HTTP 200 status=no_image with 0 detections when release/KV is missing or empty', async () => {
    const missing = await onRequestGet(makeCtx('/api/v1/sea-layers/sentinel1-ghost-lights'), {
      nowFn: () => NOW_MS,
      fetchFn: (async () => new Response('Not Found', { status: 404 })) as unknown as typeof fetch,
    });
    expect(missing.status).toBe(200);
    expect(missing.headers.get('Cache-Control')).toBe('no-store');
    const missingBody = (await missing.json()) as Sentinel1GhostLightsResponse;
    expect(missingBody).toMatchObject({
      status: 'no_image',
      reason: 'NO_PUBLISHED_PACK',
      fetched_at_utc: '2026-12-25T05:00:00.000Z',
      hand_checked_false_alarm_pct: null,
      data: { areas: [] },
    });
    expect(parseGhostLightPack(missingBody)).toEqual({
      status: 'no_image',
      reason: 'NO_PUBLISHED_PACK',
    });
    expect(JSON.stringify(missingBody)).not.toMatch(BANNED_ACCUSATION_RE);

    const networkErr = await onRequestGet(makeCtx('/api/v1/sea-layers/sentinel1-ghost-lights'), {
      nowFn: () => NOW_MS,
      fetchFn: (async () => {
        throw new Error('upstream down');
      }) as unknown as typeof fetch,
    });
    expect(networkErr.status).toBe(200);
    const errBody = (await networkErr.json()) as Sentinel1GhostLightsResponse;
    expect(errBody.status).toBe('no_image');
    expect(errBody.data.areas).toEqual([]);
    expect(JSON.stringify(errBody)).not.toMatch(BANNED_ACCUSATION_RE);
  });

  it('routes cleanly through deploy/cloudflare/worker-app.ts (GET, HEAD, 405 POST)', async () => {
    const kv = kvFromEntries({
      'files:sea-layers-latest/sentinel1_ghost_lights.json': samplePublishedPack(),
    });
    const env = {
      CAELUS_FLAGS: kv,
      ASSETS: { fetch: async () => new Response('not found', { status: 404 }) },
    };
    const ctx = { waitUntil: () => undefined };

    const getRes = await worker.fetch(
      new Request('https://app.caelusmaritime.dev/api/v1/sea-layers/sentinel1-ghost-lights?view=world'),
      env as unknown as Parameters<typeof worker.fetch>[1],
      ctx as unknown as Parameters<typeof worker.fetch>[2]
    );
    expect(getRes.status).toBe(200);
    const body = (await getRes.json()) as Sentinel1GhostLightsResponse;
    expect(body.status).toBe('ok');
    expect(body.data.areas).toHaveLength(2);

    const headRes = await worker.fetch(
      new Request('https://app.caelusmaritime.dev/api/v1/sea-layers/sentinel1-ghost-lights', { method: 'HEAD' }),
      env as unknown as Parameters<typeof worker.fetch>[1],
      ctx as unknown as Parameters<typeof worker.fetch>[2]
    );
    expect(headRes.status).toBe(200);
    expect(await headRes.text()).toBe('');

    const postRes = await worker.fetch(
      new Request('https://app.caelusmaritime.dev/api/v1/sea-layers/sentinel1-ghost-lights', { method: 'POST' }),
      env as unknown as Parameters<typeof worker.fetch>[1],
      ctx as unknown as Parameters<typeof worker.fetch>[2]
    );
    expect(postRes.status).toBe(405);
  });
});
