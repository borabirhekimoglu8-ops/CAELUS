import { describe, expect, it } from 'vitest';
import { localizeResearchCitationText } from '../src/i18n/runtimeLocalizer';

// Every research source card that the daemon's web research agent can produce
// (crates/caelus_assistant/src/core_brain.rs), with the Turkish text it sends.
// Which cards appear depends on which live feeds answered, so each one needs a translation.
const DAEMON_CITATIONS = [
  {
    id: 'open-meteo-marine-straits',
    title: 'Open-Meteo Marine — Türk Boğazları Dalga ve Akıntı Telemetrisi',
    summary: 'Anlamlı dalga yüksekliği Hs=0.42 m, periyot Tp=5.1 s, yüzey akıntı hızı=0.80 m/s.',
    mode: 'CANLI',
  },
  {
    id: 'open-meteo-marine-straits',
    title: 'Open-Meteo Marine — Türk Boğazları Dalga Önbelleği',
    summary: 'Kaydedilmiş anlamlı dalga yüksekliği Hs=0.42 m.',
    mode: 'ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: 2026-12-12T01:00:00Z)',
  },
  {
    id: 'ecb-fx-daily',
    title: 'Avrupa Merkez Bankası (ECB) Günlük Denizcilik Döviz Kurları',
    summary: 'EUR/USD=1.1734, EUR/TRY=49.87 (Resmi ECB XML akışı).',
    mode: 'CANLI',
  },
  {
    id: 'ecb-fx-daily',
    title: 'Avrupa Merkez Bankası (ECB) Döviz Önbelleği',
    summary: 'EUR/USD=1.1734, EUR/TRY=49.87.',
    mode: 'ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: 2026-12-12T01:00:00Z)',
  },
  {
    id: 'opensanctions-maritime-consolidated',
    title: 'OpenSanctions Maritime (OFAC / EU / UN / UK / MOU Detentions)',
    summary:
      'Doğrulanmış denizcilik yaptırım ve liman devleti kontrolü veri tabanı (258 bayt, Verify_Sanction_Lock kapısına bağlı).',
    mode: 'ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: 2026-12-12T01:00:00Z)',
  },
  {
    id: 'imf-portwatch-chokepoints',
    title: 'IMF PortWatch — Küresel Boğazlar ve Liman Trafik Gözlemi',
    summary: 'Türk Boğazları, Süveyş ve küresel deniz geçitleri gerçek gözlem paketi (1234 bayt).',
    mode: 'ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: 2026-12-12T01:00:00Z)',
  },
  {
    id: 'usgs-marine-seismic',
    title: 'USGS / UNESCO NEAMTWS Deniz Sismik ve Tsunami İzleme',
    summary: 'Son 24 saatlik küresel sismik GeoJSON akışı (312 kayıt).',
    mode: 'ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: 2026-12-12T01:00:00Z)',
  },
];

const TURKISH_ONLY_CHAR_RE = /[ğĞşŞıİ]/;

describe('research source cards in English, Greek and French', () => {
  for (const loc of ['en', 'el', 'fr'] as const) {
    it(`leave no Turkish text in ${loc}`, () => {
      for (const cit of DAEMON_CITATIONS) {
        const out = localizeResearchCitationText(cit, loc);
        const text = `${out.title} ${out.summary} ${out.mode}`;
        expect(TURKISH_ONLY_CHAR_RE.test(text), `${cit.id}: ${text}`).toBe(false);
      }
    });
  }

  it('keeps the exchange rates exactly as the ECB feed gave them', () => {
    const out = localizeResearchCitationText(DAEMON_CITATIONS[2], 'en');
    expect(out.summary).toContain('EUR/USD=1.1734, EUR/TRY=49.87');
  });

  it('leaves Turkish untouched', () => {
    const out = localizeResearchCitationText(DAEMON_CITATIONS[2], 'tr');
    expect(out.title).toBe(DAEMON_CITATIONS[2].title);
  });
});
