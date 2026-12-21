import { describe, expect, it, vi } from 'vitest';
import { onRequestGet } from '../../functions/api/v1/fleet/imo/[imo]/identity';
import { VesselIdentityReplySchema } from '../../src/contracts/vesselIdentity';

const ctx = (imo: string) => ({ request: new Request(`https://x/api/v1/fleet/imo/${imo}/identity`), env: {}, params: { imo } }) as never;

describe('IMO identity endpoint', () => {
  it('rejects a bad check digit', async () => {
    const res = await onRequestGet(ctx('1234568'));
    expect(res.status).toBe(422);
  });

  it('returns nulls, never invented values, when no source knows the IMO', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ results: { bindings: [] } }), { status: 200 }));
    const res = await onRequestGet(ctx('9074729'));
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.found).toBe(false);
    expect(body.name).toBeNull();
    expect(body.loaMm).toBeNull();
    vi.unstubAllGlobals();
  });

  it('matches the ship in the US Coast Guard PSIX register and Digitraffic by IMO when Wikidata has nothing', async () => {
    const esc = (x: string) => x.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const soap = (op: string, inner: string) =>
      `<?xml version="1.0"?><soap:Envelope><soap:Body><${op}Response><${op}Result>${esc(inner)}</${op}Result></${op}Response></soap:Body></soap:Envelope>`;
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const u = String(url);
      calls.push(u);
      if (u.includes('cgmix.uscg.mil')) {
        const action = String((init!.headers as Record<string, string>).SOAPAction);
        if (action.includes('getVesselSummaryXMLString')) {
          return new Response(
            soap(
              'getVesselSummaryXMLString',
              '<NewDataSet><Table><VesselID>111</VesselID><VesselName>OTHER</VesselName><Identification>9000001</Identification></Table>' +
                '<Table><VesselID>4242</VesselID><VesselName>MEIN SCHIFF 5</VesselName><Identification>9753193</Identification><VesselCallSign>9HA4569</VesselCallSign><ServiceType>Passenger Ship</ServiceType><CountryLookupName>MALTA</CountryLookupName><ConstructionCompletedYear>2016</ConstructionCompletedYear></Table></NewDataSet>'
            ),
            { status: 200 }
          );
        }
        if (action.includes('getVesselDimensionsXMLString')) {
          return new Response(
            soap(
              'getVesselDimensionsXMLString',
              '<NewDataSet><Table><VesselID>4242</VesselID><DimensionTypeLookupName>Registered</DimensionTypeLookupName><LengthInFeet>900</LengthInFeet><BreadthInFeet>117</BreadthInFeet></Table>' +
                '<Table><VesselID>4242</VesselID><DimensionTypeLookupName>Overall</DimensionTypeLookupName><LengthInFeet>964.6</LengthInFeet><BreadthInFeet>117.5</BreadthInFeet></Table></NewDataSet>'
            ),
            { status: 200 }
          );
        }
        if (action.includes('getVesselTonnageXMLString')) {
          return new Response(
            soap(
              'getVesselTonnageXMLString',
              '<NewDataSet><Table><VesselID>4242</VesselID><MeasureOfWeight>98811</MeasureOfWeight><TonnageTypeLookupName>Gross Tonnage (ITC)</TonnageTypeLookupName></Table></NewDataSet>'
            ),
            { status: 200 }
          );
        }
      }
      if (u === 'https://meri.digitraffic.fi/api/ais/v1/vessels') {
        return new Response(JSON.stringify([{ mmsi: 1, imo: 9000001 }, { mmsi: 248514000, imo: 9753193, name: 'MEIN SCHIFF 5', callSign: '9HA4569', draught: 80 }]), { status: 200 });
      }
      if (u === 'https://meri.digitraffic.fi/api/ais/v1/vessels/248514000') {
        return new Response(JSON.stringify({ mmsi: 248514000, imo: 9753193, name: 'MEIN SCHIFF 5', draught: 80, referencePointA: 250, referencePointB: 45, referencePointC: 18, referencePointD: 18 }), { status: 200 });
      }
      return new Response(JSON.stringify({ results: { bindings: [] } }), { status: 200 });
    });
    const res = await onRequestGet(ctx('9753193'));
    const body = (await res.json()) as Record<string, any>;
    vi.unstubAllGlobals();
    // Prompt 18.2: the reply matches the contract the ship form reads it with.
    expect(VesselIdentityReplySchema.safeParse(body).error).toBeUndefined();
    expect(body.found).toBe(true);
    expect(body.name).toBe('MEIN SCHIFF 5');
    expect(body.mmsi).toBe(248514000);
    expect(body.flagName).toBe('MALTA');
    expect(body.buildYear).toBe(2016);
    expect(body.grossTonnage).toBe(98811);
    expect(body.loaMm).toBe(Math.round(964.6 * 304.8)); // the overall length, not the registered one
    expect(body.beamMm).toBe(Math.round(117.5 * 304.8));
    expect(body.draftMm).toBe(8000);
    expect(body.sources.map((s: { id: string }) => s.id)).toEqual(['uscg-psix', 'digitraffic-ais']);
    expect(calls.some((c) => c.includes('cgmix.uscg.mil'))).toBe(true);
  });
});

