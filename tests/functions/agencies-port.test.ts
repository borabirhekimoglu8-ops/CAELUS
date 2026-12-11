import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildOverpassQuery, foldName, geocodeAddress, haversineKm, onRequestGet } from '../../functions/api/v1/agencies';
import { agentsToGeoJson, sortAgents } from '../../src/map/PortAgentsMapLayer';

const ports = {
  ports: [
    { unlocode: 'FRMRS', name: 'Marseille', country: 'FR', lat: 43.3, lon: 5.37 },
    { unlocode: 'TRMER', name: 'Mersin', country: 'TR', lat: 36.8, lon: 34.63 },
  ],
};
const assets = { fetch: async () => new Response(JSON.stringify(ports), { status: 200, headers: { 'content-type': 'application/json' } }) };
const ctx = (qs: string) =>
  ({ request: new Request(`https://x/api/v1/agencies?${qs}`), env: { ASSETS: assets }, params: {} }) as never;

afterEach(() => vi.unstubAllGlobals());

describe('port agency agent', () => {
  it('folds Turkish and French names for matching', () => {
    expect(foldName('İSTANBUL')).toBe(foldName('Istanbul'));
    expect(foldName('Gemi Acenteliği')).toBe('gemi acenteligi');
    expect(foldName('Société Maritime')).toBe('societe maritime');
  });

  it('measures distance in km', () => {
    expect(haversineKm(36.8, 34.63, 36.8, 34.63)).toBe(0);
    const d = haversineKm(36.8, 34.63, 36.9, 34.63);
    expect(d).toBeGreaterThan(11);
    expect(d).toBeLessThan(11.2);
  });

  it('asks the map for ship agents, maritime offices and chandlers around the port, with local words', () => {
    const q = buildOverpassQuery(36.8, 34.63, 'TR');
    expect(q).toContain('around:30000,36.8,34.63');
    expect(q).toContain('shipping_agent');
    expect(q).toContain('ship_chandler');
    expect(q).toContain('denizcilik');
  });

  it('merges map and official register records, puts port firms first and fabricates nothing', async () => {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const u = String(input instanceof Request ? input.url : input);
      if (u.includes('overpass-api.de')) {
        return new Response(
          JSON.stringify({
            elements: [
              { type: 'node', id: 1, lat: 43.31, lon: 5.36, tags: { office: 'shipping_agent', name: 'Agence Maritime Test', phone: '+33 4 00 00 00 00' } },
              { type: 'node', id: 2, lat: 43.2, lon: 5.5, tags: { shop: 'ship_chandler', name: 'Avitaillement Sud' } },
            ],
          }),
          { status: 200 }
        );
      }
      if (u.includes('recherche-entreprises.api.gouv.fr')) {
        return new Response(
          JSON.stringify({
            results: u.includes('page=1')
              ? [
                  {
                    siren: '123456789',
                    nom_complet: 'CONSIGNATION PHOCEENNE',
                    date_creation: '1998-04-01',
                    activite_principale: '52.22Z',
                    matching_etablissements: [
                      { adresse: '1 QUAI DU PORT 13002 MARSEILLE', latitude: '43.30', longitude: '5.37', libelle_commune: 'MARSEILLE', siret: '12345678900011' },
                    ],
                  },
                  // same firm as the map record: must not be listed twice
                  { siren: '987654321', nom_complet: 'AGENCE MARITIME TEST', matching_etablissements: [{ latitude: '43.31', longitude: '5.36' }] },
                ]
              : [],
          }),
          { status: 200 }
        );
      }
      if (u.includes('api.gleif.org')) return new Response(JSON.stringify({ data: [] }), { status: 200 });
      return new Response('{}', { status: 404 });
    });

    const res = await onRequestGet(ctx('unlocode=FRMRS&limit=100'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      items: Array<{ legal_name: string; registry_sources: string[]; distance_km: number | null; in_port_area: boolean; ops_phone_24_7: string | null }>;
      in_port_area_count: number;
      registry_sources_queried: Array<{ id: string; records: number }>;
    };
    const names = body.items.map((i) => i.legal_name.toUpperCase());
    expect(names.filter((n) => n.includes('AGENCE MARITIME TEST'))).toHaveLength(1);
    expect(names).toContain('CONSIGNATION PHOCEENNE');
    expect(body.items.every((i) => i.in_port_area)).toBe(true);
    expect(body.in_port_area_count).toBe(body.items.length);
    // nearest first
    const d = body.items.map((i) => i.distance_km ?? Infinity);
    expect([...d].sort((a, b) => a - b)).toEqual(d);
    const sirene = body.items.find((i) => i.legal_name.toUpperCase() === 'CONSIGNATION PHOCEENNE')!;
    expect(sirene.registry_sources).toContain('FR_SIRENE_NAF_5222Z');
    expect(sirene.ops_phone_24_7).toBeNull();
    expect(body.registry_sources_queried.map((s) => s.id)).toEqual(
      expect.arrayContaining(['OPENSTREETMAP_OVERPASS_30KM', 'FR_SIRENE_NAF_5222Z', 'GLEIF_LEI_API_V1'])
    );
  });

  it('returns an empty list, not invented agents, when every source is unreachable', async () => {
    vi.stubGlobal('fetch', async () => new Response('down', { status: 503 }));
    const res = await onRequestGet(ctx('unlocode=TRMER'));
    const body = (await res.json()) as { items: unknown[] };
    expect(body.items).toEqual([]);
  });

  it('needs a port or country', async () => {
    expect((await onRequestGet(ctx(''))).status).toBe(400);
  });

  it('places a registered address on the map only at street level and within 30 km of the port', async () => {
    const gleif = {
      data: [
        { id: 'LEI1', attributes: { lei: 'LEI1', entity: { legalName: { name: 'Akdeniz Denizcilik A.S.' }, legalAddress: { addressLines: ['Liman Cad. 5'], city: 'Akdeniz', country: 'TR' } } } },
        { id: 'LEI2', attributes: { lei: 'LEI2', entity: { legalName: { name: 'Uzak Gemicilik A.S.' }, legalAddress: { addressLines: ['Bagdat Cad. 1'], city: 'Istanbul', country: 'TR' } } } },
        { id: 'LEI3', attributes: { lei: 'LEI3', entity: { legalName: { name: 'Sehir Denizcilik' }, legalAddress: { addressLines: ['Bilinmeyen'], city: 'Mersin', country: 'TR' } } } },
      ],
    };
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const u = decodeURIComponent(String(input instanceof Request ? input.url : input));
      if (u.includes('api.gleif.org')) return new Response(JSON.stringify(u.includes('fulltext]=denizcilik') ? gleif : { data: [] }), { status: 200 });
      if (u.includes('photon.komoot.io')) {
        if (u.includes('Liman Cad')) return new Response(JSON.stringify({ features: [{ geometry: { coordinates: [34.64, 36.79] }, properties: { type: 'street', countrycode: 'TR' } }] }), { status: 200 });
        if (u.includes('Bagdat')) return new Response(JSON.stringify({ features: [{ geometry: { coordinates: [29.06, 40.97] }, properties: { type: 'street', countrycode: 'TR' } }] }), { status: 200 });
        // only a city centroid: must not become a marker
        return new Response(JSON.stringify({ features: [{ geometry: { coordinates: [34.63, 36.8] }, properties: { type: 'city', countrycode: 'TR' } }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ elements: [] }), { status: 200 });
    });
    const res = await onRequestGet(ctx('unlocode=TRMER&limit=100'));
    const body = (await res.json()) as {
      items: Array<{ legal_name: string; lat: number | null; in_port_area: boolean; geo_source: string | null; distance_km: number | null }>;
      placed_count: number;
    };
    const by = (n: string) => body.items.find((i) => i.legal_name === n)!;
    expect(by('Akdeniz Denizcilik A.S.').geo_source).toBe('address_geocoded');
    expect(by('Akdeniz Denizcilik A.S.').in_port_area).toBe(true);
    expect(by('Akdeniz Denizcilik A.S.').distance_km).toBeLessThan(2);
    expect(by('Uzak Gemicilik A.S.').lat).toBeNull();
    expect(by('Uzak Gemicilik A.S.').in_port_area).toBe(false);
    expect(by('Sehir Denizcilik').lat).toBeNull();
    expect(by('Sehir Denizcilik').in_port_area).toBe(true); // registered in the port city, but no precise position
    expect(body.placed_count).toBe(1);
    expect(body.items[0].legal_name).toBe('Akdeniz Denizcilik A.S.');
  });

  it('uses the official French address base and rejects weak matches', async () => {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const u = String(input);
      expect(u).toContain('api-adresse.data.gouv.fr');
      return new Response(
        JSON.stringify({ features: [{ geometry: { coordinates: [5.36, 43.3] }, properties: { score: u.includes('QUAI') ? 0.9 : 0.3, type: 'housenumber' } }] }),
        { status: 200 }
      );
    });
    expect(await geocodeAddress('1 QUAI DU PORT 13002 MARSEILLE', 'FR', { lat: 43.3, lon: 5.37 })).toMatchObject({ lat: 43.3, lon: 5.36 });
    expect(await geocodeAddress('quelque part en France', 'FR', { lat: 43.3, lon: 5.37 })).toBeNull();
  });
});

