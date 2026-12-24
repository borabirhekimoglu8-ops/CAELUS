import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMPANY_PROVIDED_LABEL,
  applyClaimedContactEdits,
  buildClaimVerificationToken,
  buildLocalLanguageSearchTerms,
  canUserRateAgent,
  computeDerivedPortViews,
  detectPortServiceDwell,
  evaluateEntityEvidence,
  extractLineupRows,
  proposeLineupExtractor,
  verifyClaimTokenInDnsTxt,
  verifyClaimTokenInHtmlMeta,
  type EvidenceItem,
  type PortEntityRecord,
} from '../../src/domain/entities/evidenceChain';
import {
  APPROVED_LINEUP_CONFIGS,
  getApprovedLineupConfig,
} from '../../src/domain/entities/lineupConfigs';
import { fetchPortLineupEvidence } from '../../functions/api/v1/entities/_sources/lineups';
import {
  ENTITIES_EVIDENCE_SCHEMA_SQL,
  entitiesSchemaStatements,
} from '../../functions/api/v1/entities/_schema';
import { parseItuMarsCoastStationsHtml } from '../../functions/api/v1/entities/_sources/ituMars';
import { parseFonasbaMembershipHtml } from '../../functions/api/v1/entities/_sources/fonasba';
import { extractDocumentEvidence } from '../../functions/api/v1/entities/_sources/documentsEvidence';
import {
  buildPortEntitiesPayload,
  handleEntitiesApi,
  verifyLiveProfileClaim,
} from '../../functions/api/v1/entities/router';

const FIXED_NOW_MS = Date.UTC(2026, 11, 14, 12, 0, 0);
const FIXED_NOW_ISO = new Date(FIXED_NOW_MS).toISOString();

function makeEv(
  kind: EvidenceItem['kind'],
  daysAgo: number,
  url = 'https://example.org/source'
): EvidenceItem {
  const ts = new Date(FIXED_NOW_MS - daysAgo * 86_400_000).toISOString();
  return {
    id: `ev-${kind}-${daysAgo}-${Math.random().toString(36).slice(2, 7)}`,
    entity_id: 'ent-1',
    kind,
    source_url: url,
    observed_utc: ts,
    detail: {},
  };
}

describe('Task 09 — D1 schema parity (0002_port_entities_evidence.sql)', () => {
  it('keeps runtime _schema.ts identical to db/d1/0002_port_entities_evidence.sql', () => {
    const sqlPath = path.resolve(process.cwd(), 'db/d1/0002_port_entities_evidence.sql');
    const diskSql = fs.readFileSync(sqlPath, 'utf8').replace(/\r\n/g, '\n');
    const memSql = ENTITIES_EVIDENCE_SCHEMA_SQL.replace(/\r\n/g, '\n');
    expect(memSql).toBe(diskSql);

    const stmts = entitiesSchemaStatements();
    expect(stmts.length).toBeGreaterThanOrEqual(10);
    expect(stmts.some((s) => s.includes('CREATE TABLE IF NOT EXISTS entities'))).toBe(true);
    expect(stmts.some((s) => s.includes('CREATE TABLE IF NOT EXISTS evidence'))).toBe(true);
    expect(stmts.some((s) => s.includes('CREATE TABLE IF NOT EXISTS agent_ratings'))).toBe(true);
  });
});

