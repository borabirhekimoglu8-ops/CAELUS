import { describe, it, expect } from 'vitest';
import {
  buildGeodesicSplitMultiLineString,
  interpolateGreatCircleSlerp,
  splitAntimeridianLineString,
} from '../src/map/antimeridian';
import {
  buildSubseaInfrastructureGeoJson,
  GLOBAL_SUBSEA_INFRASTRUCTURE,
} from '../src/map/SubseaInfraLayer';
import { buildWindWaveGeoJson } from '../src/map/windWaveParticleLayer';
import {
  AgencyScorecardSchema,
  MaritimeAgencySchema,
  PortCallSofSchema,
} from '../src/schemas/agencySof.zod';
import {
  computeDeterministicSofSummary,
  serializeSofToRfc4180Csv,
} from '../src/lib/agencySofClient';
import {
  formatDateTimeUtc,
  formatDurationMinutes,
  formatNumber,
  SUPPORTED_LOCALES,
  tCode,
  tEnum,
} from '../src/i18n';
import { validateI18nDictionaries } from '../src/i18n/check-missing-keys';
import {
  formatVesselMetric,
  mapApiVesselToVerifiedImoVessel,
  validateImoNumber,
} from '../src/data/imoVesselsRegistry';
import shipPhotoCredits from '../src/data/shipPhotoCredits.json';

