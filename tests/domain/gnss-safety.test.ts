import { describe, expect, it } from 'vitest';
import {
  GNSS_SUPPORTED_LOCALES,
  evaluateGnssSafety,
  getGnssSafetyCopy,
  hasValidImoChecksum,
  type GnssAisObservation,
  type GnssPortAnchor,
} from '../../src/domain/gnss';
import { gnssSafetyFeatures } from '../../src/world/layers/gnssSafety';

const BASE_MS = Date.parse('2026-12-25T06:00:00Z');
const isoAt = (offsetSec: number) => new Date(BASE_MS + offsetSec * 1000).toISOString();

const VALID_IMOS = ['9074729', '9319466', '9454436', '9778791', '9811000'] as const;

function makeNormalShipTrack(index: number, baseLat = 40.65, baseLon = 28.65): GnssAisObservation[] {
  const mmsi = `27110${String(index).padStart(4, '0')}`;
  const lat0 = baseLat + index * 0.012;
  const lon0 = baseLon + (index % 5) * 0.015;
  return [
    {
      mmsi,
      imo: VALID_IMOS[index % VALID_IMOS.length],
      lat: lat0,
      lon: lon0,
      sogKn: 12,
      cogDeg: 90,
      shipType: 70,
      reportedUtc: isoAt(-240),
      sourceId: 'openwaters',
    },
    {
      mmsi,
      imo: VALID_IMOS[index % VALID_IMOS.length],
      lat: lat0,
      // ~0.6 nm east in 3 min (~12 kn)
      lon: lon0 + 0.013,
      sogKn: 12,
      cogDeg: 90,
      shipType: 70,
      reportedUtc: isoAt(-60),
      sourceId: 'openwaters',
    },
  ];
}