describe('Task 09 — Core evidence rule & 180-day decay', () => {
  it('NEVER verifies an entity with map-only evidence', () => {
    const mapOnly = [
      makeEv('map', 1, 'https://overpass-api.de/node/1'),
      makeEv('map', 2, 'https://overpass-api.de/node/2'),
      makeEv('map', 3, 'https://overpass-api.de/node/3'),
    ];
    const verdict = evaluateEntityEvidence(mapOnly, FIXED_NOW_MS);
    expect(verdict.verified).toBe(false);
    expect(verdict.status).toBe('unverified');
    expect(verdict.reason).toBe('map_only_never_verified');
  });

  it('requires >= 2 independent kinds AND at least one activity or document', () => {
    // Only 1 kind (even if activity) -> NOT verified
    const activityOnly = evaluateEntityEvidence([makeEv('activity', 2)], FIXED_NOW_MS);
    expect(activityOnly.verified).toBe(false);
    expect(activityOnly.reason).toBe('needs_second_independent_kind');

    // 2 kinds (registry + association) but NO activity or document -> NOT verified
    const staticTwo = evaluateEntityEvidence(
      [makeEv('registry', 5), makeEv('association', 3)],
      FIXED_NOW_MS
    );
    expect(staticTwo.verified).toBe(false);
    expect(staticTwo.reason).toBe('needs_activity_or_document_evidence');

    // 2 kinds including activity, fresh -> VERIFIED
    const activeVerified = evaluateEntityEvidence(
      [makeEv('registry', 20), makeEv('activity', 4)],
      FIXED_NOW_MS
    );
    expect(activeVerified.verified).toBe(true);
    expect(activeVerified.status).toBe('verified');
    expect(activeVerified.faded).toBe(false);

    // 2 kinds including document, fresh -> VERIFIED
    const docVerified = evaluateEntityEvidence(
      [makeEv('association', 10), makeEv('document', 12)],
      FIXED_NOW_MS
    );
    expect(docVerified.verified).toBe(true);
    expect(docVerified.status).toBe('verified');
  });

  it('fades entities whose newest evidence is older than 180 days with "last evidence N days ago"', () => {
    const stale = evaluateEntityEvidence(
      [makeEv('registry', 220), makeEv('activity', 195)],
      FIXED_NOW_MS
    );
    expect(stale.verified).toBe(false);
    expect(stale.status).toBe('stale');
    expect(stale.faded).toBe(true);
    expect(stale.daysSinceNewest).toBe(195);
    expect(stale.decayLabel).toBe('last evidence 195 days ago');

    // Exactly 180 days is still inside the boundary
    const boundary = evaluateEntityEvidence(
      [makeEv('registry', 200), makeEv('activity', 180)],
      FIXED_NOW_MS
    );
    expect(boundary.verified).toBe(true);
    expect(boundary.faded).toBe(false);
  });
});

describe('Task 09 — AIS service vessel dwell detection (types 50/51/52/53/55)', () => {
  it('detects tugs, pilots, SAR and law enforcement dwelling >= 5 distinct days in 30 and flags unknown operators honestly', () => {
    const port = { unlocode: 'TRMER', lat: 36.795, lon: 34.635 };
    const mkObs = (
      mmsi: string,
      vesselName: string,
      shipType: number,
      daysBack: number[],
      operatorName?: string | null,
      lat = 36.796,
      lon = 34.636
    ) =>
      daysBack.map((d) => ({
        mmsi,
        vesselName,
        shipType,
        lat,
        lon,
        observedUtc: new Date(FIXED_NOW_MS - d * 86_400_000).toISOString(),
        operatorName: operatorName ?? null,
        sourceUrl: 'https://openwaters.io/ais',
      }));

    const observations = [
      // Tug dwelling 6 distinct days, operator unknown -> honest fallback name
      ...mkObs('271000101', 'MERSIN TUG 1', 52, [1, 3, 5, 7, 10, 14], null),
      // Pilot boat dwelling 5 distinct days, known operator
      ...mkObs('271000202', 'KILAVUZ 4', 50, [2, 4, 6, 8, 12], 'KEGM Pilotage Mersin'),
      // Coast guard / law enforcement dwelling 5 distinct days
      ...mkObs('271000303', 'TCSG 309', 55, [1, 2, 3, 4, 5], 'Turkish Coast Guard Command'),
      // Tug dwelling only 4 distinct days -> below threshold
      ...mkObs('271000404', 'SHORT VISIT TUG', 52, [1, 2, 3, 4], 'Temp Tug Co'),
      // Cargo ship (type 70) dwelling 8 days -> ignored (not a service type)
      ...mkObs('271000505', 'BULK TRADER', 70, [1, 2, 3, 4, 5, 6, 7, 8], 'Some Owner'),
      // Tug outside port radius (50 km away) -> ignored
      ...mkObs('271000606', 'DISTANT TUG', 52, [1, 2, 3, 4, 5, 6], 'Far Tug', 37.4, 34.6),
    ];

    const detections = detectPortServiceDwell(observations, port, { nowMs: FIXED_NOW_MS });
    expect(detections).toHaveLength(3);

    const unknownTug = detections.find((d) => d.mmsi === '271000101');
    expect(unknownTug?.entityKind).toBe('tug');
    expect(unknownTug?.operatorKnown).toBe(false);
    expect(unknownTug?.entityName).toBe('tug operator unknown, vessel name MERSIN TUG 1');
    expect(unknownTug?.evidence.kind).toBe('activity');
    expect(unknownTug?.distinctDays).toBe(6);

    const pilot = detections.find((d) => d.mmsi === '271000202');
    expect(pilot?.entityKind).toBe('pilot');
    expect(pilot?.entityName).toBe('KEGM Pilotage Mersin');

    const cg = detections.find((d) => d.mmsi === '271000303');
    expect(cg?.entityKind).toBe('authority');
  });
});

