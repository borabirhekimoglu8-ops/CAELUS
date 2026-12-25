/**
 * K5.28 · Exports & Marketing Studio: single Horizon page uniting ScreenExportMenu actions,
 * NATO DIANA / Lloyd's / M&A Data Room exports, and all 9 commercial/marketing studio tools.
 */
import { lazy, Suspense, useState } from 'react';
import type { ScreenExportHandlers } from '../../components/ui/ScreenExportMenu';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import { EXPORTS_COPY, type MarketingToolId } from './exportsCopy';
import { HorizonPage, PageSection } from './HorizonPage';

const NatoQuadChartPdfLazy = lazy(() =>
  import('../../ui/exports/NatoQuadChartPdf').then((m) => ({ default: m.NatoQuadChartPdf }))
);
const CampaignPosterBuilderLazy = lazy(() =>
  import('../../ui/marketing/CampaignPosterBuilder').then((m) => ({ default: m.CampaignPosterBuilder }))
);
const B2BProposalKitLazy = lazy(() =>
  import('../../ui/marketing/B2BProposalKit').then((m) => ({ default: m.B2BProposalKit }))
);
const PromoTimingCalendarLazy = lazy(() =>
  import('../../ui/marketing/PromoTimingCalendar').then((m) => ({ default: m.PromoTimingCalendar }))
);
const PassengerJourneyMapLazy = lazy(() =>
  import('../../ui/marketing/PassengerJourneyMap').then((m) => ({ default: m.PassengerJourneyMap }))
);
const DeckYieldHeatmapLazy = lazy(() =>
  import('../../ui/marketing/DeckYieldHeatmap').then((m) => ({ default: m.DeckYieldHeatmap }))
);
const BuyerPersonaSimulatorLazy = lazy(() =>
  import('../../ui/marketing/BuyerPersonaSimulator').then((m) => ({ default: m.BuyerPersonaSimulator }))
);
const FlashYieldEngineLazy = lazy(() =>
  import('../../ui/marketing/FlashYieldEngine').then((m) => ({ default: m.FlashYieldEngine }))
);
const ExecutiveStoryboardLazy = lazy(() =>
  import('../../ui/marketing/ExecutiveStoryboard').then((m) => ({ default: m.ExecutiveStoryboard }))
);
const RetentionLeakRadarLazy = lazy(() =>
  import('../../ui/marketing/RetentionLeakRadar').then((m) => ({ default: m.RetentionLeakRadar }))
);

const MARKETING_TOOLS: readonly MarketingToolId[] = [
  'poster',
  'b2b',
  'calendar',
  'journey',
  'deck',
  'persona',
  'flash',
  'storyboard',
  'retention',
];

function renderMarketingTool(id: MarketingToolId) {
  switch (id) {
    case 'poster':
      return <CampaignPosterBuilderLazy />;
    case 'b2b':
      return <B2BProposalKitLazy />;
    case 'calendar':
      return <PromoTimingCalendarLazy />;
    case 'journey':
      return <PassengerJourneyMapLazy />;
    case 'deck':
      return <DeckYieldHeatmapLazy />;
    case 'persona':
      return <BuyerPersonaSimulatorLazy />;
    case 'flash':
      return <FlashYieldEngineLazy />;
    case 'storyboard':
      return <ExecutiveStoryboardLazy />;
    case 'retention':
      return <RetentionLeakRadarLazy />;
  }
}

export function ExportsPage({ place, handlers, onBack }: {
  readonly place: SeaPlace | null;
  readonly handlers: ScreenExportHandlers;
  readonly onBack: () => void;
}) {
  const { locale } = useI18n();
  const copy = EXPORTS_COPY[locale] ?? EXPORTS_COPY.en;
  const [activeTool, setActiveTool] = useState<MarketingToolId>('poster');
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    handlers.onCopySummary();
    setCopied(true);
  };

  return (
    <HorizonPage
      testId="exports-page"
      screen="exports"
      title={copy.title}
      place={place}
      onBack={onBack}
      lead={
        <>
          <p>{copy.lead}</p>
          <button
            type="button"
            className="hp-act"
            data-testid="export-action-a4"
            onClick={handlers.onPrintA4}
          >
            {copy.printA4}
          </button>
        </>
      }
    >
      <PageSection title={copy.quickHeading} note={copy.quickNote} testId="exports-quick-section">
        <div className="hp-row" data-testid="exports-action-row">
          <button
            type="button"
            className="hp-word"
            data-testid="export-action-authority"
            onClick={handlers.onPrintAuthority}
          >
            {copy.printAuthority}
          </button>
          <button
            type="button"
            className="hp-word"
            data-testid="export-action-summary"
            onClick={handleCopy}
          >
            {copy.copySummary}
          </button>
          <button
            type="button"
            className="hp-word"
            data-testid="export-action-studio3d"
            onClick={handlers.onOpenStudio3d}
          >
            {copy.openStudio3d}
          </button>
          <a
            className="hp-word"
            data-testid="export-action-sbom"
            href="/generated/sbom.cdx.json"
            download="caelus-sbom.cdx.json"
          >
            {copy.downloadSbom}
          </a>
        </div>
        {copied && <small role="status" data-testid="exports-copied-status">{copy.copiedNote}</small>}
      </PageSection>

      <PageSection title={copy.dataRoomHeading} note={copy.dataRoomNote} testId="exports-dataroom-section">
        <Suspense fallback={<p>…</p>}>
          <div className="hp-old">
            <NatoQuadChartPdfLazy />
          </div>
        </Suspense>
      </PageSection>

      <PageSection title={copy.marketingHeading} note={copy.marketingNote} testId="exports-marketing-section">
        <div className="hp-chips" role="tablist" aria-label={copy.marketingHeading}>
          {MARKETING_TOOLS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTool === id}
              aria-pressed={activeTool === id}
              data-testid={`exports-marketing-tab-${id}`}
              onClick={() => setActiveTool(id)}
            >
              {copy.tools[id]}
            </button>
          ))}
        </div>
        <Suspense fallback={<p>…</p>}>
          <div data-testid={`exports-marketing-panel-${activeTool}`} className="hp-old">
            {renderMarketingTool(activeTool)}
          </div>
        </Suspense>
      </PageSection>
    </HorizonPage>
  );
}
