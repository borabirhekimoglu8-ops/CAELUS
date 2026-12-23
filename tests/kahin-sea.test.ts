import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShipCertificate } from '../src/domain/portEntry/certificateTracker';
import { askKahin } from '../src/rattle/kahin';
import type { ComputedSeaRoute } from '../src/routing/maritimeSeaRouter';
import {
  deriveKahinArrival,
  formatCompactDelay,
  formatCompactMetres,
  isKahinQuestion,
  parseKahinFieldInput,
  planBreakingWaveM,
  presetsForKahinField,
  scalePeriodForWave,
  toUtcDateTimeLocal,
} from '../src/sea/kahinSea';
import { certificateEndOfDayMs } from '../src/views/PortEntry/KahinCard';
import { KAHIN_TEXT, type Lang } from '../src/views/PortEntry/kahin/words';

const program = new Uint8Array(readFileSync(path.resolve('public/rattle/kahin.elf')));

const SAMPLE_ROUTE = {
  origin: {
    unlocode: 'TRIST',
    name: 'İstanbul',
    country: 'TR',
    continentLabel: 'Europe',
    regionLabel: 'Marmara',
    lat: 41.005,
    lon: 28.976,
    maxDepthMeters: 14.5,
    maxLoaMeters: 320,
    schengenGate: false,
    customs24h: true,
    ecaZone: false,
    breakwaterExit: [28.98, 40.99],
  },
  destination: {
    unlocode: 'ESALG',
    name: 'Algeciras',
    country: 'ES',
    continentLabel: 'Europe',
    regionLabel: 'Western Med',
    lat: 36.133,
    lon: -5.435,
    maxDepthMeters: 16.5,
    maxLoaMeters: 400,
    schengenGate: true,
    customs24h: true,
    ecaZone: false,
    breakwaterExit: [-5.41, 36.12],
  },
  viaPoints: [],
  pathCoords: [
    [28.976, 41.005],
    [-5.435, 36.133],
  ],
  timestamps: [0, 360000],
  totalDistanceNm: 1800,
  estimatedHours: 90,
  minChannelDepthMeters: 16.5,
  chokepointsTransited: ['Dardanelles'],
  bathymetryProfile: [],
  originTurningBasin: {
    portUnlocode: 'TRIST',
    centerCoord: [28.98, 40.99],
    diameterMeters: 500,
    radiusMeters: 250,
    polygonRing: [],
    windDriftVector: { fromCoord: [28.98, 40.99], toCoord: [28.98, 40.99], driftSpeedKnots: 0, driftHeadingDeg: 0 },
  },
  destinationTurningBasin: {
    portUnlocode: 'ESALG',
    centerCoord: [-5.41, 36.12],
    diameterMeters: 500,
    radiusMeters: 250,
    polygonRing: [],
    windDriftVector: { fromCoord: [-5.41, 36.12], toCoord: [-5.41, 36.12], driftSpeedKnots: 0, driftHeadingDeg: 0 },
  },
  routingEngine: 'eurostat-marnet',
  crossesLand: false,
  waypointsUsed: [],
  straitNotesTr: [],
  routeStatus: 'OPTIMAL',
  haversineDistanceNm: 1450,
  detourRatio: 1.24,
} satisfies ComputedSeaRoute;

