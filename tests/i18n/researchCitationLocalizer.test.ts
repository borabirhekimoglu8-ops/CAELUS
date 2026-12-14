import { describe, it, expect } from 'vitest';
import { localizeResearchCitationText } from '../../src/i18n/runtimeLocalizer';

// The Rust research kernel emits Turkish citation titles and summaries.
// Non-Turkish locales must never show them, whether the feed was live or cached.
const TURKISH_ONLY_CHARS = /[ğĞşŞıİ]/;

const CITATIONS = [
  {
    id: 'ecb-fx-daily',
    title: 'Avrupa Merkez Bankası (ECB) Günlük Denizcilik Döviz Kurları',
    summary: 'EUR/USD=1.0512, EUR/TRY=36.80 (Resmi ECB XML akışı).',
    mode: 'CANLI',
  },
  {
    id: 'ecb-fx-daily',
    title: 'Avrupa Merkez Bankası (ECB) Döviz Önbelleği',
    summary: 'EUR/USD=N/A, EUR/TRY=N/A.',
    mode: 'ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: 2026-12-14T06:00:00Z)',
  },
  {
    id: 'usgs-marine-seismic',
    title: 'USGS / UNESCO NEAMTWS Deniz Sismik ve Tsunami İzleme',
    summary: 'Son 24 saatlik küresel sismik GeoJSON akışı (42 kayıt).',
    mode: 'ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: 2026-12-14T06:00:00Z)',
  },
  {
    id: 'imf-portwatch-chokepoints',
    title: 'IMF PortWatch — Küresel Boğazlar ve Liman Trafik Gözlemi',
    summary: 'Türk Boğazları, Süveyş ve küresel deniz geçitleri gerçek gözlem paketi (1234 bayt).',
    mode: 'ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: 2026-12-14T06:00:00Z)',
  },
  {
    id: 'opensanctions-maritime-consolidated',
    title: 'OpenSanctions Maritime (OFAC / EU / UN / UK / MOU Detentions)',
    summary:
      'Doğrulanmış denizcilik yaptırım ve liman devleti kontrolü veri tabanı (999 bayt, Verify_Sanction_Lock kapısına bağlı).',
    mode: 'ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: 2026-12-14T06:00:00Z)',
  },
];

describe('research citation localizer', () => {
  for (const locale of ['en', 'el', 'fr'] as const) {
    it(`shows no Turkish citation text in ${locale}`, () => {
      for (const cit of CITATIONS) {
        const out = localizeResearchCitationText(cit, locale);
        expect(`${out.title} ${out.summary} ${out.mode}`).not.toMatch(TURKISH_ONLY_CHARS);
      }
    });
  }

  it('keeps the ECB rates in the translated summary', () => {
    const out = localizeResearchCitationText(CITATIONS[0], 'en');
    expect(out.title).toBe('European Central Bank (ECB) — Daily FX Rates');
    expect(out.summary).toBe('EUR/USD=1.0512, EUR/TRY=36.80 (official ECB XML feed).');
  });

  it('leaves Turkish untouched', () => {
    const out = localizeResearchCitationText(CITATIONS[0], 'tr');
    expect(out.title).toBe(CITATIONS[0].title);
    expect(out.summary).toBe(CITATIONS[0].summary);
  });
});
