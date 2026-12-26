import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import {
  build90SecondExecutiveBriefing,
  executeDualBrainCommand,
  resolveDeterministicToolCall,
  type AssistantScreenContext,
} from '../src/voice/dualBrainAssistant';
import {
  buildInitialDeckLogEntries,
  createSignedDeckLogEntry,
  exportSignedDeckLogJson,
  verifyDeckLogChain,
} from '../src/operations/voiceDeckLogbook';
import { scanWatchlistAnomalies } from '../src/operations/watchlistEngine';
import {
  SAMPLE_MARITIME_EMAILS,
  translateAndExtractCorrespondence,
} from '../src/operations/correspondenceTranslator';
import {
  classifyDroppedFile,
  ingestDroppedFileUniversal,
} from '../src/ingestion/universalDocumentIngestor';
import {
  installOfflineFetchGuard,
  isExternalNetworkUrl,
  isOfflineModeEnabled,
  resetOfflineModeTelemetry,
  setOfflineModeEnabled,
} from '../src/core/offlineModeController';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import { TEST_HSC_VESSEL } from './fixtures/vesselTestFixtures';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import { evaluateDeterministicQuadCore } from '../src/core/deterministicQuadEngine';
import { INITIAL_KNOWLEDGE_SOURCES } from '../src/notebook/knowledgeNotebook';
import { findForbiddenJargon } from '../src/utils/jargonGuard';
import { I18nProvider, type CaelusLocale } from '../src/i18n';
import { DeckLogbookDrawer } from '../src/components/DeckLogbookDrawer';

vi.mock('../src/map/MaritimeMapScene', () => ({
  MaritimeMapScene: ({ route, globeMode }: any) => (
    <div data-testid="mock-maritime-map" data-globe={String(globeMode)}>
      Harita Sahnesi: {route.origin.unlocode} → {route.destination.unlocode}
    </div>
  ),
}));

import App from '../src/App';

