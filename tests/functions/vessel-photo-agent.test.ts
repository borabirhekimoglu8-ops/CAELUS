import { describe, expect, it, vi } from 'vitest';
import {
  VesselPhotoAgent,
  classifyNonExterior,
  extractMentionedImos,
  nameMatches,
  normalizeImo,
  runVesselPhotoAgent,
} from '../../functions/api/v1/fleet/_vessel_photo_agent';

const IMO = '9753193';
const OTHER_IMO = '9321172';

function file(
  title: string,
  opts: { desc?: string; cats?: string[]; w?: number; h?: number; mime?: string } = {}
) {
  const slug = encodeURIComponent(title.replace(/^File:/, '').replace(/ /g, '_'));
  return {
    ns: 6,
    title,
    categories: (opts.cats ?? []).map((c) => ({ title: `Category:${c}` })),
    imageinfo: [
      {
        url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${slug}`,
        thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${slug}/1280px-${slug}`,
        descriptionurl: `https://commons.wikimedia.org/wiki/${slug}`,
        thumbwidth: opts.w ?? 1280,
        thumbheight: opts.h ?? 720,
        mime: opts.mime ?? 'image/jpeg',
        extmetadata: {
          ImageDescription: { value: opts.desc ?? '' },
          LicenseShortName: { value: 'CC BY-SA 4.0' },
          Artist: { value: '<a href="#">Photographer</a>' },
        },
      },
    ],
  };
}

function subcat(name: string) {
  return { ns: 14, title: `Category:${name}` };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

function pages(list: unknown[]) {
  return { query: { pages: Object.fromEntries(list.map((p, i) => [String(-(i + 1)), p])) } };
}

const SHIP_CAT = 'Mein Schiff 6 (ship, 2017)';

function buildFetch(
  overrides: { wikidataRows?: unknown[]; uniqueNameItems?: string[]; openverse?: unknown[] } = {}
) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.hostname === 'query.wikidata.org' && (url.searchParams.get('query') || '').includes('P2561')) {
      const items = overrides.uniqueNameItems ?? [
        'http://www.wikidata.org/entity/Q30000001',
        'http://www.wikidata.org/entity/Q99999999',
      ];
      return json({ results: { bindings: items.map((value) => ({ item: { value } })) } });
    }
    if (url.hostname === 'api.openverse.org') {
      return json({ results: overrides.openverse ?? [] });
    }
    if (url.hostname === 'query.wikidata.org') {
      return json({
        results: {
          bindings: overrides.wikidataRows ?? [
            {
              item: { value: 'http://www.wikidata.org/entity/Q30000001' },
              itemLabel: { value: 'Mein Schiff 6' },
              imo: { value: IMO },
              mmsi: { value: '248513000' },
              commonsCat: { value: SHIP_CAT },
              image: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Mein%20Schiff%206%20Kiel.jpg' },
            },
          ],
        },
      });
    }
    if (url.hostname === 'commons.wikimedia.org') {
      const gcm = url.searchParams.get('gcmtitle');
      const titles = url.searchParams.get('titles');
      const search = url.searchParams.get('gsrsearch');
      if (titles) {
        return json(pages([file('File:Mein Schiff 6 Kiel.jpg', { desc: 'Cruise ship in Kiel', cats: [SHIP_CAT] })]));
      }
      if (gcm === `Category:IMO ${IMO}`) {
        return json(pages([subcat(SHIP_CAT)]));
      }
      if (gcm === `Category:${SHIP_CAT}`) {
        return json(
          pages([
            file('File:Mein Schiff 6 broadside Heraklion.jpg', { desc: 'Starboard side profile' }),
            file('File:Mein Schiff 6 restaurant interior.jpg', { desc: 'Interior of the main restaurant' }),
            file('File:Mein Schiff 6 funnel.jpg', { w: 600, h: 900 }),
            subcat(`Interiors of ${SHIP_CAT}`),
          ])
        );
      }
      if (gcm) return json(pages([]));
      if (search === `"${IMO}"`) {
        return json(
          pages([
            file('File:Cruise ships in Palma 2019.jpg', {
              desc: `Mein Schiff 6 (IMO ${IMO}) and AIDAnova at Palma`,
            }),
            file('File:Two cruise ships.jpg', { desc: `Another ship IMO ${OTHER_IMO}` }),
          ])
        );
      }
      if (search?.startsWith('"MEIN SCHIFF 6"')) {
        return json(
          pages([
            file('File:Mein Schiff 6 sunset.jpg', { desc: 'Mein Schiff 6 at sunset', cats: ['Sunsets'] }),
            file('File:Atlantic ocean sunset.jpg', { desc: 'Sea view' }),
          ])
        );
      }
      return json(pages([]));
    }
    if (url.hostname === 'upload.wikimedia.org' || url.hostname === 'live.staticflickr.com') {
      return new Response(new Uint8Array(4096).fill(7), { status: 200, headers: { 'content-type': 'image/jpeg' } });
    }
    return new Response('not found', { status: 404 });
  }) as unknown as typeof fetch;
}

