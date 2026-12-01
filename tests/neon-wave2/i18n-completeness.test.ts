import { describe, expect, it } from 'vitest';
import { validateI18nDictionaries } from '../../src/i18n/check-missing-keys';
import {
  getLocalizedReportStrings,
  getSpeechLangCode,
  SUPPORTED_LOCALES,
  translate,
} from '../../src/i18n';
import {
  buildStandaloneHtmlReport,
  computeExecutiveFeasibilityMetrics,
} from '../../src/components/ExecutiveFeasibilityReportView';
import { getPortByUnlocode } from '../../src/data/portsRegistry';
import { computeMaritimeSeaRoute } from '../../src/routing/maritimeSeaRouter';
import { evaluateDeterministicQuadCore } from '../../src/core/deterministicQuadEngine';
import {
  evaluateClassAndMaintenanceCosts,
  evaluateSixChannelCommercialModel,
} from '../../src/commercial/salesAndClassMaintenance';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';

describe('CAELUS Dalga 2 — 4 Dil (TR / EN / EL / FR) i18n Tamlık, Yer Tutucu ve Rapor Doğrulaması', () => {
  it('tr.json, en.json, el.json ve fr.json arasında %100 anahtar eşitliği, 0 boş değer ve 0 jargon doğrular', () => {
    const report = validateI18nDictionaries();

    expect(report.totalKeys).toBeGreaterThanOrEqual(55);
    expect(report.localesChecked).toEqual(['tr', 'en', 'el', 'fr']);
    expect(report.missingKeysByLocale).toEqual({ tr: [], en: [], el: [], fr: [] });
    expect(report.extraKeysByLocale).toEqual({ tr: [], en: [], el: [], fr: [] });
    expect(report.emptyValuesByLocale).toEqual({ tr: [], en: [], el: [], fr: [] });
    expect(report.placeholderMismatches).toEqual([]);
    expect(report.forbiddenJargonHits).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it('CI denetleyici eksik anahtar, bozuk yer tutucu ve yasaklı jargon durumunda hata bildirir', () => {
    const broken = validateI18nDictionaries({
      tr: { a: 'Merhaba {{name}}', b: 'Temiz metin' },
      en: { a: 'Hello {{user}}' }, // eksik 'b' + yanlış placeholder
      el: { a: 'Γεια {{name}}', b: 'WASM yasak terim' }, // yasaklı jargon
      fr: { a: 'Bonjour {{name}}', b: '   ' }, // boş değer
    });

    expect(broken.ok).toBe(false);
    expect(broken.missingKeysByLocale.en).toContain('b');
    expect(broken.placeholderMismatches.length).toBe(1);
    expect(broken.forbiddenJargonHits.length).toBe(1);
    expect(broken.emptyValuesByLocale.fr).toContain('b');
  });

  it('Arayüz, sesli asistan dil kodu ve HTML yönetici raporu tek tıkla 4 dile çevrilir', async () => {
    const origin = getPortByUnlocode('TRSEF')!;
    const dest = getPortByUnlocode('GRSMI')!;
    const route = computeMaritimeSeaRoute(origin, dest, 28);
    const evalBundle = await evaluateDeterministicQuadCore({
      route,
      vessel: null,
      waveHeightMeters: 0.8,
      windSpeedKnots: 12,
      fuelPriceEurPerTon: 815,
      avgTicketFareEur: 38,
      expectedLoadFactorPct: 68,
      shockScenario: 'nominal',
    });
    const commercial = evaluateSixChannelCommercialModel({
      baseOneWayFareEur: 38,
      dailyRoundTrips: 2,
      vesselPaxCapacity: 449,
      expectedLoadFactorPct: 68,
      operatingDaysPerYear: 215,
    });
    const maintenance = evaluateClassAndMaintenanceCosts({
      vessel: null,
      societyId: 'DNV',
      scenario: 'baseline',
    });
    const metrics = computeExecutiveFeasibilityMetrics({
      vessel: null,
      evalBundle,
      commercial,
      maintenance,
    });

    const expectedSpeech: Record<string, string> = {
      tr: 'tr-TR',
      en: 'en-US',
      el: 'el-GR',
      fr: 'fr-FR',
    };

    for (const loc of SUPPORTED_LOCALES) {
      expect(getSpeechLangCode(loc)).toBe(expectedSpeech[loc]);
      expect(translate(loc, 'wave2.redTeamResilience', { score: 82 })).toContain('82');
      const reportStrings = getLocalizedReportStrings(loc, 215);
      expect(reportStrings.sectionChannels).toContain('215');

      const html = buildStandaloneHtmlReport({
        route,
        vessel: null,
        evalBundle,
        commercial,
        maintenance,
        metrics,
        locale: loc,
      });
      expect(html).toContain(`<html lang="${loc}">`);
      expect(html).toContain(reportStrings.title);
      expect(findForbiddenJargon(html)).toEqual([]);
    }
  });
});
