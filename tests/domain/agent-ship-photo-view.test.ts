import { describe, expect, it } from 'vitest';
import { agentShipPhotoView, COMMONS_THUMB_WIDTHS } from '../../src/data/agentShipPhotoView';
import { HLOD_LOD0_MAX_METERS_SEA_LAYERS, selectGlobeHlodTierMeters } from '../../src/three/gpuDrivenVesselPipeline';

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
  it('switches to 3D below ~3 km with sea_layers and keeps 1.5 km otherwise', () => {
    expect(selectGlobeHlodTierMeters(2_500)).toBe(1);
    expect(selectGlobeHlodTierMeters(2_500, HLOD_LOD0_MAX_METERS_SEA_LAYERS)).toBe(0);
    expect(selectGlobeHlodTierMeters(3_200, HLOD_LOD0_MAX_METERS_SEA_LAYERS)).toBe(1);
  });
});