describe('Task 09 — Port line-up extractors (11 approved configs + saved fixtures + human-approval gate)', () => {
  it('ships 11 approved port line-up configs under data/lineups/ with documented terms & licences', () => {
    expect(APPROVED_LINEUP_CONFIGS).toHaveLength(11);
    for (const cfg of APPROVED_LINEUP_CONFIGS) {
      expect(cfg.approved).toBe(true);
      expect(cfg.sourceUrl).toMatch(/^https:\/\//);
      expect(cfg.termsNote.length).toBeGreaterThan(15);
      expect(cfg.licence.length).toBeGreaterThan(3);
      const filePath = path.resolve(process.cwd(), 'data/lineups', `${cfg.unlocode}.json`);
      expect(fs.existsSync(filePath)).toBe(true);
    }
  });

  it('extracts vessel, IMO, shipping agent and terminal from saved Santos (BRSSZ) HTML fixture', () => {
    const brConfig = getApprovedLineupConfig('BRSSZ');
    expect(brConfig).not.toBeNull();
    const santosHtmlFixture = `
      <table>
        <thead><tr>
          <th>NavioShip</th><th>BandeiraFlag</th><th>Com/Len</th><th>Nav</th><th>Cheg/Arrival</th>
          <th>Carimbo</th><th>AgênciaOffice</th><th>Operaç</th><th>Mercadoria</th><th>Peso</th>
          <th>Viagem</th><th>DUV</th><th>P</th><th>Terminal</th><th>IMO</th>
        </tr></thead>
        <tbody>
          <tr>
            <td>CLARITY</td><td>LIBERIANA</td><td>183</td><td>Cabo</td><td>16/12/2026 08:00:00</td>
            <td>4830-5</td><td>CONE SUL AGENCIA DE NAVEGAÇÃO S/C LTDA.</td><td>EMB</td><td>OLEO DIESEL</td><td>25000</td>
            <td>5011</td><td>509562026</td><td>B</td><td>ALAMOA</td><td>09416381</td>
          </tr>
          <tr>
            <td>AKTEA</td><td>MALTESA</td><td>183</td><td>Cabo</td><td>17/12/2026 12:00:00</td>
            <td>4831-0</td><td>WILSON SONS AGENCIA MARITIMA</td><td>DESC</td><td>CARGA GERAL</td><td>14000</td>
            <td>5012</td><td>509562027</td><td>B</td><td>SBT</td><td>09326512</td>
          </tr>
        </tbody>
      </table>
    `;
    const rows = extractLineupRows(brConfig!, santosHtmlFixture, FIXED_NOW_ISO);
    expect(rows).toHaveLength(2);
    expect(rows[0].vesselName).toBe('CLARITY');
    expect(rows[0].imo).toBe('9416381');
    expect(rows[0].agentName).toBe('CONE SUL AGENCIA DE NAVEGAÇÃO S/C LTDA.');
    expect(rows[0].terminal).toBe('ALAMOA');
    expect(rows[0].etaUtc).toBe('2026-12-16T08:00:00.000Z');
  });

  it('extracts agent & operator from saved Helsinki (FIHEL) Digitraffic JSON fixture', () => {
    const fiConfig = getApprovedLineupConfig('FIHEL');
    expect(fiConfig).not.toBeNull();
    const fiJsonFixture = {
      portCalls: [
        {
          vesselName: 'Finnbreeze',
          imoLloyds: 9468889,
          mmsi: 230617000,
          portToVisit: 'FIHEL',
          prevPort: 'DETRV',
          nextPort: 'DETRV',
          portCallTimestamp: '2026-12-16T06:00:00.000Z',
          agentInfo: [
            { name: 'Finnsteve Oy Ab', role: 1 },
            { name: 'Finnlines Oyj', role: 2 },
          ],
          portAreaDetails: [{ berthName: 'Vuosaari B1' }],
        },
      ],
    };
    const rows = extractLineupRows(fiConfig!, fiJsonFixture, FIXED_NOW_ISO);
    expect(rows).toHaveLength(1);
    expect(rows[0].vesselName).toBe('Finnbreeze');
    expect(rows[0].imo).toBe('9468889');
    expect(rows[0].agentName).toBe('Finnsteve Oy Ab');
    expect(rows[0].operatorName).toBe('Finnlines Oyj');
    expect(rows[0].terminal).toBe('Vuosaari B1');
  });

  it('reads agent, ship and berth from the Barcelona open data CSV (saved shape, 24 December 2026)', async () => {
    const config = getApprovedLineupConfig('ESBCN');
    const header = 'ANYESCALA,TERMINALCODI,VAIXELLBANDERACODI,ETD,VAIXELLNOM,CALAT_METRES,TERMINALNOM,ETAHORA,ETAUTC,MOLLCODI,MMSI,IMO,PORTORIGENNOM,PORTDESTINOM,ETA,CONSIGNATARI,NAVIERA';
    const quoted = (cells: string[]) => cells.map((c) => `"${c.replace(/"/g, '""')}"`).join(',');
    const row = (cells: Record<string, string>) => quoted(header.split(',').map((h) => cells[h] ?? ''));
    const csv = `\uFEFF${[
      quoted(header.split(',')),
      row({ VAIXELLNOM: 'SHIP ONE', CALAT_METRES: '5,95', TERMINALNOM: 'ADOSSAT/TERMINAL A', ETA: '2026-12-28 08:00:00', ETAUTC: '2026-12-28 07:00:00', IMO: '9187887', MMSI: '538012042', CONSIGNATARI: 'ALFASHIP MARITIME SERVICES SL ', NAVIERA: 'LINE, "THE" ONE' }),
      row({ VAIXELLNOM: 'SHIP TWO', ETAUTC: '2026-12-26 07:00:00', IMO: '9852468' }),
      row({ CONSIGNATARI: 'NO SHIP SL' }),
    ].join('\r\n')}\r\n`;
    const { calls, ok } = await fetchPortLineupEvidence('esbcn', { nowIso: FIXED_NOW_ISO, fetchFn: (async () => new Response(csv)) as typeof fetch });
    expect(ok).toBe(true);
    expect(calls).toHaveLength(2);
    // The port writes local time in ETA and UTC in ETAUTC; the UTC column is the one read.
    expect(calls[0]).toMatchObject({ vesselName: 'SHIP ONE', imo: '9187887', mmsi: '538012042', agentName: 'ALFASHIP MARITIME SERVICES SL', operatorName: 'LINE, "THE" ONE', terminal: 'ADOSSAT/TERMINAL A', etaUtc: '2026-12-28T07:00:00.000Z' });
    expect(calls[1]).toMatchObject({ agentName: null, operatorName: null, terminal: null });
    expect(config).toMatchObject({ licence: 'CC BY-SA 4.0', licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' });
    // An error page instead of the list is no list.
    expect(extractLineupRows(config!, '<html><body>503</body></html>', FIXED_NOW_ISO)).toEqual([]);
  });

  it('enforces human-approval gate on proposed line-up extractors', () => {
    const sampleHtml = `
      <table>
        <thead><tr><th>Vessel</th><th>IMO</th><th>Shipping Agent</th><th>ETA</th><th>Berth</th></tr></thead>
        <tbody><tr><td>NORDIC STAR</td><td>9321456</td><td>Nordic Port Agency</td><td>2026-12-17T10:00:00Z</td><td>Pier 4</td></tr></tbody>
      </table>
    `;
    const proposal = proposeLineupExtractor({
      unlocode: 'SEGVX',
      portName: 'Gothenburg',
      country: 'SE',
      sourceUrl: 'https://port.example/schedule',
      sampleBody: sampleHtml,
    });
    expect(proposal.status).toBe('pending_approval');
    expect(proposal.requiresHumanApproval).toBe(true);
    expect(proposal.config.approved).toBe(false);
    expect(proposal.samplePreviewRows).toBe(1);

    // Unapproved configs MUST extract 0 rows until explicitly approved by a human
    expect(extractLineupRows(proposal.config, sampleHtml, FIXED_NOW_ISO)).toHaveLength(0);
    // Once approved, extraction activates cleanly
    expect(
      extractLineupRows({ ...proposal.config, approved: true }, sampleHtml, FIXED_NOW_ISO)
    ).toHaveLength(1);
  });
});

describe('Task 09 — ITU MARS, FONASBA, consent-gated documents & local-language search', () => {
  it('parses ITU MARS coast station rows and FONASBA directory articles accurately', () => {
    const ituHtml = `
      <table>
        <tr><td>MERSIN TURK RADIO</td><td>TUR</td><td>002711000</td><td>DSC-WATCH, CP</td><td>03/07/2023</td></tr>
        <tr><td>PIRAEUS COAST RADIO</td><td>GRC</td><td>002371000</td><td>VTS, SAR</td><td>10/01/2025</td></tr>
      </table>
    `;
    const stations = parseItuMarsCoastStationsHtml(ituHtml);
    expect(stations).toHaveLength(2);
    expect(stations[0].stationName).toBe('MERSIN TURK RADIO');
    expect(stations[0].mmsi).toBe('002711000');

    const fonasbaHtml = `
      <article class='squ-member-info'>
        <h3>Türkiye</h3>
        <h2>Gemi Brokerleri Dernegi (GBD)</h2>
        <p>Tel: +90 216 000 0000<br />Email: <a href='mailto:info@gbd.org.tr'>info@gbd.org.tr</a><br />Web: <a href='http://https://www.gbd.org.tr/en/'>www.gbd.org.tr</a></p>
      </article>
    `;
    const members = parseFonasbaMembershipHtml(fonasbaHtml);
    expect(members).toHaveLength(1);
    expect(members[0].website).toBe('https://www.gbd.org.tr/en/');
  });

  it('extracts document evidence ONLY with explicit owner consent and preserves local-language terms', () => {
    const res = extractDocumentEvidence([
      {
        documentId: 'sof-1',
        documentType: 'SOF',
        unlocode: 'TRMER',
        countryIso2: 'TR',
        vesselName: 'MV ANATOLIA',
        imo: '9357597',
        callDateUtc: FIXED_NOW_ISO,
        rawText: 'STATEMENT OF FACTS\nShip Agent: Akdeniz Shipping Agency Ltd.\nBerth: MIP Berth 10',
        consentToShareEvidence: true,
      },
      {
        documentId: 'sof-private',
        documentType: 'DA',
        unlocode: 'TRMER',
        countryIso2: 'TR',
        vesselName: 'MV PRIVATE',
        callDateUtc: FIXED_NOW_ISO,
        rawText: 'Ship Agent: Confidential Unconsented Agent',
        consentToShareEvidence: false,
      },
    ]);
    expect(res.entities).toHaveLength(1);
    expect(res.entities[0].name).toBe('Akdeniz Shipping Agency Ltd.');
    expect(res.entities[0].evidence[0].kind).toBe('document');
    expect(res.callProofs).toHaveLength(1);

    const grTerms = buildLocalLanguageSearchTerms('GR', 'Piraeus');
    expect(grTerms[0].language).toBe('el');
    expect(grTerms[0].originalText).toContain('ναυτιλιακό πρακτορείο');
    expect(grTerms[0].englishTranslation).toContain('shipping agency');
    const cnTerms = buildLocalLanguageSearchTerms('CN', 'Shanghai');
    expect(cnTerms[0].language).toBe('zh');
    const saTerms = buildLocalLanguageSearchTerms('SA', 'Jeddah');
    expect(saTerms[0].language).toBe('ar');
  });
});

describe('Task 09 — Trust mechanisms (DNS TXT / meta claim verification & port-call rating gate)', () => {
  it('verifies DNS TXT and <meta name="caelus-verify"> profile claims without email and labels edits', async () => {
    const token = buildClaimVerificationToken('ent-mersin-1', 'comp-42', 'abc123');
    expect(token.startsWith('caelus-verify=')).toBe(true);

    expect(verifyClaimTokenInDnsTxt([`"v=spf1 include:mail.example"`, `"${token}"`], token)).toBe(true);
    expect(verifyClaimTokenInDnsTxt([`"other-record"`], token)).toBe(false);

    const htmlWithMeta = `<html><head><meta name="caelus-verify" content="${token}" /></head></html>`;
    expect(verifyClaimTokenInHtmlMeta(htmlWithMeta, token)).toBe(true);
    expect(verifyClaimTokenInHtmlMeta('<html><head><title>No tag</title></head></html>', token)).toBe(false);

    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('cloudflare-dns.com')) {
        return new Response(JSON.stringify({ Answer: [{ data: `"${token}"` }] }), { status: 200 });
      }
      return new Response(htmlWithMeta, { status: 200 });
    }) as typeof fetch;

    const dnsCheck = await verifyLiveProfileClaim({
      domain: 'akdenizagency.com.tr',
      method: 'dns_txt',
      token,
      fetchFn: mockFetch,
    });
    expect(dnsCheck.verified).toBe(true);

    const metaCheck = await verifyLiveProfileClaim({
      domain: 'akdenizagency.com.tr',
      method: 'meta_tag',
      token,
      fetchFn: mockFetch,
    });
    expect(metaCheck.verified).toBe(true);

    const claimedEntity: PortEntityRecord = {
      id: 'ent-mersin-1',
      kind: 'agent',
      name: 'Akdeniz Shipping Agency Ltd.',
      country: 'TR',
      unlocode: 'TRMER',
      website: 'https://akdenizagency.com.tr',
      lei: null,
      registry_ids: {},
      claimed_by_company_id: 'comp-42',
      evidence: [],
    };
    const edited = applyClaimedContactEdits(claimedEntity, 'comp-42', {
      phone: '+90 324 000 0000',
      email: 'ops@akdenizagency.com.tr',
    });
    expect(edited.claimed_edits?.source_label).toBe(COMPANY_PROVIDED_LABEL);
    expect(() =>
      applyClaimedContactEdits(claimedEntity, 'wrong-company', { phone: '000' })
    ).toThrow('ENTITY_NOT_CLAIMED_BY_COMPANY');
  });

  it('strictly gates ratings on an actual port call in user documents or line-up evidence', async () => {
    // Denied without proof
    const denied = canUserRateAgent({
      agentEntityId: 'ent-agent-1',
      agentName: 'Cone Sul Agencia',
      unlocode: 'BRSSZ',
      userDocumentCalls: [],
      lineupCalls: [],
    });
    expect(denied.allowed).toBe(false);
    expect(denied.reason).toBe('RATING_REQUIRES_VERIFIED_PORT_CALL');

    // HTTP endpoint returns 403 when unverified
    const deniedResp = await handleEntitiesApi(
      new Request('https://caelus.local/api/v1/entities/rate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity_id: 'ent-agent-1',
          agent_name: 'Cone Sul Agencia',
          unlocode: 'BRSSZ',
          user_id: 'user-1',
          rating: 5,
          user_document_calls: [],
          lineup_calls: [],
        }),
      }),
      {},
      '/api/v1/entities/rate'
    );
    expect(deniedResp?.status).toBe(403);

    // Allowed when backed by uploaded document OR port line-up
    const allowedDoc = canUserRateAgent({
      agentEntityId: 'ent-agent-1',
      agentName: 'Cone Sul Agencia',
      unlocode: 'BRSSZ',
      userDocumentCalls: [
        {
          unlocode: 'BRSSZ',
          agentName: 'Cone Sul Agencia',
          portCallRef: 'SOF:9416381',
          evidenceKind: 'document',
        },
      ],
      lineupCalls: [],
    });
    expect(allowedDoc.allowed).toBe(true);
    expect(allowedDoc.evidenceKind).toBe('document');

    const allowedResp = await handleEntitiesApi(
      new Request('https://caelus.local/api/v1/entities/rate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity_id: 'ent-agent-1',
          agent_name: 'Cone Sul Agencia',
          unlocode: 'BRSSZ',
          user_id: 'user-1',
          rating: 5,
          lineup_calls: [
            {
              unlocode: 'BRSSZ',
              agentName: 'Cone Sul Agencia',
              portCallRef: 'LINEUP:BRSSZ:CLARITY',
              evidenceKind: 'activity',
            },
          ],
        }),
      }),
      {},
      '/api/v1/entities/rate'
    );
    expect(allowedResp?.status).toBe(200);
  });
});

