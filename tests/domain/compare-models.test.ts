import { describe, expect, it } from 'vitest';
import {
  buildPortComparisonRows,
  buildShipComparisonRows,
  maritimePortToCompareInput,
  portEntryToCompareInput,
  shipIdentityToCompareInput,
  type ComparePortInput,
  type CompareShipInput,
} from '../../src/domain/compare/compareModels';
import { evaluateTrustEvidence } from '../../src/domain/trust/trustModel';
import { COMPARE_COPY } from '../../src/domain/compare/compareCopy';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';

const NOW_MS = Date.parse('2026-12-21T12:00:00Z');

describe('Prompt 27 (Part A.2): Compare mode domain models', () => {
  it('builds ship comparison rows preserving provenance and leaving missing fields unknown', () => {
    const left: CompareShipInput = shipIdentityToCompareInput(
      {
        ok: true,
        imo: 9074729,
        found: true,
        name: 'VESSEL ALPHA',
        mmsi: 271000111,
        callSign: 'TCAA',
        flagIso2: 'tr',
        flagName: 'Turkey',
        builder: 'Tuzla Yard',
        buildYear: 2015,
        grossTonnage: 4500,
        shipClass: 'General Cargo',
        loaMm: 112500,
        beamMm: 16800,
        draftMm: 6200,
        sources: [
          { id: 'wikidata', url: 'https://www.wikidata.org/wiki/Q1' },
          { id: 'digitraffic', url: 'https://meri.digitraffic.fi' },
        ],
        fetchedAtUtc: '2026-12-21T11:55:00Z',
      },
      'Official registry'
    );

    const right: CompareShipInput = {
      imo: '9123456',
      name: 'VESSEL BETA',
      flagIso2: 'gr',
      shipType: null,
      buildYear: null,
      grossTonnage: null,
      deadweightT: null,
      loaMeters: 130,
      beamMeters: null,
      draftMeters: null,
      mmsi: null,
      callSign: null,
      builder: null,
      observedUtc: null,
      sourceLabel: 'Entered by user',
      sourceUrl: null,
      officialSource: false,
      sourceCount: 1,
      method: 'manual',
    };

    const rows = buildShipComparisonRows(left, right);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));

    expect(byId.imo.left.value).toBe('9074729');
    expect(byId.imo.left.isUnknown).toBe(false);
    expect(byId.imo.left.sourceLabel).toBe('wikidata + digitraffic');
    expect(evaluateTrustEvidence(byId.imo.left.evidence, NOW_MS).level).toBe('green');

    expect(byId.loa.left.value).toBe('112.5 m');
    expect(byId.draft.left.value).toBe('6.20 m');

    // Missing fields on right side stay unknown with grey trust level (zero silent defaults)
    expect(byId.draft.right.isUnknown).toBe(true);
    expect(byId.draft.right.value).toBeNull();
    expect(evaluateTrustEvidence(byId.draft.right.evidence, NOW_MS).level).toBe('grey');

    expect(byId.loa.right.value).toBe('130 m');
    expect(evaluateTrustEvidence(byId.loa.right.evidence, NOW_MS).level).toBe('amber');
  });

  it('builds port comparison rows with official entry data and grey estimate trust for PortWatch', () => {
    const left: ComparePortInput = portEntryToCompareInput(
      {
        ok: true,
        imo: 9074729,
        vessel: {
          name: { value: 'VESSEL ALPHA', source: 'wikidata' },
          flagIso2: { value: 'TR', source: 'wikidata' },
          grossTonnage: { value: 4500, source: 'wikidata' },
          lengthMeters: { value: 112.5, source: 'wikidata' },
          buildYear: { value: 2015, source: 'wikidata' },
          category: { value: 'general_cargo', source: 'wikidata' },
          registryShipType: null,
          sources: [],
        },
        port: {
          unlocode: 'NLRTM',
          name: 'Rotterdam',
          countryIso2: 'NL',
          lat: 51.953,
          lon: 4.133,
          found: true,
          authority: { name: 'Port of Rotterdam', url: 'https://www.portofrotterdam.com', country: 'NL' },
          pscRegime: { name: 'Paris MoU', url: 'https://www.parismou.org' },
        },
        eca: {
          inside: true,
          area: 'North Sea ECA',
          sulphurLimitFrom: '2007-11-22',
          method: 'polygon',
        },
        notes: [],
        requirements: [],
        summary: { required: 11, conditional: 2, upcoming: 1, unknown: 0 },
        verifyAt: [],
        fetchedAtUtc: '2026-12-21T11:50:00Z',
      },
      'Port-entry requirements',
      {
        avgDailyCalls30d: 82.4,
        observedUtc: '2026-12-21T11:50:00Z',
        sourceLabel: 'estimate from satellite AIS (IMF PortWatch)',
        sourceUrl: 'https://portwatch.imf.org',
      }
    );

    const right = maritimePortToCompareInput(
      {
        unlocode: 'GRPIR',
        name: 'Piraeus',
        country: 'GR',
        continentLabel: 'Europe',
        regionLabel: 'Aegean',
        lat: 37.942,
        lon: 23.646,
        maxDepthMeters: 18,
        maxLoaMeters: 380,
        schengenGate: true,
        customs24h: true,
        ecaZone: true,
        breakwaterExit: [23.62, 37.93],
      },
      'UN/LOCODE port directory'
    );

    const rows = buildPortComparisonRows(left, right);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));

    expect(byId.authority.left.value).toBe('Port of Rotterdam');
    expect(evaluateTrustEvidence(byId.authority.left.evidence, NOW_MS).level).toBe('green');
    expect(byId.authority.right.isUnknown).toBe(true);
    expect(byId.reqRequired.left.value).toBe('11');
    expect(byId.reqRequired.right.isUnknown).toBe(true);

    // PortWatch daily calls must stay marked as an estimate (grey trust dot)
    expect(byId.portDailyCalls.left.value).toBe('82.4');
    expect(byId.portDailyCalls.left.evidence.isEstimate).toBe(true);
    expect(evaluateTrustEvidence(byId.portDailyCalls.left.evidence, NOW_MS).level).toBe('grey');
    expect(byId.portDailyCalls.right.isUnknown).toBe(true);
  });

  it('ships complete 4-locale copy with zero forbidden words', () => {
    for (const locale of ['tr', 'en', 'el', 'fr'] as const) {
      const copy = COMPARE_COPY[locale];
      const allStrings = [
        ...Object.values(copy).filter((v): v is string => typeof v === 'string'),
        ...Object.values(copy.rowLabels),
      ];
      for (const text of allStrings) {
        expect(text.trim().length).toBeGreaterThan(0);
        expect(findForbiddenJargon(text)).toEqual([]);
      }
    }
  });
});