describe('NEON — Çift Beyinli Asistan, Cmd+K, Belge Yutucu, Seyir Defteri, Watchlist, Yazışma Çevirmeni & Uçak Modu', () => {
  beforeEach(() => {
    resetOfflineModeTelemetry();
  });

  const trsef = getPortByUnlocode('TRSEF')!;
  const grsmi = getPortByUnlocode('GRSMI')!;
  const idoEge = TEST_HSC_VESSEL;

  it('1. Çift Beyinli Asistan TR/EN/EL sesli komutları JSON araç çağrısına çevirip harita/hız/klas/90sn brifing yürütür (0 Halüsinasyon, 0 Jargon)', async () => {
    const route = computeMaritimeSeaRoute(trsef, grsmi, 28.5);
    const evalBundle = await evaluateDeterministicQuadCore({
      route,
      vessel: idoEge,
      waveHeightMeters: 0.85,
      windSpeedKnots: 12,
      fuelPriceEurPerTon: 820,
      avgTicketFareEur: 38,
      expectedLoadFactorPct: 68,
      shockScenario: 'nominal',
    });

    const ctx: AssistantScreenContext = {
      screen: 'passage',
      homeTab: 'passage',
      activeDrawer: null,
      viewMode: 'map3d',
      route,
      vessel: idoEge,
      evalBundle,
      commercial: null,
      maintenance: null,
      selectedClassId: 'TURK_LOYDU',
      maintenanceScenario: 'baseline',
      checkedSources: INITIAL_KNOWLEDGE_SOURCES,
      speedOverrideKnots: null,
      offlineMode: true,
      watchlistAlertCount: 3,
    };

    // Rota açma komutu (TR)
    const opened: string[] = [];
    const openRes = await executeDualBrainCommand({
      query: "Sığacık'tan Samos'a rota aç",
      language: 'tr',
      context: ctx,
      dispatchers: {
        onOpenRoute: (o, d) => opened.push(`${o.unlocode}->${d.unlocode}`),
      },
    });
    expect(openRes.toolCall.toolName).toBe('open_route');
    expect(opened).toEqual(['TRSEF->GRSMI']);
    expect(findForbiddenJargon(openRes.answerText)).toEqual([]);

    // Hız değiştirme komutu (TR + EN + EL)
    let updatedSpeed = 0;
    const speedRes = await executeDualBrainCommand({
      query: 'Hızı 24 knot yap',
      language: 'tr',
      context: ctx,
      dispatchers: { onSetSpeedKnots: (kn) => (updatedSpeed = kn) },
    });
    expect(speedRes.toolCall.toolName).toBe('set_vessel_speed');
    expect(updatedSpeed).toBe(24);
    expect(speedRes.answerText).toContain('24 knot');
    expect(findForbiddenJargon(speedRes.answerText)).toEqual([]);

    const elSpeedTool = resolveDeterministicToolCall('Αλλαγή ταχύτητας στους 22 κόμβους', 'el', ctx);
    expect(elSpeedTool.toolName).toBe('set_vessel_speed');
    expect(elSpeedTool.args.speedKnots).toBe(22);

    // Klas maliyetini ekrana getirme
    let shownClass = '';
    const classRes = await executeDualBrainCommand({
      query: 'DNV klas maliyetini göster',
      language: 'tr',
      context: ctx,
      dispatchers: { onShowClassMaintenance: (soc) => (shownClass = soc || '') },
    });
    expect(classRes.toolCall.toolName).toBe('show_class_maintenance');
    expect(shownClass).toBe('DNV');
    expect(classRes.answerText).toContain('DNV Maritime');
    expect(findForbiddenJargon(classRes.answerText)).toEqual([]);

    // 90 saniyelik sesli yönetici brifingi (TR / EN / EL)
    const briefTr = build90SecondExecutiveBriefing(ctx, 'tr');
    const briefEn = build90SecondExecutiveBriefing(ctx, 'en');
    const briefEl = build90SecondExecutiveBriefing(ctx, 'el');
    expect(briefTr.estimatedSeconds).toBe(90);
    expect(briefTr.text.length).toBeGreaterThan(450);
    expect(briefEn.text).toContain('90-second');
    expect(briefEl.text).toContain('Επιτελική ενημέρωση');
    expect(findForbiddenJargon(briefTr.text)).toEqual([]);
  });

  it('2. Çevrimdışı Sesli Seyir & Olay Defteri boş başlar, notu SHA-256 hash zinciriyle imzalar ve tahrifatı yakalar', () => {
    const initial = buildInitialDeckLogEntries();
    expect(initial).toEqual([]);

    const first = createSignedDeckLogEntry({
      rawTranscript: '07:15 rıhtım 1 seyir öncesi ana makine kontrolü tamamlandı, rüzgar 11 kt KD',
      sequenceNumber: 1,
      previousHash: 'GENESIS-CAELUS-LOG-0000',
      vesselImo: '8607933',
      vesselName: 'İDO EGE',
      corridorCode: 'TRSEF-GRSMI',
    });
    const second = createSignedDeckLogEntry({
      rawTranscript: '08:42 rıhtım 3 palamar verildi, rüzgar 22 kt KD',
      sequenceNumber: 2,
      previousHash: first.signatureHex,
      vesselImo: '8607933',
      vesselName: 'İDO EGE',
      corridorCode: 'TRSEF-GRSMI',
    });

    expect(second.eventTimeLocal).toBe('08:42');
    expect(second.berthOrPosition.toLowerCase()).toContain('rıhtım 3');
    expect(second.windSummary).toBe('22 kt KD');
    expect(second.category).toBe('Mooring / Berthing');
    expect(second.signatureHex).toMatch(/^[0-9a-f]{64}$/);

    const validChain = verifyDeckLogChain([second, first]);
    expect(validChain.allValid).toBe(true);
    expect(validChain.checkedCount).toBe(2);

    // Tahrifat testi: metni değiştirince zincir kırılmalı
    const tampered = { ...second, officialLogRowTr: 'DEĞİŞTİRİLDİ', rawTranscript: 'DEĞİŞTİRİLDİ' };
    const brokenChain = verifyDeckLogChain([tampered, first]);
    expect(brokenChain.allValid).toBe(false);
    expect(brokenChain.brokenIds).toContain(second.id);

    const exported = exportSignedDeckLogJson([second, first]);
    expect(exported).toContain('caelus.deck_logbook.signed.v1');
    expect(exported).toContain(second.signatureHex);
  });

  it('2b. Seyir Defteri çekmecesi TR / EN / EL / FR dillerinin tamamında boş durum metni gösterir', () => {
    const expectedByLocale: Record<CaelusLocale, string> = {
      tr: 'Henüz kayıt yok.',
      en: 'No entries yet.',
      el: 'Δεν υπάρχουν ακόμη καταχωρήσεις.',
      fr: 'Aucune entrée pour l’instant.',
    };

    for (const locale of ['tr', 'en', 'el', 'fr'] as const) {
      const { unmount } = render(
        <I18nProvider initialLocale={locale}>
          <DeckLogbookDrawer entries={[]} onAddEntry={async () => {}} />
        </I18nProvider>
      );
      const emptyEl = screen.getByTestId('deck-logbook-empty-state');
      expect(emptyEl.textContent).toContain(expectedByLocale[locale]);
      expect(screen.queryAllByTestId('deck-logbook-entry')).toHaveLength(0);
      unmount();
    }
  });

  it('3. Proaktif Watchlist motoru yalnızca gerçek fiyat düşüşü, gerçek AIS hedefi ve gerçek meteoroloji eşiği aşımında alarm üretir (Zero-Fake)', () => {
    // Sakin hava ve gerçek gözlem yokken sıfır sahte alarm üretmeli
    const calmNoObs = scanWatchlistAnomalies({
      activeCorridorCode: 'TRSEF-GRSMI',
      windSpeedKnots: 10,
      waveHeightMeters: 0.6,
    });
    expect(calmNoObs).toEqual([]);

    // Gerçek gözlenen fiyat düşüşü + gerçek AIS hedefi + gerçek meteoroloji eşiği aşımı
    const alerts = scanWatchlistAnomalies({
      activeCorridorCode: 'TRSEF-GRSMI',
      windSpeedKnots: 26,
      waveHeightMeters: 2.1,
      observedCompetitorFare: {
        operatorName: 'Ege Denizcilik',
        previousFareEur: 42,
        currentFareEur: 35,
      },
      observedAisTarget: {
        vesselName: 'M/V AEGEAN EXPRESS',
        imo: '9444247',
        speedKnots: 27.4,
      },
    });
    expect(alerts.some((a) => a.kind === 'competitor_price_drop')).toBe(true);
    expect(alerts.some((a) => a.kind === 'new_ais_vessel')).toBe(true);
    expect(alerts.some((a) => a.kind === 'storm_squall')).toBe(true);
    for (const a of alerts) {
      expect(findForbiddenJargon(`${a.titleTr} ${a.summaryTr}`)).toEqual([]);
    }
  });

  it('4. Çok Dilli Yazışma Çevirmeni EN / EL / FR e-postalarını algılar, Türkçe özet + aksiyon + aynı dilde diplomatik yanıt üretir', () => {
    for (const sample of SAMPLE_MARITIME_EMAILS) {
      const res = translateAndExtractCorrespondence({
        rawText: sample.rawContent,
        filename: sample.filename,
        activeVesselLabel: 'İDO EGE (IMO 8607933)',
        activeCorridorLabel: 'Seferihisar (TRSEF) – Samos (GRSMI)',
      });
      expect(res.detectedLanguage).toBe(sample.lang);
      expect(res.diplomaticReplyLang).toBe(sample.lang);
      expect(res.turkishExecutiveSummary.length).toBeGreaterThan(60);
      expect(res.actionItems.length).toBeGreaterThanOrEqual(2);
      expect(res.diplomaticReplyBody).toContain('İDO EGE');
      expect(findForbiddenJargon(res.turkishExecutiveSummary)).toEqual([]);
    }
  });

  it('5. Evrensel Belge Yutucu PDF manifesto, CSV tarife, .EML e-posta ve gemi fotoğrafını otomatik sınıflandırıp doğru boru hattına yönlendirir', async () => {
    const emlFile = new File([SAMPLE_MARITIME_EMAILS[0].rawContent], 'samos_notice.eml', {
      type: 'message/rfc822',
    });
    const csvFile = new File(['Hat,TekYon\nTRSEF-GRSMI,36 EUR'], 'tarife_2026.csv', {
      type: 'text/csv',
    });
    const pdfFile = new File(['%PDF-1.4\n(Passenger Manifest TRSEF-GRSMI 310 PAX)'], 'manifesto.pdf', {
      type: 'application/pdf',
    });
    const photoFile = new File([new Uint8Array([1, 2, 3, 4])], 'ido_ege_side.webp', {
      type: 'image/webp',
    });

    expect(classifyDroppedFile(emlFile)).toBe('multilingual_correspondence');
    expect(classifyDroppedFile(csvFile)).toBe('excel_tariff');
    expect(classifyDroppedFile(pdfFile)).toBe('pdf_manifest');
    expect(classifyDroppedFile(photoFile)).toBe('ship_photo_3d');

    const progressEvents: number[] = [];
    const emlOut = await ingestDroppedFileUniversal({
      file: emlFile,
      activeVessel: idoEge,
      activeRoute: null,
      onProgress: (ev) => progressEvents.push(ev.progressPct),
    });
    expect(emlOut.pipeline).toBe('multilingual_correspondence');
    expect(emlOut.correspondenceResult?.detectedLanguage).toBe('el');
    expect(progressEvents[progressEvents.length - 1]).toBe(100);

    const photoOut = await ingestDroppedFileUniversal({
      file: photoFile,
      activeVessel: idoEge,
      activeRoute: null,
    });
    expect(photoOut.pipeline).toBe('ship_photo_3d');
    expect(photoOut.targetAction).toBe('ship360');
  });

  it('6. Çevrimdışı / Uçak Modu dış ağ çağrılarını sessizce engellerken yerel köprüleri açık tutar', async () => {
    installOfflineFetchGuard();
    expect(isExternalNetworkUrl('https://api.open-meteo.com/v1/forecast')).toBe(true);
    expect(isExternalNetworkUrl('/api/ports?q=TRSEF')).toBe(false);

    setOfflineModeEnabled(true);
    expect(isOfflineModeEnabled()).toBe(true);
    const resp = await window.fetch('https://api.open-meteo.com/v1/forecast');
    expect(resp.status).toBe(503);
    const json = await resp.json();
    expect(json.offlineBlocked).toBe(true);
    setOfflineModeEnabled(false);
  });

  it('7. Uçtan Uca Arayüz Testi: Cmd+K, Uçak Modu Anahtarı, Sesli Komut, Seyir Defteri ve Sürükle-Bırak Belge Yutucu sıfır jargonla çalışır', async () => {
    const { container } = render(<App />);

    // Ayarlar sayfasında Çevrimdışı / Uçak Modu canlı test anahtarı
    fireEvent.click(await screen.findByTestId('frame-menu-btn', undefined, { timeout: 6000 }));
    fireEvent.click(screen.getByTestId('topbar-tools-drawer-btn'));
    const offlineToggle = (await screen.findByTestId('offline-mode-toggle', undefined, { timeout: 6000 })) as HTMLInputElement;
    fireEvent.click(offlineToggle);
    expect(offlineToggle.checked).toBe(true);
    fireEvent.click(screen.getByTestId('work-page-back'));

    // Ctrl+K ile Tek Komut Paleti aç ve TRSEF -> GRSMI hızlı hattını çalıştır
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByTestId('command-palette-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('cmd-item-cmd-open-trsef-grsmi'));

    // The scene opens once the way over water is known; no straight line is drawn meanwhile.
    expect(await screen.findByTestId('passage-simulator-shell', undefined, { timeout: 6000 })).toBeInTheDocument();

    // Sesli Asistanı açıp "Hızı 24 knot yap" komutunu çalıştır
    fireEvent.click(await screen.findByTestId('floating-assistant-trigger', undefined, { timeout: 6000 }));
    const input = await screen.findByTestId('assistant-text-input', undefined, { timeout: 6000 });
    fireEvent.change(input, { target: { value: 'Hızı 24 knot yap' } });
    fireEvent.click(screen.getByTestId('assistant-send-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('active-speed-override-pill')).toBeInTheDocument();
    });
    expect(screen.getByTestId('active-speed-override-pill').textContent).toContain('24 kt');

    // Seyir Defteri çekmecesini açıp sesli not imzala
    fireEvent.click(screen.getByTestId('rail-btn-deck_logbook'));
    const logInput = await screen.findByTestId('logbook-note-input', undefined, { timeout: 6000 });
    // Defter kodda yazılı örnek kayıt olmadan boş açılır
    expect(screen.getByTestId('deck-logbook-empty-state')).toBeInTheDocument();
    expect(screen.queryAllByTestId('deck-logbook-entry')).toHaveLength(0);
    fireEvent.change(logInput, {
      target: { value: '08:42 rıhtım 3 palamar verildi, rüzgar 22 kt KD' },
    });
    fireEvent.click(screen.getByTestId('logbook-submit-btn'));
    await waitFor(() => {
      expect(screen.getAllByTestId('deck-logbook-entry')).toHaveLength(1);
    });
    expect(screen.queryByTestId('deck-logbook-empty-state')).toBeNull();

    // Pencereye sürükle-bırak .eml dosyası bırak -> sağ altta sessiz ilerleme çubuğu çıkmalı
    const droppedEmail = new File([SAMPLE_MARITIME_EMAILS[1].rawContent], 'dnv_survey.eml', {
      type: 'message/rfc822',
    });
    fireEvent.drop(window, {
      dataTransfer: { files: [droppedEmail], types: ['Files'] },
    });

    await waitFor(() => {
      expect(screen.getByTestId('universal-ingest-progress')).toBeInTheDocument();
    });

    // Sıfır geliştirici jargonu doğrulaması
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);
  });
});