describe('Task 09 — Derived views (ranked agents, sales radar, competitors, authorities) & 5-port benchmark', () => {
  it('computes ranked agents with market share, Sales Radar alert, competitors, and ship authorities', () => {
    const e1: PortEntityRecord = {
      id: 'ag-1',
      kind: 'agent',
      name: 'Finnsteve Oy Ab',
      country: 'FI',
      unlocode: 'FIHEL',
      website: 'https://finnsteve.fi',
      lei: null,
      registry_ids: { fi_business_id: '0123456-7' },
      claimed_by_company_id: null,
      evidence: [makeEv('registry', 5), makeEv('activity', 1)],
    };
    const e2: PortEntityRecord = {
      id: 'ag-2',
      kind: 'agent',
      name: 'Map Only Office',
      country: 'FI',
      unlocode: 'FIHEL',
      website: null,
      lei: null,
      registry_ids: {},
      claimed_by_company_id: null,
      evidence: [makeEv('map', 1)],
    };
    const auth: PortEntityRecord = {
      id: 'auth-1',
      kind: 'authority',
      name: 'Helsinki VTS Radio',
      country: 'FI',
      unlocode: 'FIHEL',
      website: 'https://fintraffic.fi',
      lei: null,
      registry_ids: { coast_station_mmsi: '002300001' },
      claimed_by_company_id: null,
      evidence: [makeEv('radio_licence', 5), makeEv('activity', 2)],
    };
    const evaluated = [e1, e2, auth].map((e) => ({
      ...e,
      verdict: evaluateEntityEvidence(e.evidence, FIXED_NOW_MS),
    }));

    const etaIn3Days = new Date(FIXED_NOW_MS + 3 * 86_400_000).toISOString();
    const views = computeDerivedPortViews({
      unlocode: 'FIHEL',
      countryIso2: 'FI',
      entities: evaluated,
      lineupCalls: [
        {
          unlocode: 'FIHEL',
          vesselName: 'FINNBREEZE',
          imo: '9468889',
          mmsi: '230617000',
          agentName: 'Finnsteve Oy Ab',
          operatorName: 'Finnlines Oyj',
          etaUtc: FIXED_NOW_ISO,
          terminal: 'Vuosaari',
          prevPort: 'DETRV',
          nextPort: 'DETRV',
          sourceUrl: 'https://meri.digitraffic.fi',
          observedUtc: FIXED_NOW_ISO,
        },
        {
          unlocode: 'FIHEL',
          vesselName: 'BALTIC TRADER',
          imo: '9312345',
          mmsi: null,
          agentName: null, // No agent known -> triggers Sales Radar!
          operatorName: 'Nordic Bulk Line',
          etaUtc: etaIn3Days,
          terminal: 'Vuosaari',
          prevPort: 'DETRV',
          nextPort: 'EETLL',
          sourceUrl: 'https://meri.digitraffic.fi',
          observedUtc: FIXED_NOW_ISO,
        },
        {
          unlocode: 'FIHEL',
          vesselName: 'TALLINK STAR',
          imo: '9364722',
          mmsi: null,
          agentName: 'Tallink Agency',
          operatorName: 'Tallink Grupp',
          etaUtc: FIXED_NOW_ISO,
          terminal: 'West Harbour',
          prevPort: 'DETRV',
          nextPort: 'DETRV',
          sourceUrl: 'https://meri.digitraffic.fi',
          observedUtc: FIXED_NOW_ISO,
        },
      ],
      ownerPeerVessels: [
        {
          vesselName: 'PEER BULKER',
          ownerOrOperator: 'Baltic Owners AS',
          shipType: 'bulk_carrier',
          grossTonnage: 24000,
          ports: ['FIHEL', 'NLRTM'],
        },
      ],
      shipContext: { shipType: 'bulk_carrier', grossTonnage: 25000, flagIso2: 'MT' },
      nowMs: FIXED_NOW_MS,
    });

    expect(views.rankedAgents[0].entity.name).toBe('Finnsteve Oy Ab');
    expect(views.rankedAgents[0].entity.verdict.verified).toBe(true);
    expect(views.rankedAgents[0].marketSharePct).toBe(50);
    expect(views.rankedAgents.find((r) => r.entity.name === 'Map Only Office')?.entity.verdict.verified).toBe(false);

    expect(views.salesRadar).toHaveLength(1);
    expect(views.salesRadar[0].daysUntilArrival).toBe(3);
    expect(views.salesRadar[0].message).toContain('arrives in 3 days, no agent known');

    expect(views.competitors.forFerries.length).toBeGreaterThanOrEqual(2);
    expect(views.competitors.forOwners).toHaveLength(1);
    expect(views.authoritiesForShip[0].verified).toBe(true);
    expect(views.authoritiesForShip[0].evidenceKinds).toContain('radio_licence');
  });

  it('verifies before -> after counts across 5 diverse regional ports with zero map-only false positives', async () => {
    const ports = [
      { unlocode: 'TRMER', name: 'Mersin', lat: 36.795, lon: 34.635, agent: 'Akdeniz Shipping Agency', auth: 'MERSIN TURK RADIO' },
      { unlocode: 'GRPIR', name: 'Piraeus', lat: 37.943, lon: 23.647, agent: 'Piraeus Maritime Agency', auth: 'PIRAEUS COAST RADIO' },
      { unlocode: 'NLRTM', name: 'Rotterdam', lat: 51.924, lon: 4.477, agent: 'Rotterdam Cargadoors BV', auth: 'MAASMOND VTS RADIO' },
      { unlocode: 'SGSIN', name: 'Singapore', lat: 1.264, lon: 103.822, agent: 'Sinoda Shipping Agency Pte Ltd', auth: 'SINGAPORE VTIS RADIO' },
      { unlocode: 'BRSSZ', name: 'Santos', lat: -23.961, lon: -46.332, agent: 'Cone Sul Agencia Maritima', auth: 'SANTOS COAST RADIO' },
    ];

    const emptyFetch = (async () => new Response('', { status: 404 })) as typeof fetch;

    for (const p of ports) {
      const iso = p.unlocode.slice(0, 2);
      const payload = await buildPortEntitiesPayload({
        unlocode: p.unlocode,
        portName: p.name,
        lat: p.lat,
        lon: p.lon,
        fetchFn: emptyFetch,
        nowMs: FIXED_NOW_MS,
        aisObservations: [1, 2, 3, 4, 5].map((d) => ({
          mmsi: `200001`,
          vesselName: `${p.name.toUpperCase()} VTS PATROL`,
          shipType: 55,
          lat: p.lat,
          lon: p.lon,
          observedUtc: new Date(FIXED_NOW_MS - d * 86_400_000).toISOString(),
          operatorName: p.auth,
          sourceUrl: 'https://openwaters.io/ais',
        })),
        consentedDocuments: [
          {
            documentId: `sof-${p.unlocode}`,
            documentType: 'SOF',
            unlocode: p.unlocode,
            countryIso2: iso,
            vesselName: 'MV BENCHMARK',
            callDateUtc: FIXED_NOW_ISO,
            declaredAgentName: p.agent,
            consentToShareEvidence: true,
          },
        ],
        extraEntities: [
          // Registry/association backing for the agent + radio_licence for the authority + a map-only decoy
          {
            id: `reg:${iso}:${p.agent}`,
            kind: 'agent',
            name: p.agent,
            country: iso,
            unlocode: p.unlocode,
            website: null,
            lei: null,
            registry_ids: {},
            claimed_by_company_id: null,
            evidence: [makeEv('registry', 5)],
          },
          {
            id: `itu:${iso}:${p.auth}`,
            kind: 'authority',
            name: p.auth,
            country: iso,
            unlocode: p.unlocode,
            website: null,
            lei: null,
            registry_ids: {},
            claimed_by_company_id: null,
            evidence: [makeEv('radio_licence', 5)],
          },
          {
            id: `map:${iso}:decoy`,
            kind: 'agent',
            name: `${p.name} Map-Only Office`,
            country: iso,
            unlocode: p.unlocode,
            website: null,
            lei: null,
            registry_ids: {},
            claimed_by_company_id: null,
            evidence: [makeEv('map', 1)],
          },
        ],
      });

      expect(payload.counts.verified_agents).toBeGreaterThanOrEqual(1);
      expect(payload.counts.verified_authorities).toBeGreaterThanOrEqual(1);
      // Strictly guarantee map-only decoy is NEVER verified
      const decoy = payload.entities.find((e) => e.name.includes('Map-Only Office'));
      expect(decoy?.verdict.verified).toBe(false);
    }
  });
});
