import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PORTWATCH_24_CHOKEPOINTS,
  PORTWATCH_SOURCE_LABEL,
  computeChokepointMetrics,
  computePortActivityMetrics,
  parseArcGisChokepointFeatures,
  parseArcGisPortFeatures,
} from '../../src/domain/portwatch/portwatch';
import { buildChokepointsPayload } from '../../functions/api/v1/traffic/chokepoints';
import { buildPortActivityPayload } from '../../functions/api/v1/ports/activity';
import {
  buildWarningGeometry,
  parseNavWarningCoordinates,
  parseNgaBroadcastWarningsJson,
  parseSeaLagomJsonFeed,
} from '../../src/domain/navwarnings/parser';
import { buildNavWarningsPayload } from '../../functions/api/v1/navwarnings';
import {
  PSC_ALL_COUNTRIES,
  PSC_ALL_REGIMES,
  PSC_DATA_VERSION,
  lookupPscByIso2,
} from '../../src/domain/regulations/pscRegimes';
import {
  compareWpiField,
  formatWpiAttribution,
  type WpiDataset,
} from '../../src/domain/ports/wpiIndex';
import {
  formatDepth,
  formatDepthBandForUnit,
  formatDistance,
  formatSpeed,
  formatTemp,
  resolvePortTimeZone,
} from '../../src/domain/ports/portLocaleUnits';

