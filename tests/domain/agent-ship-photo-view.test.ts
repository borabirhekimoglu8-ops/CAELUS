import { describe, expect, it } from 'vitest';
import { agentShipPhotoView, COMMONS_THUMB_WIDTHS } from '../../src/data/agentShipPhotoView';
import { readBrowserFeatureFlags } from '../../src/domain/flags/featureFlags';
import {
  HLOD_LOD0_MAX_METERS,
  HLOD_LOD0_MAX_METERS_SEA_LAYERS,
  selectGlobeHlodTierMeters,
} from '../../src/three/gpuDrivenVesselPipeline';

const direct = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/MV_Example_2019.jpg/1280px-MV_Example_2019.jpg';
const body = {
  ok: true,
  verified: [
    {
      directUrl: direct,
      proxiedUrl: `/api/v1/fleet/photo-proxy?url=${encodeURIComponent(direct)}`,
      pageUrl: 'https://commons.wikimedia.org/wiki/File:MV_Example_2019.jpg',
      artist: '<a href="//x">Jane Doe</a>',
      licenseHint: 'CC BY-SA 4.0',
      sourceRegistry: 'Wikimedia Commons',
      evidence: ['wikidata_p18'],
    },
  ],
};

describe('ship photo from Wikidata/Commons (prompt 13 §5 item 1)', () => {
  it('carries author and licence and offers the 500/960/1280 thumbnails through the proxy', () => {
    const v = agentShipPhotoView(body)!;
    expect(v.credit).toBe('photo: Jane Doe, CC BY-SA 4.0, Wikimedia Commons');
    expect(v.pageUrl).toBe('https://commons.wikimedia.org/wiki/File:MV_Example_2019.jpg');
    const parts = v.srcSet!.split(', ');
    expect(parts).toHaveLength(COMMONS_THUMB_WIDTHS.length);
    for (const [i, w] of COMMONS_THUMB_WIDTHS.entries()) {
      expect(parts[i].startsWith('/api/v1/fleet/photo-proxy?url=')).toBe(true);
      expect(decodeURIComponent(parts[i])).toContain(`/${w}px-MV_Example_2019.jpg ${w}w`);
    }
  });

  it('shows nothing when no photo is tied to this ship', () => {
    expect(agentShipPhotoView({ ok: true, verified: [{ ...body.verified[0], evidence: ['openverse_text'] }] })).toBeNull();
    expect(agentShipPhotoView({ ok: false })).toBeNull();
  });

  it('drops a source link that is not on Commons or Wikidata', () => {
    expect(agentShipPhotoView({ ok: true, verified: [{ ...body.verified[0], pageUrl: 'https://evil.example/x' }] })!.pageUrl).toBeNull();
  });
});

describe('glyph to 3D distance (prompt 13 §5 item 3)', () => {
  it('uses 3 km 3D transition by default (sea_layers: true) and reverts to 1.5 km when killed', () => {
    const defaultFlags = readBrowserFeatureFlags('', null);
    expect(defaultFlags.sea_layers).toBe(true);
    const defaultMaxM = defaultFlags.sea_layers ? HLOD_LOD0_MAX_METERS_SEA_LAYERS : HLOD_LOD0_MAX_METERS;
    expect(defaultMaxM).toBe(3_000);
    expect(selectGlobeHlodTierMeters(2_500, defaultMaxM)).toBe(0);
    expect(selectGlobeHlodTierMeters(3_200, defaultMaxM)).toBe(1);

    const killedFlags = readBrowserFeatureFlags('?flags=-sea_layers', null);
    expect(killedFlags.sea_layers).toBe(false);
    const killedMaxM = killedFlags.sea_layers ? HLOD_LOD0_MAX_METERS_SEA_LAYERS : HLOD_LOD0_MAX_METERS;
    expect(killedMaxM).toBe(1_500);
    expect(selectGlobeHlodTierMeters(2_500, killedMaxM)).toBe(1);
    expect(selectGlobeHlodTierMeters(1_200, killedMaxM)).toBe(0);
  });
});