describe('K8 — Deterministic Civilian AIS GNSS Safety Engine', () => {
  it('verifies 7-digit IMO mod-10 checksums accurately', () => {
    for (const imo of VALID_IMOS) {
      expect(hasValidImoChecksum(imo)).toBe(true);
      expect(hasValidImoChecksum(`IMO ${imo}`)).toBe(true);
    }
    expect(hasValidImoChecksum('9074720')).toBe(false);
    expect(hasValidImoChecksum('0000000')).toBe(false);
    expect(hasValidImoChecksum(null)).toBe(false);
  });

  it('Scenario 1: suppresses 1 or 2 faulty Class B transponders jumping at 140 kn among 15 normal ships', () => {
    const obs: GnssAisObservation[] = [];
    for (let i = 0; i < 15; i++) {
      obs.push(...makeNormalShipTrack(i));
    }
    // Two noisy Class B pleasure craft (`shipType: 37`) jumping 7 nm in 3 min (140 kn)
    for (const k of [1, 2]) {
      const mmsi = `27199000${k}`;
      obs.push(
        {
          mmsi,
          lat: 40.7,
          lon: 28.7,
          sogKn: 6,
          cogDeg: 45,
          shipType: 37,
          reportedUtc: isoAt(-240),
          sourceId: 'openwaters',
        },
        {
          mmsi,
          lat: 40.8167,
          lon: 28.7,
          sogKn: 6,
          cogDeg: 45,
          shipType: 37,
          reportedUtc: isoAt(-60),
          sourceId: 'openwaters',
        }
      );
    }

    const res = evaluateGnssSafety(obs, { nowMs: BASE_MS });
    expect(res.overallStatus).toBe('normal');
    expect(res.verifiedCells).toHaveLength(0);

    // Even 3 recreational Class B boats (`shipType: 37`, no IMO) jumping together must NOT raise a commercial bridge alert
    obs.push(
      {
        mmsi: '271990003',
        lat: 40.7,
        lon: 28.71,
        sogKn: 5,
        shipType: 37,
        reportedUtc: isoAt(-240),
        sourceId: 'openwaters',
      },
      {
        mmsi: '271990003',
        lat: 40.82,
        lon: 28.71,
        sogKn: 5,
        shipType: 37,
        reportedUtc: isoAt(-60),
        sourceId: 'openwaters',
      }
    );
    const resThreeClassB = evaluateGnssSafety(obs, { nowMs: BASE_MS });
    expect(resThreeClassB.verifiedCells).toHaveLength(0);
  });

  it('Scenario 2: exempts busy port / shipyard / anchorage clusters (<= 3.0 nm of Rotterdam NLRTM at < 3 kn)', () => {
    const rotterdam: readonly GnssPortAnchor[] = [{ unlocode: 'NLRTM', lat: 51.9, lon: 4.5 }];
    const obs: GnssAisObservation[] = [];
    // 8 tugs & cargo vessels moored/rafting within 40 m of each other 1.2 nm from Rotterdam center at 0.2 kn
    for (let i = 0; i < 8; i++) {
      const mmsi = `24410000${i}`;
      obs.push(
        {
          mmsi,
          imo: VALID_IMOS[i % VALID_IMOS.length],
          lat: 51.915,
          lon: 4.502,
          sogKn: 0.2,
          navStatus: 5,
          shipType: i % 2 === 0 ? 52 : 70,
          reportedUtc: isoAt(-300),
          sourceId: 'openwaters',
        },
        {
          mmsi,
          imo: VALID_IMOS[i % VALID_IMOS.length],
          lat: 51.915,
          lon: 4.5021,
          sogKn: 0.2,
          navStatus: 5,
          shipType: i % 2 === 0 ? 52 : 70,
          reportedUtc: isoAt(-60),
          sourceId: 'openwaters',
        }
      );
    }

    const res = evaluateGnssSafety(obs, { nowMs: BASE_MS, ports: rotterdam });
    expect(res.overallStatus).toBe('normal');
    expect(res.verifiedCells).toHaveLength(0);
  });

  it('Scenario 3: returns honest "unknown" in sparse sea (< 3 paired vessels) and ignores receiver jitter, gaps & sentinels', () => {
    // 2 ships total in open sea, even with 1 jumping 150 kn -> must be 'unknown', never 'normal' or 'verified_warning'
    const sparseObs: GnssAisObservation[] = [
      ...makeNormalShipTrack(1, 35.2, 18.2),
      {
        mmsi: '240222111',
        imo: VALID_IMOS[0],
        lat: 35.22,
        lon: 18.22,
        sogKn: 14,
        shipType: 70,
        reportedUtc: isoAt(-240),
        sourceId: 'openwaters',
      },
      {
        mmsi: '240222111',
        imo: VALID_IMOS[0],
        lat: 35.42,
        lon: 18.22,
        sogKn: 14,
        shipType: 70,
        reportedUtc: isoAt(-60),
        sourceId: 'openwaters',
      },
    ];
    const sparseRes = evaluateGnssSafety(sparseObs, { nowMs: BASE_MS });
    expect(sparseRes.overallStatus).toBe('unknown');
    expect(sparseRes.verifiedCells).toHaveLength(0);

    // 4 ships with 4-second dual-station timestamp jitter, 45-min coverage gaps, 102.3 SOG sentinels, SAR aircraft & AtoN
    const noisyObs: GnssAisObservation[] = [
      // Dual-station 4 s rounding jitter (dt = 4 s < 30 s)
      { mmsi: '257001001', imo: VALID_IMOS[0], lat: 60.1, lon: 25.1, sogKn: 102.3, shipType: 70, reportedUtc: isoAt(-64), sourceId: 'digitraffic' },
      { mmsi: '257001001', imo: VALID_IMOS[0], lat: 60.15, lon: 25.1, sogKn: 102.3, shipType: 70, reportedUtc: isoAt(-60), sourceId: 'digitraffic' },
      // 45-minute coverage gap (dt = 2700 s > 1800 s)
      { mmsi: '257001002', imo: VALID_IMOS[1], lat: 60.1, lon: 25.2, sogKn: 12, shipType: 70, reportedUtc: isoAt(-2760), sourceId: 'digitraffic' },
      { mmsi: '257001002', imo: VALID_IMOS[1], lat: 60.9, lon: 25.2, sogKn: 12, shipType: 70, reportedUtc: isoAt(-60), sourceId: 'digitraffic' },
      // SAR aircraft (`111xxxxxx` / `shipType: 51`) flying at 135 kn + AtoN (`99xxxxxxx`) + (0,0) & (91,181) sentinels
      { mmsi: '111257001', lat: 60.1, lon: 25.1, sogKn: 135, shipType: 51, reportedUtc: isoAt(-240), sourceId: 'digitraffic' },
      { mmsi: '111257001', lat: 60.3, lon: 25.1, sogKn: 135, shipType: 51, reportedUtc: isoAt(-60), sourceId: 'digitraffic' },
      { mmsi: '992571001', lat: 60.1, lon: 25.1, sogKn: 0, reportedUtc: isoAt(-60), sourceId: 'digitraffic' },
      { mmsi: '257001003', lat: 91, lon: 181, sogKn: 102.3, reportedUtc: isoAt(-60), sourceId: 'digitraffic' },
      { mmsi: '257001004', lat: 0, lon: 0, sogKn: 0, reportedUtc: isoAt(-60), sourceId: 'digitraffic' },
    ];
    const noisyRes = evaluateGnssSafety(noisyObs, { nowMs: BASE_MS });
    expect(noisyRes.overallStatus).toBe('unknown');
    expect(noisyRes.verifiedCells).toHaveLength(0);
    expect(noisyRes.sentinelReportsDropped).toBeGreaterThanOrEqual(4);
  });

  it('Scenario 4: detects and isolates ping-pong duplicate-MMSI collisions (> 100 nm alternating fixes)', () => {
    const obs: GnssAisObservation[] = [];
    for (let i = 0; i < 6; i++) obs.push(...makeNormalShipTrack(i));
    // 3 cloned MMSIs each alternating between Marmara (40.7, 28.7) and Black Sea (43.5, 31.5, > 200 nm away)
    for (let k = 0; k < 3; k++) {
      const mmsi = `27188000${k}`;
      obs.push(
        { mmsi, imo: VALID_IMOS[k], lat: 40.7, lon: 28.7, sogKn: 11, shipType: 70, reportedUtc: isoAt(-360), sourceId: 'openwaters' },
        { mmsi, imo: VALID_IMOS[k], lat: 43.5, lon: 31.5, sogKn: 10, shipType: 70, reportedUtc: isoAt(-200), sourceId: 'openwaters' },
        { mmsi, imo: VALID_IMOS[k], lat: 40.705, lon: 28.71, sogKn: 11, shipType: 70, reportedUtc: isoAt(-40), sourceId: 'openwaters' }
      );
    }

    const res = evaluateGnssSafety(obs, { nowMs: BASE_MS });
    expect(res.duplicateMmsiCollisionsDropped).toBe(3);
    expect(res.overallStatus).toBe('normal');
    expect(res.verifiedCells).toHaveLength(0);
  });

  it('Scenario 5: marks aged observations (> 15 min) stale and suppresses active red MapLibre polygons', () => {
    const obs: GnssAisObservation[] = [];
    // 4 Class A commercial ships stacked offshore 45 minutes ago (-2700 s)
    for (let i = 0; i < 4; i++) {
      const mmsi = `25740000${i}`;
      obs.push(
        {
          mmsi,
          imo: VALID_IMOS[i],
          lat: 60.25,
          lon: 27.25,
          sogKn: 11,
          shipType: 70,
          reportedUtc: isoAt(-2880),
          sourceId: 'digitraffic',
        },
        {
          mmsi,
          imo: VALID_IMOS[i],
          lat: 60.25,
          lon: 27.25,
          sogKn: 11,
          shipType: 70,
          reportedUtc: isoAt(-2700),
          sourceId: 'digitraffic',
        }
      );
    }
    const res = evaluateGnssSafety(obs, {
      nowMs: BASE_MS,
      ports: [{ unlocode: 'FIKTK', lat: 60.4667, lon: 26.9458 }],
    });
    expect(res.stale).toBe(true);
    expect(res.cells.every((c) => c.stale)).toBe(true);
    // MapLibre feature builder MUST emit 0 red hazard polygons when stale === true
    expect(gnssSafetyFeatures(res.cells).features).toHaveLength(0);
  });

  it('Scenario 6a: verifies S2b multi-vessel circular spoofing ring (4 Class A IMO vessels 12 nm offshore)', () => {
    const centerLat = 42.3;
    const centerLon = 29.4;
    const radiusNm = 1.5;
    const cosLat = Math.cos((centerLat * Math.PI) / 180);
    const obs: GnssAisObservation[] = [];

    for (let v = 0; v < 4; v++) {
      const mmsi = `27155000${v}`;
      const imo = VALID_IMOS[v];
      for (let step = 0; step < 4; step++) {
        const angleRad = ((v * 45 + step * 35) * Math.PI) / 180;
        const lat = centerLat + (radiusNm * Math.sin(angleRad)) / 60;
        const lon = centerLon + (radiusNm * Math.cos(angleRad)) / (60 * cosLat);
        obs.push({
          mmsi,
          imo,
          lat,
          lon,
          sogKn: 12,
          shipType: 70 + v,
          reportedUtc: isoAt(-540 + step * 160),
          sourceId: 'openwaters',
        });
      }
    }

    const res = evaluateGnssSafety(obs, {
      nowMs: BASE_MS,
      ports: [{ unlocode: 'TRIST', lat: 41.01, lon: 28.97 }],
    });
    expect(res.stale).toBe(false);
    expect(res.overallStatus).toBe('verified_warning');
    expect(res.verifiedCells.length).toBeGreaterThanOrEqual(1);
    const cell = res.verifiedCells[0]!;
    expect(cell.signals).toContain('S2B_CIRCULAR_RING');
    expect(cell.anomalousShips).toBe(4);
    expect(cell.verifiedCommercialShips).toBe(4);
    expect(cell.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(gnssSafetyFeatures(res.cells).features.length).toBeGreaterThanOrEqual(1);
  });

  it('Scenario 6b: verifies S1 + S3 synchronized vector drift (4 Class A IMO ships jumping 9 nm NE in unison) + passive NAVAREA citation', () => {
    const obs: GnssAisObservation[] = [];
    for (let i = 0; i < 4; i++) {
      const mmsi = `25977000${i}`;
      const lat0 = 60.1 + i * 0.03;
      const lon0 = 26.8 + i * 0.03;
      obs.push(
        {
          mmsi,
          imo: VALID_IMOS[i],
          lat: lat0,
          lon: lon0,
          sogKn: 13,
          cogDeg: 270,
          shipType: 80,
          reportedUtc: isoAt(-240),
          sourceId: 'digitraffic',
        },
        {
          mmsi,
          imo: VALID_IMOS[i],
          // ~9 nm NE jump in 3 min (~180 kn implied speed, coherent bearing)
          lat: lat0 + 0.11,
          lon: lon0 + 0.22,
          sogKn: 13,
          cogDeg: 270,
          shipType: 80,
          reportedUtc: isoAt(-60),
          sourceId: 'digitraffic',
        }
      );
    }

    const res = evaluateGnssSafety(obs, {
      nowMs: BASE_MS,
      navWarnings: [
        {
          navarea: 'HYDROLANT',
          number: '1420/26',
          issuedUtc: '2026-12-25T02:00:00Z',
          text: 'EASTERN GULF OF FINLAND. GNSS NAVIGATION SYSTEM INTERFERENCE REPORTED. EXERCISE CAUTION.',
          sourceId: 'nga-msi',
          geometry: { type: 'Point', coordinates: [27.0, 60.2] },
        },
      ],
    });

    expect(res.overallStatus).toBe('verified_warning');
    expect(res.verifiedCells.length).toBeGreaterThanOrEqual(1);
    const cell = res.verifiedCells[0]!;
    expect(cell.signals).toContain('S1_IMPLIED_SOG_JUMP');
    expect(cell.signals).toContain('S3_SYNC_VECTOR_DRIFT');
    expect(cell.navWarningCitations).toEqual([
      {
        navarea: 'HYDROLANT',
        number: '1420/26',
        issuedUtc: '2026-12-25T02:00:00Z',
        sourceId: 'nga-msi',
      },
    ]);
    expect(cell.sources[0]?.licence).toBe('CC BY 4.0');
  });

  it('Scenario 6c: verifies S2a offshore single-point stacking, S2c 0.01° lattice snapping, and S1 inland jump', () => {
    // 4 vessels snapped onto exact 0.0100° lattice nodes while underway at 11 kn
    const latticeObs: GnssAisObservation[] = [0, 1, 2, 3].flatMap((i) => [
      {
        mmsi: `26530000${i}`,
        imo: VALID_IMOS[i],
        lat: 58.1 + i * 0.02,
        lon: 19.5 + i * 0.02,
        sogKn: 11,
        shipType: 70,
        reportedUtc: isoAt(-240),
        sourceId: 'digitraffic',
      },
      {
        mmsi: `26530000${i}`,
        imo: VALID_IMOS[i],
        lat: Number((58.1 + i * 0.02).toFixed(2)),
        lon: Number((19.5 + i * 0.02).toFixed(2)),
        sogKn: 11,
        shipType: 70,
        reportedUtc: isoAt(-60),
        sourceId: 'digitraffic',
      },
    ]);
    const latticeRes = evaluateGnssSafety(latticeObs, { nowMs: BASE_MS });
    expect(latticeRes.overallStatus).toBe('verified_warning');
    expect(latticeRes.verifiedCells[0]?.signals).toContain('S2C_GRID_SNAPPING');

    // 3 underway Black Sea vessels spoofed onto central Anatolia interior land mask (39.5°N, 32.8°E)
    const landObs: GnssAisObservation[] = [0, 1, 2].flatMap((i) => [
      {
        mmsi: `27160000${i}`,
        imo: VALID_IMOS[i],
        lat: 41.6 + i * 0.02,
        lon: 32.5 + i * 0.02,
        sogKn: 12,
        shipType: 70,
        reportedUtc: isoAt(-300),
        sourceId: 'openwaters',
      },
      {
        mmsi: `27160000${i}`,
        imo: VALID_IMOS[i],
        lat: 39.5,
        lon: 32.8,
        sogKn: 12,
        shipType: 70,
        reportedUtc: isoAt(-60),
        sourceId: 'openwaters',
      },
    ]);
    const landRes = evaluateGnssSafety(landObs, {
      nowMs: BASE_MS,
      ports: [{ unlocode: 'TRZON', lat: 41.45, lon: 31.78 }],
    });
    expect(landRes.overallStatus).toBe('verified_warning');
    const allSignals = new Set(landRes.verifiedCells.flatMap((c) => c.signals));
    expect(allSignals.has('S1_LAND_JUMP')).toBe(true);
    expect(allSignals.has('S2A_POINT_STACKING')).toBe(true);
  });

  it('Scenario 7 (Adversarial): enforces zero country/actor attribution, zero emitter fields, and zero banned phrases across all 14 locales', () => {
    const BANNED_CAELUS_RE =
      /komuta\s+alanı|egemen\s+komuta|egemen\s+platform|yeni\s+nesil|operasyon\s+resmi|taktik|asistan|\bassistant\b|devrimsel|sinerji/i;
    const FORBIDDEN_ATTRIBUTION_OR_EW_RE =
      /\b(emitter|triangulat|electronic\s+warfare|elektronik\s+harp|hostile|enemy|target(?:ing)?|hedefleme|weapon|missile|russia|ukraine|israel|iran|china|nato|pentagon|kremlin)\b/i;

    for (const loc of GNSS_SUPPORTED_LOCALES) {
      const c = getGnssSafetyCopy(loc);
      const strings = [
        c.sectionTitle,
        c.warningBadge,
        c.warningHeadline,
        c.warningDetail,
        c.unknownStatus,
        c.normalStatus,
        c.candidateStatus,
        c.loadingStatus,
        c.offlineCacheBadge('2026-12-25 06:00 UTC'),
        c.cellSummary(4, 12),
        c.listToggle(2),
        c.windowLabel,
        c.sourcesLabel,
        c.navNoticeLabel,
        ...Object.values(c.signalLabels),
      ].join('\n');

      expect(strings, `Banned phrase check failed for locale ${loc}`).not.toMatch(BANNED_CAELUS_RE);
      expect(strings, `Attribution/EW check failed for locale ${loc}`).not.toMatch(
        FORBIDDEN_ATTRIBUTION_OR_EW_RE
      );
      expect(c.warningHeadline.length).toBeGreaterThan(15);
    }

    // Exact mandatory TR & EN headline verification (`docs/roadmap/k8-gnss-civilian-design.md` §3.1)
    expect(getGnssSafetyCopy('tr').warningHeadline).toBe(
      'GNSS konum sapması şüphesi — görsel/radar doğrulaması önerilir'
    );
    expect(getGnssSafetyCopy('en').warningHeadline).toBe(
      'Suspected GNSS position anomaly — verify with visual/radar bearings'
    );
  });
});