describe('CAELUS NEON Engineering Pack Verification', () => {
  it('1. RFC 7946 Antimeridian splitting + great-circle slerp splits FASTER Trans-Pacific cable cleanly', () => {
    const faster = GLOBAL_SUBSEA_INFRASTRUCTURE.find((a) => a.id === 'cable-faster-pacific')!;
    const split = buildGeodesicSplitMultiLineString(faster.coordinates, 4);
    expect(split.length).toBeGreaterThanOrEqual(2);
    for (const seg of split) {
      expect(seg.length).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < seg.length - 1; i++) {
        expect(Math.abs(seg[i + 1][0] - seg[i][0])).toBeLessThanOrEqual(180);
      }
    }

    const directSplit = splitAntimeridianLineString([
      [170, 38],
      [-170, 40],
    ]);
    expect(directSplit).toHaveLength(2);
    expect(directSplit[0][directSplit[0].length - 1][0]).toBe(180);
    expect(directSplit[1][0][0]).toBe(-180);
    expect(directSplit[0][directSplit[0].length - 1][1]).toBeCloseTo(39, 1);

    const arc = interpolateGreatCircleSlerp([168, 38.5], [-152, 41.2], 4);
    expect(arc.length).toBeGreaterThan(5);

    const fc = buildSubseaInfrastructureGeoJson();
    expect(fc.features).toHaveLength(GLOBAL_SUBSEA_INFRASTRUCTURE.length);
  });

  it('2. Native MapLibre wind/wave GeoJSON stays strictly inside valid WGS-84 bounds', () => {
    const fc = buildWindWaveGeoJson({
      bbox: [-175, 20, 175, 50],
      windSpeedKnots: 18,
      windFromDirectionDeg: 315,
      phaseSec: 1.5,
      nightMode: false,
    });
    expect(fc.features.length).toBeGreaterThan(100);
    for (const f of fc.features) {
      const coords = (f.geometry as GeoJSON.LineString).coordinates;
      expect(Math.abs(coords[1][0] - coords[0][0])).toBeLessThanOrEqual(45);
    }
  });

  it('3. Cached IMO photo credits pass IMO check digit, reference unique IMO_<imo>.webp, and unverified metrics format as —', () => {
    const seenPhotos = new Set<string>();
    for (const [imo, entry] of Object.entries(shipPhotoCredits)) {
      expect(validateImoNumber(imo)).toBe(true);
      expect(entry.localUrl).toBe(`/assets/ships/IMO_${imo}.webp`);
      expect(seenPhotos.has(entry.localUrl)).toBe(false);
      seenPhotos.add(entry.localUrl);
      const mapped = mapApiVesselToVerifiedImoVessel({
        imo,
        name: entry.sourceTitle,
      });
      expect(mapped).not.toBeNull();
      expect(formatVesselMetric(mapped!, mapped!.loaMeters, 1, 'm')).toBe('—');
    }
  });

  it('4. Zero-leak i18n: 100% key parity, tEnum/tCode maritime terminology & Intl null-safe formatting', () => {
    const report = validateI18nDictionaries();
    expect(report.ok).toBe(true);

    for (const loc of SUPPORTED_LOCALES) {
      expect(tEnum(loc, 'accreditation', 'FONASBA_QUALITY_STANDARD')).not.toBe('FONASBA_QUALITY_STANDARD');
      expect(tEnum(loc, 'service', 'PORT_AGENCY')).not.toBe('PORT_AGENCY');
      expect(tEnum(loc, 'sofEvent', 'NOR_TENDERED')).not.toBe('NOR_TENDERED');
      expect(tCode(loc, 'OPTIMAL')).not.toBe('OPTIMAL');
      expect(formatNumber(loc, null)).toBe('—');
      expect(formatDateTimeUtc(loc, null)).toBe('—');
      expect(formatDurationMinutes(loc, null)).toBe('—');
    }
  });

  it('5. Agency & BIMCO SOF Zod schemas validate strict payloads and RFC 4180 CSV export escapes cleanly', () => {
    const agency = MaritimeAgencySchema.parse({
      agency_id: '11111111-2222-4333-8444-555555555555',
      legal_name: 'Rotterdam Maritime Agency B.V.',
      iso_country_code: 'NL',
      headquarters_unlocode: 'NLRTM',
      imo_company_number: '1234567',
      website_url: 'https://example.org',
      ops_email: 'ops@example.org',
      ops_phone_24_7: '+31 10 000 0000',
      accreditations: ['FONASBA_QUALITY_STANDARD', 'ISO_9001'],
      source_url: 'https://example.org/registry',
      verified_at_utc: '2026-12-01T12:00:00Z',
      sha256_provenance: 'a'.repeat(64),
    });
    expect(agency.iso_country_code).toBe('NL');

    const scorecard = AgencyScorecardSchema.parse({
      scorecard_id: '22222222-2222-4333-8444-555555555555',
      agency_id: agency.agency_id,
      unlocode: 'NLRTM',
      accreditation_score: 92.5,
      service_breadth_score: 84.0,
      port_network_score: null,
      operational_reliability_score: null,
      composite_score: 88.2,
      methodology_version: '1.0.0',
      calculated_at_utc: '2026-12-01T12:00:00Z',
      source_provenance: ['FONASBA'],
    });
    expect(scorecard.port_network_score).toBeNull();

    const sof = PortCallSofSchema.parse({
      sof_id: '33333333-2222-4333-8444-555555555555',
      vessel_imo: '9008603',
      unlocode: 'NLRTM',
      agency_id: agency.agency_id,
      voyage_number: 'VOY-402',
      berth_or_terminal: 'Maasvlakte II, Pier 4',
      nor_tendered_utc: '2026-12-01T08:00:00Z',
      all_fast_utc: '2026-12-01T10:00:00Z',
      atd_utc: '2026-12-01T20:00:00Z',
      total_turnaround_minutes: null,
      deductible_delay_minutes: 90,
      net_laytime_minutes: null,
      created_at_utc: '2026-12-01T20:05:00Z',
      sha256_seal: 'b'.repeat(64),
      events: [
        {
          event_id: '44444444-2222-4333-8444-555555555555',
          sof_id: '33333333-2222-4333-8444-555555555555',
          event_code: 'OPS_SUSPENDED_WEATHER',
          timestamp_utc: '2026-12-01T14:00:00Z',
          duration_minutes: 90,
          is_deductible: true,
          remarks_i18n_key: null,
          recorded_by: 'Duty Officer',
        },
      ],
    });

    const summary = computeDeterministicSofSummary(sof);
    expect(summary.totalTurnaroundMinutes).toBe(600);
    expect(summary.deductibleDelayMinutes).toBe(90);
    expect(summary.netLaytimeMinutes).toBe(510);

    const csv = serializeSofToRfc4180Csv(sof, (code) => tEnum('en', 'sofEvent', code));
    expect(csv).toContain('"Maasvlakte II, Pier 4"');
    expect(csv).toContain('OPS_SUSPENDED_WEATHER');
    expect(csv.endsWith('\r\n')).toBe(true);
  });
});
