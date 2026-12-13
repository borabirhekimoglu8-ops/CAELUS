import { describe, expect, it } from 'vitest';
import {
  VOYAGES_STORAGE_KEY,
  addVoyageDecision,
  createVoyage,
  loadVoyages,
  persistVoyages,
  sanitizeEvidence,
} from '../src/voyage/voyageStore';
import { stampValues } from '../src/components/home/SourceStamp';

const T0 = '2026-12-13T08:00:00.000Z';
const T1 = '2026-12-13T09:00:00.000Z';
const STAMP = { source: 'Open-Meteo', asOf: '2026-12-13T08:55:00.000Z', state: 'live' as const, windKnots: 18.4, waveMeters: 1.2, visibilityNm: 6 };

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
    },
  };
}

describe('kaynak damgası', () => {
  it('karar, o andaki koşullarla birlikte saklanır ve geri okunur', () => {
    const { list, voyage } = createVoyage([], 'TRIST', 'GRSMI', T0);
    const next = addVoyageDecision(list, voyage.id, 'Rüzgâr düşene kadar bekle', T1, STAMP);
    const storage = memoryStorage();
    persistVoyages(storage, next);
    const back = loadVoyages(storage)[0].events.at(-1);
    expect(back?.kind).toBe('decision');
    expect(back?.evidence).toEqual(STAMP);
  });

  it('veri yoksa damga yazılmaz, karar yine eklenir', () => {
    const { list, voyage } = createVoyage([], 'TRIST', 'GRSMI', T0);
    const next = addVoyageDecision(list, voyage.id, 'Not', T1, null);
    const ev = next[0].events.at(-1);
    expect(ev?.text).toBe('Not');
    expect(ev?.evidence).toBeUndefined();
  });

  it('eksik ya da bozuk damga atılır, uydurulmaz', () => {
    expect(sanitizeEvidence({ ...STAMP, source: '' })).toBeUndefined();
    expect(sanitizeEvidence({ ...STAMP, asOf: 'dün' })).toBeUndefined();
    expect(sanitizeEvidence({ ...STAMP, state: 'guess' })).toBeUndefined();
    expect(sanitizeEvidence({ source: 'X', asOf: T0, state: 'live' })).toBeUndefined();
    expect(sanitizeEvidence({ ...STAMP, windKnots: Number.NaN, waveMeters: undefined, visibilityNm: 'x' })).toBeUndefined();
    expect(sanitizeEvidence({ ...STAMP, waveMeters: Number.NaN })).toEqual({ source: 'Open-Meteo', asOf: STAMP.asOf, state: 'live', windKnots: 18.4, visibilityNm: 6 });
  });

  it('elle bozulmuş kayıttaki damga okunurken temizlenir', () => {
    const storage = memoryStorage();
    storage.setItem(
      VOYAGES_STORAGE_KEY,
      JSON.stringify([
        {
          id: 'v1', originCode: 'A', destCode: 'B', createdAt: T0, updatedAt: T1, status: 'plan',
          events: [{ at: T1, kind: 'decision', text: 'x', evidence: { source: 'S', asOf: T0, state: 'live', windKnots: 'çok' } }],
        },
      ]),
    );
    expect(loadVoyages(storage)[0].events[0].evidence).toBeUndefined();
  });

  it('damga yalnız saklanan değerleri sırayla gösterir', () => {
    expect(stampValues(STAMP, 'en')).toEqual(['wind 18.4 kn', 'wave 1.2 m', 'visibility 6.0 NM']);
    expect(stampValues({ source: 'S', asOf: T0, state: 'cached', waveMeters: 0.5 }, 'tr')).toEqual(['dalga 0.5 m']);
  });
});