describe('kahinSea pure helpers', () => {
  it('recognises Kâhin trigger questions across languages and ignores ordinary sea queries', () => {
    expect(isKahinQuestion('Planımı ne bozar?')).toBe(true);
    expect(isKahinQuestion('  kâhin  ')).toBe(true);
    expect(isKahinQuestion('Ne kadar gecikebilirim?')).toBe(true);
    expect(isKahinQuestion('What would break my plan?')).toBe(true);
    expect(isKahinQuestion('What breaks the plan?')).toBe(true);
    expect(isKahinQuestion('Τι θα χαλάσει το σχέδιό μου;')).toBe(true);
    expect(isKahinQuestion('Qu’est-ce qui casserait mon plan ?')).toBe(true);
    expect(isKahinQuestion('¿Qué rompería mi plan?', ['¿Qué rompería mi plan?'])).toBe(true);

    expect(isKahinQuestion('')).toBe(false);
    expect(isKahinQuestion('Rotterdam çevresinde bugün deniz durumu nasıl?')).toBe(false);
    expect(isKahinQuestion('Bu rotada hangi boğazlardan geçiyorum?')).toBe(false);
    expect(isKahinQuestion('What is needed to enter Algeciras?')).toBe(false);
  });

  it('uses an already-computed route arrival time without recalculating or minute-rounding, falls back to distance/speed only when both exist, and leaves ETA unknown when speed or distance is missing', () => {
    const nowMs = Date.parse('2026-12-23T12:00:15.000Z');
    const precomputedEtaMs = Date.parse('2026-12-27T07:23:19.000Z');

    // 1. Precomputed route arrival time is kept verbatim (no second ETA calculation, no Math.ceil minute rounding).
    const withComputed = deriveKahinArrival({
      route: SAMPLE_ROUTE,
      computedEtaMs: precomputedEtaMs,
      speedOverrideKnots: 15,
      vesselSpeedKnots: 18,
      nowMs,
    });
    expect(withComputed.etaMs).toBe(precomputedEtaMs);
    expect(withComputed.etaIsEstimate).toBe(false);

    // 2. When the route screen has no timestamp yet, distance / speed is passed unrounded (kahin.ts rounds it).
    const fromDistanceAndSpeed = deriveKahinArrival({
      route: SAMPLE_ROUTE,
      speedOverrideKnots: 15,
      vesselSpeedKnots: 18,
      nowMs,
    });
    expect(fromDistanceAndSpeed.arrivalPlace).toEqual({
      lat: 36.133,
      lon: -5.435,
      name: 'Algeciras',
      unlocode: 'ESALG',
      maxDepthMeters: 16.5,
    });
    expect(fromDistanceAndSpeed.routeLabel).toBe('İstanbul → Algeciras');
    // Exact unrounded instant: 12:00:15.000Z + 120 h = 2026-12-28T12:00:15.000Z
    expect(fromDistanceAndSpeed.etaMs).toBe(Date.parse('2026-12-28T12:00:15.000Z'));
    expect(fromDistanceAndSpeed.etaIsEstimate).toBe(true);

    // 3. When speed is missing (no ship selected and no speed override), ETA is unknown (null) — never a guessed 20 kn default.
    const missingSpeed = deriveKahinArrival({
      route: SAMPLE_ROUTE,
      speedOverrideKnots: null,
      vesselSpeedKnots: null,
      nowMs,
    });
    expect(missingSpeed.arrivalPlace?.name).toBe('Algeciras');
    expect(missingSpeed.etaMs).toBeNull();
    expect(missingSpeed.etaIsEstimate).toBe(false);

    // 4. When distance is missing/zero, ETA is unknown (null).
    const missingDistance = deriveKahinArrival({
      route: { ...SAMPLE_ROUTE, totalDistanceNm: 0 },
      vesselSpeedKnots: 15,
      nowMs,
    });
    expect(missingDistance.etaMs).toBeNull();

    // 5. Without a route, nothing is invented.
    const empty = deriveKahinArrival({ route: null, nowMs });
    expect(empty).toEqual({
      arrivalPlace: null,
      routeLabel: null,
      etaMs: null,
      etaIsEstimate: false,
    });
  });

  it('parses syntax only (with no 400 cap in TypeScript) so range checks belong solely to askKahin', () => {
    expect(parseKahinFieldInput('opens', '2026-12-28T10:00')).toBe(Date.parse('2026-12-28T10:00:00.000Z'));
    expect(parseKahinFieldInput('closes', '2026-12-28T20:30:00Z')).toBe(Date.parse('2026-12-28T20:30:00.000Z'));
    expect(parseKahinFieldInput('opens', 'not-a-date')).toBeNull();
    expect(parseKahinFieldInput('opens', '')).toBeNull();

    expect(parseKahinFieldInput('draft', '9,4')).toBeCloseTo(9.4);
    expect(parseKahinFieldInput('waveLimit', '2.5')).toBeCloseTo(2.5);
    expect(parseKahinFieldInput('stay', '0')).toBe(0);
    // Values > 400 (such as a 480-hour / 20-day port stay) are parsed without any TypeScript cap and accepted by askKahin.
    expect(parseKahinFieldInput('stay', '480')).toBe(480);
    // Negative or huge numbers parse as numbers so askKahin itself rejects them with RangeError.
    expect(parseKahinFieldInput('draft', '-1')).toBe(-1);
    expect(parseKahinFieldInput('depth', '1000000000')).toBe(1_000_000_000);
    expect(parseKahinFieldInput('margin', '1,2,3')).toBeNull();
    expect(parseKahinFieldInput('waveLimit', 'abc')).toBeNull();
  });

  it('shares certificateEndOfDayMs from KahinCard so expiry instants are converted in one place', () => {
    const dated = { id: 'c1', imo: '9074729', kind: 'smc', expiresOn: '2027-01-11' } as ShipCertificate;
    const undated = { id: 'c2', imo: '9074729', kind: 'smc', expiresOn: null } as ShipCertificate;
    expect(certificateEndOfDayMs(dated)).toBe(Date.parse('2027-01-11T23:59:00Z'));
    expect(certificateEndOfDayMs(undated)).toBeNull();
  });

  it('builds presets without inventing times when ETA is unknown, and surfaces real ship draft / port depth first', () => {
    const labels = {
      beforeHours: (h: number) => `${h} saat önce`,
      onArrival: 'Varınca',
      afterHours: (h: number) => `${h} saat sonra`,
    };
    expect(
      presetsForKahinField('opens', { etaMs: null, locale: 'tr-TR', hoursUnit: 'sa', labels }),
    ).toEqual([]);
    expect(
      presetsForKahinField('closes', { etaMs: null, locale: 'tr-TR', hoursUnit: 'sa', labels }),
    ).toEqual([]);

    const etaMs = Date.parse('2026-12-28T12:00:00.000Z');
    const opens = presetsForKahinField('opens', { etaMs, locale: 'tr-TR', hoursUnit: 'sa', labels });
    expect(opens.map((p) => p.rawValue)).toEqual([
      toUtcDateTimeLocal(Date.parse('2026-12-28T10:00:00.000Z')),
      toUtcDateTimeLocal(Date.parse('2026-12-28T12:00:00.000Z')),
      toUtcDateTimeLocal(Date.parse('2026-12-28T15:00:00.000Z')),
    ]);

    const drafts = presetsForKahinField('draft', {
      etaMs,
      locale: 'tr-TR',
      hoursUnit: 'sa',
      labels,
      vesselDraftM: 6.8,
      vesselName: 'AEGEAN QUEEN',
    });
    expect(drafts[0]).toEqual({ label: 'AEGEAN QUEEN · 6,8 m', rawValue: '6.8', echoLabel: '6,8 m' });
    expect(drafts).toHaveLength(3);

    const depths = presetsForKahinField('depth', {
      etaMs,
      locale: 'tr-TR',
      hoursUnit: 'sa',
      labels,
      portMaxDepthM: 16.5,
      portCode: 'ESALG',
    });
    expect(depths[0]).toEqual({ label: 'ESALG · 16,5 m', rawValue: '16.5', echoLabel: '16,5 m' });
  });

  it('computes the drawn plan-breaking wave strictly from askKahin waveM + waveRiseCm / 100 and formats Rattle margins across locales', () => {
    const etaMs = Date.parse('2027-01-10T08:00:00Z');
    const answer = askKahin(program, {
      etaMs,
      windowOpensMs: Date.parse('2027-01-10T06:00:00Z'),
      windowClosesMs: Date.parse('2027-01-10T20:00:00Z'),
      stayHours: 12,
      draftM: 10.5,
      marginM: 1.0,
      depthM: 14.0,
      waveM: 0.56,
      waveLimitM: 2.5,
      certificateEndsMs: [],
    });
    expect(answer.waveRiseCm).toBe(195);
    expect(answer.waterLossCm).toBe(251);
    expect(answer.windowDelayMin).toBe(721);

    expect(planBreakingWaveM(0.56, answer)).toBe(2.51);
    expect(planBreakingWaveM(null, answer)).toBeNull();
    expect(planBreakingWaveM(0, answer)).toBeNull();
    expect(planBreakingWaveM(0.56, { ...answer, waveRiseCm: 0 })).toBeNull();
    expect(planBreakingWaveM(0.56, { ...answer, waveRiseCm: null })).toBeNull();

    expect(scalePeriodForWave(6, 0.56, 2.51)).toBeCloseTo(6 * Math.sqrt(2.51 / 0.56), 1);
    expect(scalePeriodForWave(null, 0.56, 2.51)).toBeNull();

    expect(formatCompactDelay(answer.leastDelayMin, 'tr')).toEqual({ text: '12,0 sa', state: 'ok' });
    expect(formatCompactMetres(answer.waterLossCm, 'tr')).toEqual({ text: '2,51 m', state: 'ok' });
    expect(formatCompactMetres(answer.waveRiseCm, 'tr')).toEqual({ text: '1,95 m', state: 'ok' });
    expect(formatCompactDelay(0, 'en')).toEqual({ text: 'broken already', state: 'broken' });
    expect(formatCompactDelay(null, 'tr')).toEqual({ text: 'bilinmiyor', state: 'unknown' });

    for (const lang of Object.keys(KAHIN_TEXT) as Lang[]) {
      expect(formatCompactDelay(45, lang).text.length).toBeGreaterThan(0);
      expect(formatCompactMetres(195, lang).text.length).toBeGreaterThan(0);
    }
  });
});
