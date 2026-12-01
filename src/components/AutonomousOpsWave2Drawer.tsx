import React, { useMemo, useState } from 'react';
import {
  ShieldAlert,
  Compass,
  Clock,
  Radio,
  FileScan,
  Volume2,
  ArrowUpRight,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import type { MaritimePort } from '../data/portsRegistry';
import type { QuadCoreEvaluationBundle } from '../core/deterministicQuadEngine';
import type {
  AnnualMaintenanceBreakdown,
  SixChannelCommercialSummary,
} from '../commercial/salesAndClassMaintenance';
import {
  runRedTeamDevilsAdvocate,
  type RedTeamAssessmentResult,
} from '../assistant/RedTeamDevilsAdvocate';
import {
  scanWhiteSpaceCorridors,
  type WhiteSpaceRegionFilter,
} from '../automation/WhiteSpaceCorridorFinder';
import {
  buildSampleDailyVarianceInput,
  generateEndOfDayVarianceBriefing,
} from '../automation/EndOfDayVarianceBot';
import {
  extractAndPersistMeetingActions,
  SAMPLE_MEETING_VHF_TRANSCRIPTS,
  type LiveMeetingExtractionResult,
} from '../voice/LiveMeetingActionExtractor';
import {
  getWarRoomIngestedSailings,
  parseCompetitorTariffSource,
  SAMPLE_COMPETITOR_BROCHURES,
  type CompetitorTariffParseResult,
} from '../automation/CompetitorScreenshotParser';
import { useI18n } from '../i18n';

export type Wave2HubTab =
  | 'red_team'
  | 'whitespace'
  | 'eod_variance'
  | 'meeting_vhf'
  | 'competitor_parser';

interface AutonomousOpsWave2DrawerProps {
  route: ComputedSeaRoute;
  vessel: VerifiedImoVessel | null;
  evalBundle: QuadCoreEvaluationBundle;
  commercial: SixChannelCommercialSummary;
  maintenance: AnnualMaintenanceBreakdown;
  avgTicketFareEur: number;
  expectedLoadFactorPct: number;
  fuelPriceEurPerTon: number;
  activeTab: Wave2HubTab;
  onChangeTab: (tab: Wave2HubTab) => void;
  onOpenWhiteSpaceRoute: (origin: MaritimePort, dest: MaritimePort) => void;
  latestCompetitorParse?: CompetitorTariffParseResult | null;
}

export const AutonomousOpsWave2Drawer: React.FC<AutonomousOpsWave2DrawerProps> = ({
  route,
  vessel,
  evalBundle,
  commercial,
  maintenance,
  avgTicketFareEur,
  expectedLoadFactorPct,
  fuelPriceEurPerTon,
  activeTab,
  onChangeTab,
  onOpenWhiteSpaceRoute,
  latestCompetitorParse = null,
}) => {
  const { locale, speechLang, t } = useI18n();

  // 1. Red Team State
  const [redTeamResult, setRedTeamResult] = useState<RedTeamAssessmentResult | null>(null);
  const effectiveRedTeam = useMemo(() => {
    if (
      redTeamResult &&
      redTeamResult.corridorCode === `${route.origin.unlocode}-${route.destination.unlocode}`
    ) {
      return redTeamResult;
    }
    return runRedTeamDevilsAdvocate({
      route,
      vessel,
      evalBundle,
      commercial,
      maintenance,
      avgTicketFareEur,
      expectedLoadFactorPct,
      fuelPriceEurPerTon,
      monteCarloScenarios: 1200,
    });
  }, [
    redTeamResult,
    route,
    vessel,
    evalBundle,
    commercial,
    maintenance,
    avgTicketFareEur,
    expectedLoadFactorPct,
    fuelPriceEurPerTon,
  ]);

  // 2. White-Space Corridor State
  const [wsRegion, setWsRegion] = useState<WhiteSpaceRegionFilter>('all');
  const whiteSpaceReport = useMemo(
    () =>
      scanWhiteSpaceCorridors({
        vessel,
        regionFilter: wsRegion,
        fuelPriceEurPerTon,
        maxResults: 6,
      }),
    [vessel, wsRegion, fuelPriceEurPerTon]
  );

  // 3. EOD Variance State
  const [eodActualPax, setEodActualPax] = useState<number>(1035);
  const [eodActualFuelKg, setEodActualFuelKg] = useState<number>(2690);
  const [eodSpeakStatus, setEodSpeakStatus] = useState<string>('');
  const eodReport = useMemo(() => {
    const base = buildSampleDailyVarianceInput({
      corridorCode: `${route.origin.unlocode}-${route.destination.unlocode}`,
      corridorLabelTr: `${route.origin.name} – ${route.destination.name}`,
      vesselName: vessel?.name ?? 'Aktif Hat Gemisi',
      plannedAvgFareEur: avgTicketFareEur,
      plannedFuelPriceEurPerTon: fuelPriceEurPerTon,
    });
    return generateEndOfDayVarianceBriefing({
      ...base,
      actualPassengers: eodActualPax,
      actualFuelKg: eodActualFuelKg,
    });
  }, [route, vessel, avgTicketFareEur, fuelPriceEurPerTon, eodActualPax, eodActualFuelKg]);

  // 4. Meeting / VHF Action Extractor State
  const [meetingText, setMeetingText] = useState<string>(
    SAMPLE_MEETING_VHF_TRANSCRIPTS[0].transcript
  );
  const [meetingResult, setMeetingResult] = useState<LiveMeetingExtractionResult | null>(null);
  const [meetingBusy, setMeetingBusy] = useState(false);

  // 5. Competitor Screenshot / PDF Tariff Parser State
  const [compInputText, setCompInputText] = useState<string>(
    SAMPLE_COMPETITOR_BROCHURES[0].rawText
  );
  const [compFilename, setCompFilename] = useState<string>(
    SAMPLE_COMPETITOR_BROCHURES[0].filename
  );
  const [compResult, setCompResult] = useState<CompetitorTariffParseResult | null>(
    latestCompetitorParse
  );

  const handleRunRedTeamFresh = () => {
    setRedTeamResult(
      runRedTeamDevilsAdvocate({
        route,
        vessel,
        evalBundle,
        commercial,
        maintenance,
        avgTicketFareEur,
        expectedLoadFactorPct,
        fuelPriceEurPerTon,
        monteCarloScenarios: 2500,
      })
    );
  };

  const handleSpeakEod = () => {
    const spoken = eodReport.spokenBriefingByLocale[locale] ?? eodReport.spokenBriefingByLocale.tr;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(spoken);
        u.lang = speechLang;
        u.rate = 1.02;
        window.speechSynthesis.speak(u);
        setEodSpeakStatus(`Sesli okuma başlatıldı (${speechLang} • ~${eodReport.estimatedSpeechSeconds} sn).`);
        return;
      } catch {
        // Fallback metin bildirimi
      }
    }
    setEodSpeakStatus(`60 sn brifing metni hazır (${locale.toUpperCase()}).`);
  };

  const handleExtractMeeting = async () => {
    if (!meetingText.trim()) return;
    setMeetingBusy(true);
    const res = await extractAndPersistMeetingActions({
      transcript: meetingText,
      corridorCode: `${route.origin.unlocode}-${route.destination.unlocode}`,
    });
    setMeetingResult(res);
    setMeetingBusy(false);
  };

  const handleParseCompetitor = (rawText = compInputText, filename = compFilename) => {
    const res = parseCompetitorTariffSource({
      rawText,
      filename,
      persistToWarRoom: true,
    });
    setCompResult(res);
  };

  const tabs: Array<{ id: Wave2HubTab; label: string; icon: React.ComponentType<any> }> = [
    { id: 'red_team', label: t('wave2.tabRedTeam'), icon: ShieldAlert },
    { id: 'whitespace', label: t('wave2.tabWhiteSpace'), icon: Compass },
    { id: 'eod_variance', label: t('wave2.tabEodVariance'), icon: Clock },
    { id: 'meeting_vhf', label: t('wave2.tabMeetingVhf'), icon: Radio },
    { id: 'competitor_parser', label: t('wave2.tabCompetitorParser'), icon: FileScan },
  ];

  const ingestedCount = getWarRoomIngestedSailings().length;

  return (
    <div
      data-testid="autonomous-wave2-drawer"
      style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
    >
      {/* 5 Modüllü Kompakt Sekme Şeridi */}
      <div
        role="tablist"
        aria-label="Otonom Zeka Modülleri"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(5, 1fr)',
          gap: '4px',
          background: '#030A0E',
          border: '1px solid rgba(180, 153, 111, 0.25)',
          borderRadius: '10px',
          padding: '4px',
        }}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`wave2-tab-${tab.id}`}
              onClick={() => onChangeTab(tab.id)}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '3px',
                padding: '6px 3px',
                borderRadius: '7px',
                border: 'none',
                background: active ? '#0C539B' : 'transparent',
                color: active ? '#E5CE9F' : '#ACACAC',
                fontSize: '9.5px',
                fontWeight: active ? 700 : 500,
                cursor: 'pointer',
                textAlign: 'center',
                lineHeight: 1.15,
              }}
            >
              <Icon size={13} color={active ? '#E5CE9F' : '#B4996F'} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. KIRMIZI TAKIM (DETERMINISTIC DEVIL'S ADVOCATE) */}
      {activeTab === 'red_team' && (
        <div data-testid="wave2-panel-red-team" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div
            style={{
              background: '#030A0E',
              border: '1px solid rgba(185, 51, 28, 0.45)',
              borderRadius: '10px',
              padding: '11px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#E5CE9F' }}>
                  {t('wave2.redTeamResilience', { score: effectiveRedTeam.overallResilienceScore })}
                </div>
                <div style={{ fontSize: '11px', color: '#FFB4A6', marginTop: '2px' }}>
                  {effectiveRedTeam.overallVerdictTr}
                </div>
              </div>
              <button
                type="button"
                data-testid="red-team-run-btn"
                onClick={handleRunRedTeamFresh}
                style={{
                  background: '#B9331C',
                  color: '#E5CE9F',
                  border: 'none',
                  borderRadius: '7px',
                  padding: '6px 10px',
                  fontSize: '10.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {t('wave2.redTeamRunBtn')}
              </button>
            </div>
            <div style={{ fontSize: '11px', color: '#CFCFCF', marginTop: '8px', lineHeight: 1.45 }}>
              {effectiveRedTeam.executiveSummaryTr}
            </div>
          </div>

          {effectiveRedTeam.counterArguments.map((arg) => (
            <div
              key={arg.id}
              data-testid="red-team-counter-arg"
              style={{
                background: '#030A0E',
                border: '1px solid rgba(180, 153, 111, 0.24)',
                borderLeft: `3px solid ${
                  arg.severity === 'Kritik'
                    ? '#B9331C'
                    : arg.severity === 'Yüksek'
                      ? '#B4996F'
                      : '#0C539B'
                }`,
                borderRadius: '9px',
                padding: '10px 11px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#E5CE9F' }}>
                  #{arg.rank} {arg.titleTr}
                </span>
                <span
                  style={{
                    fontSize: '9.5px',
                    fontWeight: 700,
                    padding: '2px 6px',
                    borderRadius: '999px',
                    background:
                      arg.severity === 'Kritik' ? 'rgba(185,51,28,0.28)' : 'rgba(180,153,111,0.2)',
                    color: arg.severity === 'Kritik' ? '#FFB4A6' : '#E5CE9F',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {arg.severity}
                </span>
              </div>
              <div style={{ fontSize: '11px', color: '#CFCFCF', marginTop: '5px', lineHeight: 1.45 }}>
                {arg.argumentTr}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '7px' }}>
                {arg.keyMetrics.map((km) => (
                  <span
                    key={km.labelTr}
                    style={{
                      fontSize: '10px',
                      background: '#07131C',
                      border: '1px solid rgba(12, 83, 155, 0.35)',
                      borderRadius: '5px',
                      padding: '2px 6px',
                      color: '#E5CE9F',
                    }}
                  >
                    {km.labelTr}: <strong>{km.value}</strong>
                  </span>
                ))}
              </div>
              <div style={{ fontSize: '10.5px', color: '#B4996F', marginTop: '6px', lineHeight: 1.4 }}>
                <strong>Karşı Hamle:</strong> {arg.mitigationTr}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 2. KÜRESEL BOŞ HAT KEŞİFÇİSİ (WHITE-SPACE CORRIDOR FINDER) */}
      {activeTab === 'whitespace' && (
        <div data-testid="wave2-panel-whitespace" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div
            style={{
              background: '#030A0E',
              border: '1px solid rgba(12, 83, 155, 0.45)',
              borderRadius: '10px',
              padding: '10px',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#E5CE9F' }}>
              {t('wave2.whiteSpaceTitle')}
            </div>
            <div style={{ fontSize: '10.5px', color: '#ACACAC', marginTop: '3px' }}>
              {whiteSpaceReport.vesselLabelTr} • Su Çekimi {whiteSpaceReport.vesselDraftMeters} m • Menzil{' '}
              {whiteSpaceReport.rangeWindowNm[0]}–{whiteSpaceReport.rangeWindowNm[1]} NM
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '8px' }}>
              {(
                [
                  { id: 'all', label: 'Küresel' },
                  { id: 'mediterranean_aegean', label: 'Akdeniz & Ege' },
                  { id: 'europe_north_sea', label: 'Avrupa' },
                  { id: 'asia_pacific', label: 'Asya-Pasifik' },
                  { id: 'americas_africa', label: 'Amerika & Afrika' },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setWsRegion(r.id)}
                  style={{
                    padding: '4px 8px',
                    borderRadius: '999px',
                    border: '1px solid rgba(180, 153, 111, 0.25)',
                    background: wsRegion === r.id ? '#0C539B' : '#07131C',
                    color: wsRegion === r.id ? '#E5CE9F' : '#ACACAC',
                    fontSize: '10px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          {whiteSpaceReport.opportunities.map((op) => (
            <div
              key={op.id}
              data-testid="whitespace-corridor-card"
              style={{
                background: '#030A0E',
                border: '1px solid rgba(180, 153, 111, 0.24)',
                borderLeft: '3px solid #0C539B',
                borderRadius: '9px',
                padding: '10px 11px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#E5CE9F' }}>
                    {op.origin.name} → {op.destination.name}
                  </div>
                  <div style={{ fontSize: '10px', color: '#B4996F' }}>
                    {op.corridorCode} • {op.distanceNm} NM ({op.oneWayMinutes} dk) • {op.competitorStatusTr}
                  </div>
                </div>
                <span
                  style={{
                    fontFamily: 'JetBrains Mono, monospace',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    padding: '3px 7px',
                    borderRadius: '7px',
                    background: 'rgba(12, 83, 155, 0.35)',
                    color: '#E5CE9F',
                  }}
                >
                  {op.whiteSpaceScore}/100
                </span>
              </div>

              <div style={{ fontSize: '11px', color: '#CFCFCF', marginTop: '5px', lineHeight: 1.4 }}>
                {op.rationaleTr}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginTop: '8px',
                  gap: '8px',
                }}
              >
                <span style={{ fontSize: '10.5px', color: '#ACACAC' }}>
                  Hava: <strong style={{ color: '#E5CE9F' }}>%{op.operableDaysPct}</strong> • Tahmini FAVÖK:{' '}
                  <strong style={{ color: '#E5CE9F' }}>
                    {op.estimatedAnnualEbitdaEur.toLocaleString('tr-TR')} €
                  </strong>
                </span>
                <button
                  type="button"
                  data-testid={`open-ws-${op.corridorCode}`}
                  onClick={() => onOpenWhiteSpaceRoute(op.origin, op.destination)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    background: '#0C539B',
                    color: '#E5CE9F',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '4px 8px',
                    fontSize: '10.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span>{t('wave2.whiteSpaceOpenRouteBtn')}</span>
                  <ArrowUpRight size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 3. GÜN SONU KAPANIŞ & SAPMA 60 SN BRİFİNGİ */}
      {activeTab === 'eod_variance' && (
        <div data-testid="wave2-panel-eod" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div
            style={{
              background: '#030A0E',
              border: '1px solid rgba(180, 153, 111, 0.3)',
              borderRadius: '10px',
              padding: '11px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#E5CE9F' }}>
                  {t('wave2.eodTitle')}
                </div>
                <div style={{ fontSize: '11px', color: eodReport.totalVarianceEur >= 0 ? '#E5CE9F' : '#FFB4A6' }}>
                  Net Marj Sapması: {eodReport.totalVarianceEur >= 0 ? '+' : ''}
                  {eodReport.totalVarianceEur.toLocaleString('tr-TR')} € (%{eodReport.variancePct}) •{' '}
                  {eodReport.statusBadgeTr}
                </div>
              </div>
              <button
                type="button"
                data-testid="eod-speak-btn"
                onClick={handleSpeakEod}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  background: '#0C539B',
                  color: '#E5CE9F',
                  border: 'none',
                  borderRadius: '7px',
                  padding: '6px 9px',
                  fontSize: '10.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Volume2 size={13} />
                <span>{t('wave2.eodSpeakBtn')}</span>
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '10px' }}>
              <label style={{ fontSize: '10.5px', color: '#ACACAC' }}>
                Gerçekleşen Yolcu: <strong style={{ color: '#E5CE9F' }}>{eodActualPax}</strong>
                <input
                  type="range"
                  min={700}
                  max={1400}
                  step={15}
                  value={eodActualPax}
                  onChange={(e) => setEodActualPax(Number(e.target.value))}
                  style={{ width: '100%' }}
                />
              </label>
              <label style={{ fontSize: '10.5px', color: '#ACACAC' }}>
                Gerçekleşen Yakıt: <strong style={{ color: '#E5CE9F' }}>{eodActualFuelKg} kg</strong>
                <input
                  type="range"
                  min={1800}
                  max={3200}
                  step={30}
                  value={eodActualFuelKg}
                  onChange={(e) => setEodActualFuelKg(Number(e.target.value))}
                  style={{ width: '100%' }}
                />
              </label>
            </div>

            {eodSpeakStatus && (
              <div style={{ fontSize: '10.5px', color: '#B4996F', marginTop: '6px' }}>{eodSpeakStatus}</div>
            )}
          </div>

          {eodReport.topThreeCauses.map((cause) => (
            <div
              key={cause.driverId}
              style={{
                background: '#030A0E',
                border: '1px solid rgba(180, 153, 111, 0.22)',
                borderLeft: `3px solid ${cause.impactEur < 0 ? '#B9331C' : '#0C539B'}`,
                borderRadius: '8px',
                padding: '9px 11px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', fontWeight: 700 }}>
                <span style={{ color: '#E5CE9F' }}>
                  #{cause.rank} {cause.labelTr}
                </span>
                <span style={{ color: cause.impactEur < 0 ? '#FFB4A6' : '#E5CE9F' }}>
                  {cause.impactEur >= 0 ? '+' : ''}
                  {cause.impactEur.toLocaleString('tr-TR')} €
                </span>
              </div>
              <div style={{ fontSize: '11px', color: '#CFCFCF', marginTop: '4px' }}>{cause.rootCauseTr}</div>
            </div>
          ))}

          <div
            style={{
              background: 'rgba(12, 83, 155, 0.22)',
              border: '1px solid rgba(229, 206, 159, 0.4)',
              borderRadius: '9px',
              padding: '10px 11px',
            }}
          >
            <div style={{ fontSize: '11px', fontWeight: 700, color: '#E5CE9F', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <Sparkles size={13} color="#B4996F" />
              <span>{t('wave2.eodTomorrowAction')}</span>
            </div>
            <div style={{ fontSize: '11.5px', color: '#CFCFCF', marginTop: '4px', lineHeight: 1.45 }}>
              {eodReport.tomorrowSingleActionTr}
            </div>
          </div>
        </div>
      )}

      {/* 4. CANLI TOPLANTI / VHF DİNLEYİCİ & AKSİYON ÇIKARICI */}
      {activeTab === 'meeting_vhf' && (
        <div data-testid="wave2-panel-meeting" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
            {SAMPLE_MEETING_VHF_TRANSCRIPTS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setMeetingText(s.transcript)}
                style={{
                  background: '#030A0E',
                  border: '1px solid rgba(180, 153, 111, 0.3)',
                  borderRadius: '6px',
                  padding: '5px 8px',
                  color: '#E5CE9F',
                  fontSize: '10px',
                  cursor: 'pointer',
                }}
              >
                {s.labelTr}
              </button>
            ))}
          </div>

          <textarea
            data-testid="meeting-transcript-input"
            value={meetingText}
            onChange={(e) => setMeetingText(e.target.value)}
            rows={5}
            style={{
              width: '100%',
              background: '#030A0E',
              border: '1px solid rgba(12, 83, 155, 0.5)',
              borderRadius: '9px',
              padding: '9px',
              color: '#CFCFCF',
              fontSize: '11.5px',
              resize: 'vertical',
            }}
          />

          <button
            type="button"
            data-testid="meeting-extract-btn"
            disabled={meetingBusy}
            onClick={handleExtractMeeting}
            style={{
              background: '#0C539B',
              color: '#E5CE9F',
              border: 'none',
              borderRadius: '8px',
              padding: '8px 12px',
              fontSize: '11.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {meetingBusy ? 'İşleniyor...' : t('wave2.meetingExtractBtn')}
          </button>

          {meetingResult && (
            <div
              data-testid="meeting-extraction-result"
              style={{
                background: '#030A0E',
                border: '1px solid rgba(180, 153, 111, 0.3)',
                borderRadius: '9px',
                padding: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ fontSize: '11px', color: '#E5CE9F', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '5px' }}>
                <CheckCircle2 size={13} color="#B4996F" />
                <span>{meetingResult.executiveDigestTr}</span>
              </div>
              {meetingResult.decisions.map((d) => (
                <div key={d.id} style={{ fontSize: '11px', color: '#CFCFCF', borderLeft: '2px solid #B4996F', paddingLeft: '7px' }}>
                  <strong style={{ color: '#E5CE9F' }}>KARAR:</strong> {d.decisionTitle}
                </div>
              ))}
              {meetingResult.tasks.map((tk) => (
                <div key={tk.id} style={{ fontSize: '10.5px', color: '#ACACAC', borderLeft: '2px solid #0C539B', paddingLeft: '7px' }}>
                  <strong style={{ color: '#E5CE9F' }}>[{tk.priority}] {tk.portOrVesselRef}:</strong> {tk.titleTr} —{' '}
                  <em>{tk.ownerRoleTr} ({tk.deadlineTr})</em>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5. RAKİP EKRAN GÖRÜNTÜSÜ / PDF TARİFE AYRIŞTIRICI */}
      {activeTab === 'competitor_parser' && (
        <div data-testid="wave2-panel-competitor" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
            {SAMPLE_COMPETITOR_BROCHURES.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  setCompInputText(b.rawText);
                  setCompFilename(b.filename);
                  handleParseCompetitor(b.rawText, b.filename);
                }}
                style={{
                  background: '#030A0E',
                  border: '1px solid rgba(180, 153, 111, 0.3)',
                  borderRadius: '6px',
                  padding: '5px 8px',
                  color: '#E5CE9F',
                  fontSize: '10px',
                  cursor: 'pointer',
                }}
              >
                {b.labelTr}
              </button>
            ))}
          </div>

          <textarea
            value={compInputText}
            onChange={(e) => setCompInputText(e.target.value)}
            rows={4}
            style={{
              width: '100%',
              background: '#030A0E',
              border: '1px solid rgba(12, 83, 155, 0.5)',
              borderRadius: '9px',
              padding: '9px',
              color: '#CFCFCF',
              fontSize: '11px',
            }}
          />

          <button
            type="button"
            data-testid="competitor-parse-btn"
            onClick={() => handleParseCompetitor()}
            style={{
              background: '#0C539B',
              color: '#E5CE9F',
              border: 'none',
              borderRadius: '8px',
              padding: '8px 12px',
              fontSize: '11.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {t('wave2.compParseBtn')} ({ingestedCount} kayıt kasada)
          </button>

          {compResult && (
            <div
              data-testid="competitor-parse-result"
              style={{
                background: '#030A0E',
                border: '1px solid rgba(180, 153, 111, 0.3)',
                borderRadius: '9px',
                padding: '10px',
              }}
            >
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#E5CE9F', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <AlertTriangle size={13} color="#B4996F" />
                <span>{compResult.summaryTr}</span>
              </div>
              <table style={{ width: '100%', fontSize: '10.5px', borderCollapse: 'collapse', color: '#CFCFCF' }}>
                <thead>
                  <tr style={{ color: '#B4996F', borderBottom: '1px solid rgba(180,153,111,0.2)' }}>
                    <th style={{ textAlign: 'left', padding: '4px' }}>Kalkış</th>
                    <th style={{ textAlign: 'left', padding: '4px' }}>Tek Yön</th>
                    <th style={{ textAlign: 'left', padding: '4px' }}>Günübirlik</th>
                    <th style={{ textAlign: 'left', padding: '4px' }}>Açık Dönüş</th>
                  </tr>
                </thead>
                <tbody>
                  {compResult.sailings.map((s) => (
                    <tr key={s.id} style={{ borderBottom: '1px solid rgba(180,153,111,0.1)' }}>
                      <td style={{ padding: '4px' }}>{s.departureTime}</td>
                      <td style={{ padding: '4px', color: '#E5CE9F', fontWeight: 700 }}>{s.oneWayAdultEur} €</td>
                      <td style={{ padding: '4px' }}>{s.sameDayReturnEur} €</td>
                      <td style={{ padding: '4px' }}>{s.openReturnEur} €</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
