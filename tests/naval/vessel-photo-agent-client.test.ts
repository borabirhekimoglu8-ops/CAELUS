// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { agentPhotoCredit, fetchAgentShipPhotos, pickAgentShipPhotos } from '../../src/data/vesselPhotoAgentClient';

const proxied = (n: number) => `/api/v1/fleet/photo-proxy?url=${encodeURIComponent(`https://upload.wikimedia.org/x/${n}.jpg`)}`;

describe('vessel photo agent client (other photos of the same ship for the depth twin)', () => {
  it('keeps only photos tied to this exact ship, through the app proxy', () => {
    const body = {
      ok: true,
      verified: [
        { proxiedUrl: proxied(1), evidence: ['commons_imo_category'] },
        { proxiedUrl: proxied(2), evidence: ['name_only'] },
        { proxiedUrl: 'https://evil.example/x.jpg', evidence: ['text_imo'] },
        { proxiedUrl: proxied(3), evidence: ['wikidata_p18'] },
        { proxiedUrl: proxied(4), evidence: ['text_imo'] },
      ],
    };
    expect(pickAgentShipPhotos(body, 2).map((v) => v.proxiedUrl)).toEqual([proxied(1), proxied(3)]);
    expect(pickAgentShipPhotos({ ok: false, verified: body.verified }, 2)).toEqual([]);
    expect(agentPhotoCredit({ artist: '<a href="x">Jane Doe</a>', licenseHint: 'CC BY-SA 4.0', sourceRegistry: 'Wikimedia Commons' })).toBe(
      'photo: Jane Doe, CC BY-SA 4.0, Wikimedia Commons'
    );
  });

  it('downloads the picked photos and survives failures', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(url);
      if (url.startsWith('/api/v1/fleet/vessel-photo-agent')) {
        return new Response(JSON.stringify({ ok: true, verified: [
          { proxiedUrl: proxied(1), evidence: ['text_imo'], artist: 'A', licenseHint: 'CC0' },
          { proxiedUrl: proxied(2), evidence: ['text_imo'] },
        ] }), { headers: { 'content-type': 'application/json' } });
      }
      if (url === proxied(1)) return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } });
      return new Response('<html>', { status: 403, headers: { 'content-type': 'text/html' } });
    }) as unknown as typeof fetch;
    const photos = await fetchAgentShipPhotos({ imo: 'IMO 9016882', fetchImpl });
    expect(calls[0]).toBe('/api/v1/fleet/vessel-photo-agent?imo=9016882');
    expect(photos.length).toBe(1);
    expect(photos[0].credit).toBe('photo: A, CC0');
    expect(await fetchAgentShipPhotos({ imo: '123', fetchImpl })).toEqual([]);
  });
});
