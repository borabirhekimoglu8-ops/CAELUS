import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildOverpassQuery, foldName, haversineKm, onRequestGet } from '../../functions/api/v1/agencies';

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
});
