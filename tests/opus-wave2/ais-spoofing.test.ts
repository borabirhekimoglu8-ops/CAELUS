import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { destinationPoint, METERS_PER_NM } from '../../src/domain/math/geo';
import {
  createGeoJsonLandMask,
  detectAisSpoofing,
  type AisFix,
} from '../../src/domain/sync/ais-spoofing-detector';

const T0 = Date.UTC(2026, 6, 15, 8, 0, 0);

function linearTrack(mmsi: string, lat0: number, lon0: number, bearingDeg: number, speedKnots: number, count: number, stepSec = 60): AisFix[] {
  const out: AisFix[] = [];
  for (let i = 0; i < count; i++) {
    const distM = (speedKnots * METERS_PER_NM * (i * stepSec)) / 3600;
    const pt = destinationPoint(lat0, lon0, bearingDeg, distM);
    out.push({
      mmsi,
      timestampMs: T0 + i * stepSec * 1000,
      lat: pt.lat,
      lon: pt.lon,
      sogKnots: speedKnots,
      cogDeg: bearingDeg,
    });
  }
  return out;
}

describe('Dalga 2 · Modül 5: AIS Spoofing & GNSS Jamming Kinematik Tespit Motoru', () => {
  it('fiziksel olarak tutarlı Ege feribot izinde sıfır yanlış pozitif (Temiz) üretir', () => {
    const clean = linearTrack('271044112', 38.32, 26.22, 225, 24, 20, 60);
    const res = detectAisSpoofing(clean);

    expect(res.alerts).toHaveLength(0);
    expect(res.vessels[0].verdictTr).toBe('Temiz');
    expect(res.vessels[0].riskScore).toBe(0);
  });

  it('imkânsız hız sıçramasını ve imkânsız ivmeyi deterministik olarak yakalar', () => {
    const track = linearTrack('271000001', 38.30, 26.20, 180, 14, 5, 30);
    // 30 saniyede 25 deniz mili sıçrama (~3000 knot) ve 10 saniyede 14 -> 48 knot ivme
    track.push({
      mmsi: '271000001',
      timestampMs: T0 + 5 * 30_000,
      lat: 37.88,
      lon: 26.20,
      sogKnots: 14,
    });
    const accelTrack: AisFix[] = [
      { mmsi: '271000002', timestampMs: T0, lat: 38.1, lon: 26.1, sogKnots: 5 },
      { mmsi: '271000002', timestampMs: T0 + 10_000, lat: 38.101, lon: 26.1, sogKnots: 42 }, // ~1.9 m/s² > 0.5 m/s²
    ];

    const res = detectAisSpoofing([...track, ...accelTrack]);
    expect(res.alerts.some((a) => a.mmsi === '271000001' && a.rule === 'IMPOSSIBLE_SPEED')).toBe(true);
    expect(res.alerts.some((a) => a.mmsi === '271000002' && a.rule === 'IMPOSSIBLE_ACCELERATION')).toBe(true);
  });

  it('kara üstüne sıçramayı gerçek Natural Earth GeoJSON kara maskesiyle yakalar', () => {
    const landPath = path.resolve(process.cwd(), 'data/offline_cache/geo/ne_110m_land.geojson');
    const geojson = fs.existsSync(landPath)
      ? JSON.parse(fs.readFileSync(landPath, 'utf8'))
      : {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'Polygon',
                coordinates: [[[28.0, 38.0], [34.0, 38.0], [34.0, 41.0], [28.0, 41.0], [28.0, 38.0]]],
              },
            },
          ],
        };
    const landMask = createGeoJsonLandMask(geojson);

    // Denizden Ankara/İç Anadolu koordinatına sahte GNSS sıçraması
    const fixes: AisFix[] = [
      { mmsi: '271099881', timestampMs: T0, lat: 38.35, lon: 26.15, sogKnots: 15 },
      { mmsi: '271099881', timestampMs: T0 + 60_000, lat: 39.92, lon: 32.85, sogKnots: 15 },
    ];
    const res = detectAisSpoofing(fixes, { landMask });
    expect(res.alerts.some((a) => a.rule === 'POSITION_ON_LAND')).toBe(true);
    expect(res.alerts.some((a) => a.rule === 'IMPOSSIBLE_SPEED')).toBe(true);
    expect(res.vessels[0].verdictTr).toBe('Sahte İz (Spoofing)');
  });

  it('Kåsa çember uydurma ile dairesel sahte GNSS izini (CIRCULAR_SPOOF_PATTERN) yakalar', () => {
    const circleFixes: AisFix[] = [];
    const centerLat = 37.95;
    const centerLon = 26.65;
    const radiusM = 1200;
    for (let i = 0; i < 20; i++) {
      const bearing = (i * 360) / 18; // > 360° tam tur
      const pt = destinationPoint(centerLat, centerLon, bearing, radiusM);
      circleFixes.push({
        mmsi: '240112233',
        timestampMs: T0 + i * 30_000,
        lat: pt.lat,
        lon: pt.lon,
        sogKnots: 16,
      });
    }
    const res = detectAisSpoofing(circleFixes);
    expect(res.alerts.some((a) => a.rule === 'CIRCULAR_SPOOF_PATTERN')).toBe(true);
    expect(res.vessels[0].verdictTr).toBe('Sahte İz (Spoofing)');
  });

  it('zamanda örtüşen iki ayrık iz yayınlayan MMSI klonlamasını ve çoklu gemi yakınsamasını tespit eder', () => {
    const trackA = linearTrack('271777666', 38.40, 26.10, 0, 12, 5, 60);
    const trackB = linearTrack('271777666', 36.80, 28.20, 90, 11, 5, 60).map((f, idx) => ({
      ...f,
      timestampMs: T0 + idx * 60_000 + 15_000,
    }));

    // 3 farklı seyir halindeki gemi aynı dakikada aynı sahte GNSS koordinatına çekiliyor
    const spoofCluster: AisFix[] = [
      { mmsi: '271500001', timestampMs: T0 + 600_000, lat: 38.0001, lon: 26.5001, sogKnots: 12 },
      { mmsi: '271500002', timestampMs: T0 + 600_000 + 5000, lat: 38.0002, lon: 26.5002, sogKnots: 14 },
      { mmsi: '271500003', timestampMs: T0 + 600_000 + 9000, lat: 38.00015, lon: 26.50015, sogKnots: 9 },
    ];

    const res = detectAisSpoofing([...trackA, ...trackB, ...spoofCluster]);
    expect(res.alerts.some((a) => a.mmsi === '271777666' && a.rule === 'MMSI_CLONE')).toBe(true);
    expect(res.alerts.filter((a) => a.rule === 'COMMON_POINT_CONVERGENCE').length).toBe(3);
  });
});
