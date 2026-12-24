import { describe, it, expect } from 'vitest';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import { TEST_HSC_VESSEL } from './fixtures/vesselTestFixtures';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import {
  evaluateDeterministicQuadCore,
  searchCheckedNotebookDocsOrama,
} from '../src/core/deterministicQuadEngine';
import { INITIAL_KNOWLEDGE_SOURCES } from '../src/notebook/knowledgeNotebook';
import { buildClipperMarkdownNote, convertDocumentToMarkdown, generateDeterministicStudioBriefing } from '../src/notebook/notebookTools';
import { answerExecutiveQueryDeterministic } from '../src/voice/whisperOfflineAssistant';
import { findForbiddenJargon } from '../src/utils/jargonGuard';

describe('FAZ 2 — 4’lü Deterministik Çekirdek, Bilgi Defteri & Çevrimdışı Sesli Asistan', () => {
  const origin = getPortByUnlocode('TRSEF')!;
  const dest = getPortByUnlocode('GRSMI')!;
  const route = computeMaritimeSeaRoute(origin, dest, 28.5);
  const idoEge = TEST_HSC_VESSEL;

  it('1. 4’lü deterministik çekirdek (Emniyet + HiGHS Hız/Maliyet + Etki Ağı) gerçek sayısal sonuç üretir', async () => {
    const bundle = await evaluateDeterministicQuadCore({
      route,
      vessel: idoEge,
      waveHeightMeters: 0.85,
      windSpeedKnots: 12,
      fuelPriceEurPerTon: 820,
      avgTicketFareEur: 38,
      expectedLoadFactorPct: 68,
      shockScenario: 'nominal',
    });

    expect(bundle.safety.overallSafe).toBe(true);
    expect(bundle.safety.effectiveUkcMeters).toBeGreaterThan(1.2);
    expect(bundle.optimization.recommendedDailyRoundTrips).toBeGreaterThanOrEqual(1);
    expect(bundle.optimization.recommendedSpeedKnots).toBeGreaterThan(20);
    expect(bundle.optimization.dailyGrossRevenueEur).toBeGreaterThan(bundle.optimization.dailyFuelCostEur);
    expect(bundle.impactGraph.totalNodesEvaluated).toBeGreaterThan(18);
    expect(findForbiddenJargon(bundle.safety.executiveSummaryTr)).toEqual([]);
  });

  it('2. Sığ su veya aşırı dalga şokunda Emniyet Kapısı ihlali deterministik olarak yakalar', async () => {
    const stormBundle = await evaluateDeterministicQuadCore({
      route,
      vessel: idoEge,
      waveHeightMeters: 3.4, // 38.8m katamaran 2.5m sınırını aşar
      windSpeedKnots: 32,
      fuelPriceEurPerTon: 820,
      avgTicketFareEur: 38,
      expectedLoadFactorPct: 68,
      shockScenario: 'meltem_surge',
    });

    expect(stormBundle.safety.overallSafe).toBe(false);
    expect(stormBundle.safety.verdictBadgeTr).toBe('Safety Limit Exceeded');
  });

  it('3. Yerel Bilgi Defteri @orama/orama araması yalnızca işaretli kaynakları tarar ve Clipper + MarkItDown çalışır', async () => {
    const docs = INITIAL_KNOWLEDGE_SOURCES.map((s) => ({
      id: s.id,
      title: s.title,
      category: s.category,
      sourceOrigin: s.sourceOrigin,
      content: s.markdownContent,
    }));

    const hits = await searchCheckedNotebookDocsOrama(docs, 'gate-visa biometric', 3);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].title).toContain('Gate-Visa');

    // Obsidian Clipper duyuru yakalama testi
    const clipped = buildClipperMarkdownNote({
      title: 'Kuşadası Liman Başkanlığı Yaz Sefer Duyurusu',
      sourceUrl: 'https://denizcilik.uab.gov.tr/kusadasi',
      category: 'Liman Duyurusu',
      rawBody: '<h2>İskele Tahsisi</h2><p>Sabah 08:00 çıkışlarında 2 numaralı rıhtım kullanılacaktır.</p>',
      trustScore: 94,
    });
    expect(clipped.markdownContent).toContain('trust_score: 94');
    expect(clipped.markdownContent).toContain('## İskele Tahsisi');

    // MarkItDown HTML belge dönüştürme testi
    const htmlFile = new File(
      ['<h1>Tarife Tablosu</h1><p>Yetişkin Gidiş-Dönüş 45 Avro</p>'],
      'tarife.html',
      { type: 'text/html' }
    );
    const md = await convertDocumentToMarkdown(htmlFile);
    expect(md).toContain('# Tarife Tablosu');
    expect(md).toContain('45 Avro');
  });

  it('4. Çevrimdışı Sesli/Yazılı Asistan Türkçe, İngilizce ve Yunanca soruları 0 LLM ile kaynaklı yanıtlar', async () => {
    const bundle = await evaluateDeterministicQuadCore({
      route,
      vessel: idoEge,
      waveHeightMeters: 0.8,
      windSpeedKnots: 11,
      fuelPriceEurPerTon: 810,
      avgTicketFareEur: 38,
      expectedLoadFactorPct: 70,
      shockScenario: 'nominal',
    });

    const trReply = await answerExecutiveQueryDeterministic({
      query: 'Karina altı emniyet durumu nedir?',
      language: 'tr',
      route,
      vessel: idoEge,
      evalBundle: bundle,
      checkedSources: INITIAL_KNOWLEDGE_SOURCES,
    });
    expect(trReply.intentMatched).toBe('safety_depth');
    expect(trReply.answerText).toContain('İDO EGE');
    expect(findForbiddenJargon(trReply.answerText)).toEqual([]);

    const enReply = await answerExecutiveQueryDeterministic({
      query: 'What is the optimal speed and daily trip schedule?',
      language: 'en',
      route,
      vessel: idoEge,
      evalBundle: bundle,
      checkedSources: INITIAL_KNOWLEDGE_SOURCES,
    });
    expect(enReply.intentMatched).toBe('speed_schedule');
    expect(enReply.answerText).toContain('knots');

    const elReply = await answerExecutiveQueryDeterministic({
      query: 'Ποιο είναι το κέρδος και το σημείο νεκρού;',
      language: 'el',
      route,
      vessel: idoEge,
      evalBundle: bundle,
      checkedSources: INITIAL_KNOWLEDGE_SOURCES,
    });
    expect(elReply.intentMatched).toBe('breakeven_finance');
    expect(elReply.answerText).toContain('€');

    const studio = generateDeterministicStudioBriefing(
      INITIAL_KNOWLEDGE_SOURCES,
      route,
      idoEge,
      bundle
    );
    expect(studio.spokenAudioScriptTr).toContain('Sayın Yönetici');
    expect(studio.spokenAudioScriptEl).toContain('Επιτελική σύνοψη');
  });
});