describe('port agents on the map', () => {
  const row = (id: string, o: Record<string, unknown>) =>
    ({ agency_id: id, legal_name: id, website_url: null, ops_phone_24_7: null, ops_email: null, physical_address: null, source_url: 'https://x', registry_sources: [], ...o }) as never;

  it('draws only firms with a position', () => {
    const fc = agentsToGeoJson([row('a', { lat: 36.8, lon: 34.6, geo_source: 'source_position' }), row('b', { lat: null, lon: null })]);
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0].geometry).toEqual({ type: 'Point', coordinates: [34.6, 36.8] });
  });

  it('compares competitors by distance, founding year or published contacts', () => {
    const rows = [
      row('near', { distance_km: 1, founded_year: 2015 }),
      row('old', { distance_km: 5, founded_year: 1972, ops_phone_24_7: '+90', ops_email: 'a@b', website_url: 'x.com' }),
      row('none', { distance_km: null }),
    ];
    expect(sortAgents(rows, 'distance').map((r: { agency_id: string }) => r.agency_id)).toEqual(['near', 'old', 'none']);
    expect(sortAgents(rows, 'founded').map((r: { agency_id: string }) => r.agency_id)).toEqual(['old', 'near', 'none']);
    expect(sortAgents(rows, 'contacts')[0]).toMatchObject({ agency_id: 'old' });
  });
});