describe('Task 07 — IMF PortWatch chokepoints & port activity (offline fixtures)', () => {
  it('defines all 24 canonical IMF PortWatch chokepoints', () => {
    expect(PORTWATCH_24_CHOKEPOINTS).toHaveLength(24);
    const slugs = new Set(PORTWATCH_24_CHOKEPOINTS.map((c) => c.slug));
    for (const required of ['suez', 'panama', 'bosphorus', 'bab_el_mandeb', 'malacca', 'hormuz', 'gibraltar', 'dover', 'dardanelles']) {
      expect(slugs.has(required)).toBe(true);
    }
  });

  it('computes 30d daily array, 7d avg vs 1y baseline, z-score and disruption flag (|z| > 2)', () => {
    const suez = PORTWATCH_24_CHOKEPOINTS[0];
    const startMs = Date.UTC(2025, 11, 1);
    const features: Array<{ attributes: Record<string, unknown> }> = [];
    // 358 baseline days hovering tightly around 60 +/- 2 transits
    for (let i = 0; i < 358; i++) {
      features.push({
        attributes: {
          date: startMs + i * 86_400_000,
          portid: 'chokepoint1',
          portname: 'Suez Canal',
          n_total: 60 + (i % 5) - 2,
          capacity: 5_000_000,
        },
      });
    }
    // Last 7 days drop sharply to 24 transits -> z-score far below -2
    for (let i = 358; i < 365; i++) {
      features.push({
        attributes: {
          date: startMs + i * 86_400_000,
          portid: 'chokepoint1',
          portname: 'Suez Canal',
          n_total: 24,
          capacity: 2_100_000,
        },
      });
    }

    const rows = parseArcGisChokepointFeatures(features);
    const summary = computeChokepointMetrics(suez, rows, 'https://portwatch.imf.org');
    expect(summary.daily30d).toHaveLength(30);
    expect(summary.avg7d).toBeCloseTo(24, 1);
    expect(summary.baseline1yAvg).toBeGreaterThan(55);
    expect(summary.zScore).not.toBeNull();
    expect(summary.zScore as number).toBeLessThan(-2);
    expect(summary.disruption).toBe(true);
    expect(summary.disruptionDirection).toBe('drop');
  });

  it('flags surge disruption when |z| > 2 upward and keeps normal within 2 sigma', () => {
    const panama = PORTWATCH_24_CHOKEPOINTS[1];
    const startMs = Date.UTC(2025, 11, 1);
    const normalRows = parseArcGisChokepointFeatures(
      Array.from({ length: 100 }, (_, i) => ({
        attributes: {
          date: startMs + i * 86_400_000,
          portid: 'chokepoint2',
          n_total: 35 + (i % 3) - 1,
        },
      }))
    );
    const normalSummary = computeChokepointMetrics(panama, normalRows, 'https://portwatch.imf.org');
    expect(normalSummary.disruption).toBe(false);
    expect(normalSummary.disruptionDirection).toBe('normal');

    const surgeRows = [
      ...normalRows.slice(0, 93),
      ...normalRows.slice(93).map((r) => ({ ...r, n_total: 75 })),
    ];
    const surgeSummary = computeChokepointMetrics(panama, surgeRows, 'https://portwatch.imf.org');
    expect(surgeSummary.disruption).toBe(true);
    expect(surgeSummary.disruptionDirection).toBe('surge');
  });

  it('returns labelled chokepoint and port activity payloads through edge handlers using mocked fetch', async () => {
    const startMs = Date.UTC(2026, 10, 1);
    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('Daily_Chokepoints_Data')) {
        return new Response(
          JSON.stringify({
            features: Array.from({ length: 40 }, (_, i) => ({
              attributes: {
                date: startMs + i * 86_400_000,
                portid: 'chokepoint1',
                n_total: 50,
                capacity: 4_000_000,
              },
            })),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('PortWatch_ports_database')) {
        return new Response(
          JSON.stringify({
            features: [{ attributes: { portid: 'port1114', portname: 'Rotterdam', LOCODE: 'NLRTM', country: 'Netherlands' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('Daily_Ports_Data')) {
        return new Response(
          JSON.stringify({
            features: Array.from({ length: 35 }, (_, i) => ({
              attributes: {
                date: startMs + i * 86_400_000,
                portid: 'port1114',
                portname: 'Rotterdam',
                portcalls: i >= 28 ? 82 : 65,
                import: 400000,
                export: 300000,
              },
            })),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const cpPayload = await buildChokepointsPayload('suez', {
      fetchFn: mockFetch,
      nowFn: () => Date.UTC(2026, 11, 14),
    });
    expect(cpPayload.ok).toBe(true);
    expect(cpPayload.estimate_label).toBe(PORTWATCH_SOURCE_LABEL);
    expect(cpPayload.chokepoints).toHaveLength(1);
    expect(cpPayload.chokepoints[0].daily30d).toHaveLength(30);

    const actPayload = await buildPortActivityPayload('NLRTM', null, {
      fetchFn: mockFetch,
      nowFn: () => Date.UTC(2026, 11, 14),
    });
    expect(actPayload.ok).toBe(true);
    expect(actPayload.covered).toBe(true);
    expect(actPayload.estimate_label).toBe('estimate from satellite AIS (IMF PortWatch)');
    expect(actPayload.activity?.daily30d).toHaveLength(30);
    expect(actPayload.activity?.trendDirection).toBe('up');
    expect(actPayload.activity?.estimateLabel).toBe('estimate from satellite AIS (IMF PortWatch)');

    const portRows = parseArcGisPortFeatures([
      { attributes: { date: '2026-12-01', portid: 'port1114', portcalls: 70, import: 100, export: 90 } },
    ]);
    const actMetrics = computePortActivityMetrics('port1114', 'Rotterdam', 'NLRTM', portRows, 'https://portwatch.imf.org');
    expect(actMetrics.avg7d).toBe(70);
  });
});

describe('Task 07 — Navigational warnings coordinate parser (14 real-world texts)', () => {
  const realWarningSamples: Array<{
    name: string;
    text: string;
    expectedType: 'Point' | 'MultiPoint' | 'LineString' | 'Polygon' | null;
    minCoords: number;
  }> = [
    {
      name: '01 NGA HYDROLANT hyphenated DM single point',
      text: 'HYDROLANT 1024/26(51). EASTERN NORTH ATLANTIC. DERELICT VESSEL ADRIFT IN 36-24.5N 005-12.8W AT 141200Z.',
      expectedType: 'Point',
      minCoords: 1,
    },
    {
      name: '02 NGA HYDROPAC hyphenated DMS single point',
      text: 'HYDROPAC 2188/26(97). PHILIPPINE SEA. UNLIT BUOY REPORTED IN 14-35-42N 120-58-18E.',
      expectedType: 'Point',
      minCoords: 1,
    },
    {
      name: '03 NGA integer DM single point',
      text: 'NAVAREA IV 412/26. GULF OF MEXICO. RIG LIGHT EXTINGUISHED IN 28-14N 091-45W.',
      expectedType: 'Point',
      minCoords: 1,
    },
    {
      name: '04 Degree/minute symbol format (Canadian CCG)',
      text: 'NAVAREA XVII. CABOT STRAIT. SCIENTIFIC MOORING DEPLOYED AT 45° 36.267\'N 061° 22.356\'W.',
      expectedType: 'Point',
      minCoords: 1,
    },
    {
      name: '05 Full DMS symbols',
      text: 'MEDITERRANEAN SEA. SUBSEA WELLHEAD AT 36°24\'30"N 005°12\'45"W.',
      expectedType: 'Point',
      minCoords: 1,
    },
    {
      name: '06 Hellenic/NATO space-separated DMS with en-dash',
      text: 'NAVWARN 0812/26. AEGEAN SEA. GUNNERY EXERCISE IN 40 28 33N – 025 26 41E.',
      expectedType: 'Point',
      minCoords: 1,
    },
    {
      name: '07 Space-separated DM',
      text: 'SARONIC GULF. DIVING OPERATIONS AT 37 56.4N 023 38.2E.',
      expectedType: 'Point',
      minCoords: 1,
    },
    {
      name: '08 Compact maritime notation with decimals',
      text: 'STRAIT OF GIBRALTAR. DRIFTING CONTAINER REPORTED 3624.5N 00512.8W.',
      expectedType: 'Point',
      minCoords: 1,
    },
    {
      name: '09 Compact integer maritime notation',
      text: 'BLACK SEA APPROACHES. UNCHARTED OBSTRUCTION 4112N 02905E.',
      expectedType: 'Point',
      minCoords: 1,
    },
    {
      name: '10 Southern hemisphere coordinates (Cape / Brazil)',
      text: 'NAVAREA V 091/26. BRAZIL SOUTH COAST. SURVEY VESSEL OPERATING NEAR 23-57.8S 046-19.9W.',
      expectedType: 'Point',
      minCoords: 1,
    },
    {
      name: '11 AREA BOUNDED BY 4 points -> closed GeoJSON Polygon',
      text: 'HYDROLANT 1990/26. HAZARDOUS OPERATIONS IN AREA BOUNDED BY 35-58.0N 005-40.0W, 35-58.0N 005-20.0W, 35-50.0N 005-20.0W, 35-50.0N 005-40.0W.',
      expectedType: 'Polygon',
      minCoords: 4,
    },
    {
      name: '12 CABLE OPERATIONS ALONG trackline -> GeoJSON LineString',
      text: 'NAVAREA I 315/26. NORTH SEA. CABLE OPERATIONS ALONG 52-00.0N 003-10.0E, 52-15.0N 003-25.0E, 52-30.0N 003-40.0E.',
      expectedType: 'LineString',
      minCoords: 3,
    },
    {
      name: '13 Multiple separate buoys -> GeoJSON MultiPoint',
      text: 'NORTH SEA. TWO BUOYS OFF STATION AT 51-55.0N 003-50.0E AND 52-05.0N 004-02.0E.',
      expectedType: 'MultiPoint',
      minCoords: 2,
    },
    {
      name: '14 General warning with NO coordinates -> strictly geometry: null',
      text: 'NAVAREA III 402/26. EASTERN MEDITERRANEAN. WIDESPREAD GNSS INTERFERENCE REPORTED. MARINERS ADVISED TO USE ALTERNATIVE NAVIGATION MEANS.',
      expectedType: null,
      minCoords: 0,
    },
  ];

  for (const sample of realWarningSamples) {
    it(`parses: ${sample.name}`, () => {
      const coords = parseNavWarningCoordinates(sample.text);
      expect(coords.length).toBeGreaterThanOrEqual(sample.minCoords);
      const geom = buildWarningGeometry(sample.text, coords);
      if (sample.expectedType === null) {
        expect(coords).toHaveLength(0);
        expect(geom).toBeNull();
      } else {
        expect(geom?.type).toBe(sample.expectedType);
        if (geom?.type === 'Polygon') {
          const ring = geom.coordinates[0];
          expect(ring[0]).toEqual(ring[ring.length - 1]);
        }
      }
    });
  }

  it('merges NGA MSI and SeaLagom feeds, preserves geometry: null warnings, and filters by radius when requested', async () => {
    const ngaFixture = {
      'broadcast-warn': [
        {
          navArea: 'HYDROLANT',
          msgYear: '2026',
          msgNumber: '1234',
          issueDate: '141000Z DEC 2026',
          text: 'STRAIT OF GIBRALTAR. SUBSEA WORK IN 35-58.0N 005-35.0W.',
        },
        {
          navArea: 'NAVAREA III',
          msgYear: '2026',
          msgNumber: '501',
          issueDate: '140900Z DEC 2026',
          text: 'EASTERN MEDITERRANEAN. GENERAL RADIO WATCH NOTICE WITHOUT COORDINATES.',
        },
      ],
    };
    const seaLagomFixture = {
      version: 'https://jsonfeed.org/version/1.1',
      items: [
        {
          id: 'sealagom-1',
          url: 'https://www.sealagom.com/navarea-iii/502-26',
          title: 'NAVAREA III 502/26 — AEGEAN SEA',
          content_text: 'AEGEAN SEA. DRILLING RIG AT 37-56.4N 023-38.2E.',
          date_published: '2026-12-14T11:00:00Z',
          authors: [{ name: 'NAVAREA III Coordinator (Spain)' }],
        },
      ],
    };

    expect(parseNgaBroadcastWarningsJson(ngaFixture)).toHaveLength(2);
    expect(parseSeaLagomJsonFeed(seaLagomFixture)).toHaveLength(1);

    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('msi.nga.mil')) return new Response(JSON.stringify(ngaFixture), { status: 200 });
      if (url.includes('sealagom.com')) return new Response(JSON.stringify(seaLagomFixture), { status: 200 });
      return new Response('', { status: 404 });
    }) as typeof fetch;

    const allPayload = await buildNavWarningsPayload({ fetchFn: mockFetch });
    expect(allPayload.ok).toBe(true);
    expect(allPayload.count).toBe(3);
    expect(allPayload.with_geometry_count).toBe(2);
    const noCoordWarning = allPayload.warnings.find((w) => w.number.includes('501/2026'));
    expect(noCoordWarning?.geometry).toBeNull();
    expect(noCoordWarning?.navarea).toBe('NAVAREA III');

    const nearGibraltar = await buildNavWarningsPayload({
      fetchFn: mockFetch,
      lat: 36.0,
      lon: -5.6,
      radiusNm: 100,
    });
    expect(nearGibraltar.count).toBe(1);
    expect(nearGibraltar.warnings[0].navarea).toBe('HYDROLANT');
  });
});

describe('Task 07 — Regional PSC regimes (all 9 MoUs + USCG)', () => {
  it('covers all 9 regional PSC MoUs plus USCG and expands coverage well beyond 23 countries', () => {
    const ids = new Set(PSC_ALL_REGIMES.map((r) => r.id));
    for (const required of [
      'paris_mou',
      'tokyo_mou',
      'mediterranean_mou',
      'black_sea_mou',
      'indian_ocean_mou',
      'abuja_mou',
      'caribbean_mou',
      'vina_del_mar',
      'riyadh_mou',
      'uscg',
    ] as const) {
      expect(ids.has(required)).toBe(true);
    }

    expect(PSC_DATA_VERSION).toMatch(/^\d{4}\.\d+\.\d+$/);
    expect(PSC_ALL_REGIMES).toHaveLength(10);
    expect(PSC_ALL_COUNTRIES.length).toBeGreaterThanOrEqual(140);
  });

  it('guarantees every single regime and country entry has a valid official https source URL', () => {
    for (const regime of PSC_ALL_REGIMES) {
      expect(regime.sourceUrl).toMatch(/^https:\/\//);
      expect(regime.name.length).toBeGreaterThan(3);
    }
    expect(PSC_ALL_COUNTRIES.length).toBeGreaterThanOrEqual(140);
    for (const country of PSC_ALL_COUNTRIES) {
      expect(country.iso2).toMatch(/^[A-Z]{2}$/);
      expect(country.sourceUrl).toMatch(/^https:\/\//);
      expect(country.regimes.length).toBeGreaterThanOrEqual(1);
      const resolved = lookupPscByIso2(country.iso2);
      expect(resolved).not.toBeNull();
      expect(resolved?.sourceUrl).toMatch(/^https:\/\//);
    }
  });

  it('resolves multi-MoU maritime countries accurately (TR, CA, AU, BR, NG, SA, JM, US)', () => {
    expect(lookupPscByIso2('TR')?.regimes).toEqual(expect.arrayContaining(['black_sea_mou', 'mediterranean_mou']));
    expect(lookupPscByIso2('CA')?.regimes).toEqual(expect.arrayContaining(['paris_mou', 'tokyo_mou']));
    expect(lookupPscByIso2('AU')?.regimes).toEqual(expect.arrayContaining(['tokyo_mou', 'indian_ocean_mou']));
    expect(lookupPscByIso2('BR')?.regimes).toContain('vina_del_mar');
    expect(lookupPscByIso2('NG')?.regimes).toContain('abuja_mou');
    expect(lookupPscByIso2('SA')?.regimes).toContain('riyadh_mou');
    expect(lookupPscByIso2('JM')?.regimes).toContain('caribbean_mou');
    expect(lookupPscByIso2('US')?.regimes).toContain('uscg');
  });
});

describe('Task 07 — World Port Index (NGA Pub 150) & UN/LOCODE matching', () => {
  it('verifies generated wpi_pub150_by_unlocode.json integrity, match rate and attribution format', () => {
    const wpiPath = path.resolve(process.cwd(), 'public/data/wpi_pub150_by_unlocode.json');
    expect(fs.existsSync(wpiPath)).toBe(true);
    const dataset = JSON.parse(fs.readFileSync(wpiPath, 'utf8')) as WpiDataset;
    expect(dataset.licence).toMatch(/Public Domain/i);
    expect(dataset.editionDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(dataset.stats.wpiTotalCount).toBeGreaterThan(3000);
    expect(dataset.stats.matchedUnlocodeCount).toBeGreaterThan(1800);
    expect(dataset.stats.wpiMatchRatePct).toBeGreaterThan(50);

    expect(formatWpiAttribution(dataset.editionDate)).toBe(`WPI (NGA), ${dataset.editionDate}`);
    for (const code of ['NLRTM', 'TRMER', 'GRPIR', 'SGSIN', 'BRSSZ']) {
      expect(dataset.ports[code]).toBeDefined();
      expect(dataset.ports[code].wpiName.length).toBeGreaterThan(2);
    }
  });

  it('preserves both values honestly when WPI disagrees with another source', () => {
    const diff = compareWpiField('14.0 - 15.2 m', '2026-12-14', 'Port Authority Tariff', '16.5 m');
    expect(diff.disagrees).toBe(true);
    expect(diff.wpiLabel).toBe('WPI (NGA), 2026-12-14');
    expect(diff.wpiValue).toBe('14.0 - 15.2 m');
    expect(diff.otherSource).toBe('Port Authority Tariff');
    expect(diff.otherValue).toBe('16.5 m');

    const same = compareWpiField('Rotterdam', '2026-12-14', 'UN/LOCODE', 'rotterdam');
    expect(same.disagrees).toBe(false);
  });
});

describe('Task 07 — Offline local time zone (tz-lookup) & unit preferences', () => {
  it('resolves exact IANA time zones offline from port coordinates', () => {
    const fixedNow = new Date('2026-07-15T12:00:00Z');
    expect(resolvePortTimeZone(41.01, 28.97, fixedNow)?.iana).toBe('Europe/Istanbul');
    expect(resolvePortTimeZone(51.92, 4.48, fixedNow)?.iana).toBe('Europe/Amsterdam');
    expect(resolvePortTimeZone(1.26, 103.84, fixedNow)?.iana).toBe('Asia/Singapore');
    expect(resolvePortTimeZone(-23.96, -46.33, fixedNow)?.iana).toBe('America/Sao_Paulo');
    expect(resolvePortTimeZone(40.71, -74.01, fixedNow)?.iana).toBe('America/New_York');
    expect(resolvePortTimeZone(null, null, fixedNow)).toBeNull();
  });

  it('converts maritime distances, speeds, depths, depth bands and temperatures accurately', () => {
    expect(formatDistance(10, 'nm')).toBe('10.0 nm');
    expect(formatDistance(10, 'km')).toBe('18.5 km');
    expect(formatSpeed(12, 'kn')).toBe('12.0 kn');
    expect(formatSpeed(10, 'ms')).toBe('5.1 m/s');
    expect(formatSpeed(10, 'kmh')).toBe('18.5 km/h');
    expect(formatDepth(10, 'm')).toBe('10.0 m');
    expect(formatDepth(10, 'ft')).toBe('32.8 ft');
    expect(formatTemp(20, 'C')).toBe('20.0 °C');
    expect(formatTemp(20, 'F')).toBe('68.0 °F');
    expect(formatDepthBandForUnit('14.0 – 15.2 m', 'ft')).toBe('45.9 – 49.9 ft');
  });
});