describe('vessel photo agent helpers', () => {
  it('validates IMO check digits and finds IMO mentions', () => {
    expect(normalizeImo('IMO 9753193')).toBe('9753193');
    expect(normalizeImo('9753194')).toBeNull();
    expect(extractMentionedImos(`seen with IMO:${OTHER_IMO} and imo_${IMO}`).sort()).toEqual([OTHER_IMO, IMO].sort());
  });

  it('matches whole vessel names only', () => {
    expect(nameMatches('MS Mein Schiff 6 leaving Kiel', 'Mein Schiff 6')).toBe(true);
    expect(nameMatches('Mein Schiff 60', 'Mein Schiff 6')).toBe(false);
    expect(nameMatches('Atlantic Ocean', 'Atlantic Star')).toBe(false);
  });

  it('flags interiors, plans and models as not usable for hull modelling', () => {
    expect(classifyNonExterior('Main restaurant interior')).toBe('INTERIOR');
    expect(classifyNonExterior('Deck plan deck 5')).toBe('DRAWING_OR_MAP');
    expect(classifyNonExterior('Scale model at museum')).toBe('SCALE_MODEL');
    expect(classifyNonExterior('Starboard side profile at sea')).toBeNull();
  });
});

describe('vessel photo agent', () => {
  it('returns only photos tied to this IMO and rejects unrelated or unusable ones', async () => {
    const report = await runVesselPhotoAgent({ imo: IMO, name: 'Mein Schiff 6' }, { fetchImpl: buildFetch() });

    const verifiedTitles = report.verified.map((v) => v.title).sort();
    expect(verifiedTitles).toEqual(
      [
        'File:Cruise ships in Palma 2019.jpg',
        'File:Mein Schiff 6 Kiel.jpg',
        'File:Mein Schiff 6 broadside Heraklion.jpg',
      ].sort()
    );
    const kiel = report.verified.find((v) => v.title === 'File:Mein Schiff 6 Kiel.jpg')!;
    expect(kiel.evidence).toContain('wikidata_p18');
    const broadside = report.verified.find((v) => v.title.includes('broadside'))!;
    expect(broadside.evidence).toEqual(expect.arrayContaining(['commons_imo_category']));
    expect(broadside.angleTag).toBe('starboard_profile');
    // vision thumbnails must use a standard Commons step (non-standard widths return HTTP 400)
    expect(broadside.visionUrl).toMatch(/\/500px-/);

    const reasons = Object.fromEntries(report.rejected.map((r) => [r.title, r.reason]));
    expect(reasons['File:Atlantic ocean sunset.jpg']).toBe('NO_IDENTITY_EVIDENCE');
    expect(reasons['File:Mein Schiff 6 sunset.jpg']).toBe('NAME_ONLY_NOT_PROOF_OF_IDENTITY');
    expect(reasons['File:Mein Schiff 6 restaurant interior.jpg']).toMatch(/^NOT_EXTERIOR_HULL_INTERIOR/);
    expect(reasons['File:Mein Schiff 6 funnel.jpg']).toMatch(/^LOW_RESOLUTION|^NOT_LANDSCAPE/);
    expect(reasons['File:Two cruise ships.jpg']).toBe(`OTHER_VESSEL_IMO_${OTHER_IMO}`);
    expect(report.visionChecked).toBe(false);
    expect(report.steps.find((s) => s.step === 'vision_resnet50')?.status).toBe('skipped');
  });

  it('drops photos the vision model does not see a ship in', async () => {
    const ai = {
      run: vi.fn(async (_model: string, inputs: Record<string, unknown>) => {
        expect(Array.isArray(inputs.image)).toBe(true);
        const n = ai.run.mock.calls.length;
        return n === 1
          ? [{ label: 'CONTAINER SHIP', score: 0.71 }, { label: 'LINER', score: 0.12 }]
          : [{ label: 'PALACE', score: 0.6 }, { label: 'CASTLE', score: 0.2 }];
      }),
    };
    const agent = new VesselPhotoAgent({ fetchImpl: buildFetch(), ai, maxVisionChecks: 2 });
    const report = await agent.run({ imo: IMO, name: 'Mein Schiff 6' });
    expect(report.visionChecked).toBe(true);
    expect(report.verified).toHaveLength(1);
    expect(report.verified[0].evidence).toContain('vision_ship');
    expect(report.rejected.some((r) => r.reason === 'VISION_NO_SHIP_PALACE')).toBe(true);
  });

  it('falls back to the full thumbnail when the small vision rendition cannot be fetched', async () => {
    const base = buildFetch();
    const seen: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = String(input);
      if (u.includes('upload.wikimedia.org')) seen.push(u);
      if (u.includes('/500px-')) return new Response('bad width', { status: 400 });
      return base(input, init);
    }) as unknown as typeof fetch;
    const ai = { run: vi.fn(async () => [{ label: 'container ship', score: 0.9 }]) };
    const report = await new VesselPhotoAgent({ fetchImpl, ai, maxVisionChecks: 1 }).run({ imo: IMO });
    expect(report.visionChecked).toBe(true);
    expect(seen.some((u) => u.includes('/1280px-'))).toBe(true);
  });

  it('adds Openverse photos that carry the IMO, and skips non-commercial licences and Wikimedia copies', async () => {
    const openverse = [
      { title: `Mein Schiff 6 IMO ${IMO} off Mallorca`, url: 'https://live.staticflickr.com/1/a_b.jpg', width: 1024, height: 683, license: 'by-sa', license_version: '2.0', creator: 'shipfan', source: 'flickr', foreign_landing_url: 'https://www.flickr.com/photos/x/1' },
      { title: `Mein Schiff 6 IMO ${IMO} NC`, url: 'https://live.staticflickr.com/1/c_d.jpg', width: 1024, height: 683, license: 'by-nc', source: 'flickr' },
      { title: `Mein Schiff 6 IMO ${IMO} commons`, url: 'https://upload.wikimedia.org/x.jpg', width: 1024, height: 683, license: 'by', source: 'wikimedia' },
    ];
    const report = await runVesselPhotoAgent({ imo: IMO, name: 'Mein Schiff 6' }, { fetchImpl: buildFetch({ openverse }) });
    const ov = report.verified.filter((v) => v.sourceRegistry.startsWith('Openverse'));
    expect(ov.map((v) => v.title)).toEqual([`Mein Schiff 6 IMO ${IMO} off Mallorca`]);
    expect(ov[0].evidence).toContain('text_imo');
    expect(ov[0].licenseHint).toMatch(/BY-SA 2\.0 \(flickr, via Openverse\)/);
    expect(report.notices.join(' ')).toMatch(/Openverse/);
  });

  it('accepts an exact-name photo only when the name is unique on Wikidata AND vision sees a ship', async () => {
    const openverse = [
      { title: 'Mein Schiff 6 leaving Palma', url: 'https://live.staticflickr.com/2/e_f.jpg', width: 1024, height: 640, license: 'cc0', source: 'flickr' },
    ];
    const unique = { uniqueNameItems: ['http://www.wikidata.org/entity/Q30000001'], openverse };
    // unique name but no vision available -> rejected
    const noVision = await runVesselPhotoAgent({ imo: IMO, name: 'Mein Schiff 6' }, { fetchImpl: buildFetch(unique) });
    expect(noVision.rejected.find((r) => r.title === 'Mein Schiff 6 leaving Palma')?.reason).toBe(
      'UNIQUE_NAME_NEEDS_VISION_CONFIRMATION'
    );
    // unique name + vision confirms a ship -> accepted
    const ai = { run: vi.fn(async () => [{ label: 'liner, ocean liner', score: 0.9 }]) };
    const withVision = await new VesselPhotoAgent({ fetchImpl: buildFetch(unique), ai, maxVerified: 10 }).run({ imo: IMO, name: 'Mein Schiff 6' });
    const hit = withVision.verified.find((v) => v.title === 'Mein Schiff 6 leaving Palma');
    expect(hit?.evidence).toEqual(expect.arrayContaining(['unique_name_match', 'vision_ship']));
    // reused name (two IMO ships on Wikidata) -> name alone never counts
    const reused = await new VesselPhotoAgent({ fetchImpl: buildFetch({ openverse }), ai, maxVerified: 10 }).run({ imo: IMO, name: 'Mein Schiff 6' });
    expect(reused.rejected.find((r) => r.title === 'Mein Schiff 6 leaving Palma')?.reason).toBe('NAME_ONLY_NOT_PROOF_OF_IDENTITY');
  });

  it('authenticates to Openverse with client credentials when configured, and reports 429 otherwise', async () => {
    const base = buildFetch();
    const seenAuth: Array<string | null> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = new URL(String(input));
      if (u.hostname === 'api.openverse.org' && u.pathname.endsWith('/auth_tokens/token/')) {
        expect(String(init?.body)).toContain('grant_type=client_credentials');
        return json({ access_token: 'tok123', expires_in: 3600 });
      }
      if (u.hostname === 'api.openverse.org') {
        const h = new Headers(init?.headers);
        seenAuth.push(h.get('Authorization'));
        return h.get('Authorization') ? json({ results: [] }) : new Response('slow down', { status: 429 });
      }
      return base(input, init);
    }) as unknown as typeof fetch;
    const anon = await runVesselPhotoAgent({ imo: IMO }, { fetchImpl });
    const anonStep = anon.steps.find((st) => st.step === 'openverse_search_imo')!;
    expect(anonStep.status).toBe('error');
    expect(anonStep.detail).toMatch(/HTTP 429.*OPENVERSE_CLIENT_ID/);
    const authed = await runVesselPhotoAgent(
      { imo: IMO },
      { fetchImpl, openverseClientId: 'id', openverseClientSecret: 'secret' }
    );
    expect(authed.steps.find((st) => st.step === 'openverse_search_imo')!.status).toBe('empty');
    expect(seenAuth).toContain('Bearer tok123');
  });

  it('ignores a Wikidata item found by MMSI that belongs to a different IMO', async () => {
    const agent = new VesselPhotoAgent({
      fetchImpl: buildFetch({
        wikidataRows: [
          {
            item: { value: 'http://www.wikidata.org/entity/Q1' },
            imo: { value: OTHER_IMO },
            mmsi: { value: '248513000' },
          },
        ],
      }),
    });
    expect(await agent.resolveWikidata(IMO, '248513000')).toBeNull();
  });

  it('returns nothing verified when no source ties a photo to the ship', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.hostname === 'query.wikidata.org') return json({ results: { bindings: [] } });
      if (url.searchParams.get('gcmtitle')) return json(pages([]));
      return json(pages([file('File:Random harbour.jpg', { desc: 'Boats in a harbour' })]));
    }) as unknown as typeof fetch;
    const report = await runVesselPhotoAgent({ imo: IMO, name: 'Random' }, { fetchImpl });
    expect(report.verified).toHaveLength(0);
    expect(report.rejected.length).toBeGreaterThan(0);
  });
});
