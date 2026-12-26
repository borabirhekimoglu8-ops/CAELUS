import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Mic,
  Square,
  Upload,
} from 'lucide-react';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import type { MaritimePort } from '../data/portsRegistry';
import type { QuadCoreEvaluationBundle } from '../core/deterministicQuadEngine';
import { isOptimizationUnconfigured } from '../core/deterministicQuadEngine';
import type {
  AnnualMaintenanceBreakdown,
  SixChannelCommercialSummary,
} from '../commercial/salesAndClassMaintenance';
import {
  runRedTeamDevilsAdvocate,
  runRedTeamDevilsAdvocateAsync,
  type RedTeamAssessmentResult,
} from '../assistant/RedTeamDevilsAdvocate';
import {
  scanWhiteSpaceCorridors,
  type WhiteSpaceRegionFilter,
} from '../automation/WhiteSpaceCorridorFinder';
import { hasCoastline, readCoastline } from '../domain/coast/coastline';
import { PASSAGE_COPY } from '../screens/horizon/passageCopy';
import { useHorizonWords } from '../screens/horizon/words';
import { fetchSeaState, type SeaStateResponse } from '../data/voyageClient';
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
  const { locale, intlLocale, speechLang, t } = useI18n();
  const passageWords = useHorizonWords('passage', PASSAGE_COPY);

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

  // Hız/maliyet hesaplanamadıysa (gemi yok ya da hız/kapasite/yakıt kaydı yok) rakam gösterme.
  const redTeamNeedsVesselData = isOptimizationUnconfigured(evalBundle.optimization);

  // 2. White-Space Corridor State
  const [wsRegion, setWsRegion] = useState<WhiteSpaceRegionFilter>('all');
  const whiteSpaceOpen = activeTab === 'whitespace';
  // Tarama onlarca deniz yolu hesabı yapar; yalnızca sekme açıkken çalışır.
  const [coast, setCoast] = useState<'waiting' | 'ready' | 'failed'>(() => (hasCoastline() ? 'ready' : 'waiting'));
  useEffect(() => {
    if (!whiteSpaceOpen || coast === 'ready') return;
    let left = false;
    readCoastline().then(
      () => !left && setCoast('ready'),
      () => !left && setCoast('failed')
    );
    return () => {
      left = true;
    };
  }, [whiteSpaceOpen, coast]);
  const whiteSpaceReport = useMemo(
    () =>
      whiteSpaceOpen && coast === 'ready'
        ? scanWhiteSpaceCorridors({
            vessel,
            originUnlocode: route.origin.unlocode,
            regionFilter: wsRegion,
            fareEur: avgTicketFareEur,
            loadFactorPct: expectedLoadFactorPct,
            fuelPriceEurPerTon,
            maxResults: 6,
          })
        : null,
    [whiteSpaceOpen, coast, vessel, route.origin.unlocode, wsRegion, avgTicketFareEur, expectedLoadFactorPct, fuelPriceEurPerTon]
  );
  const [wsSea, setWsSea] = useState<Record<string, SeaStateResponse['current']>>({});
  const wsMidpoints = whiteSpaceReport?.opportunities.map((o) => `${o.id}|${o.midpoint.lat}|${o.midpoint.lon}`).join(';') ?? '';
  useEffect(() => {
    if (!wsMidpoints) return;
    const ctl = new AbortController();
    for (const item of wsMidpoints.split(';')) {
      const [id, lat, lon] = item.split('|');
      void fetchSeaState(Number(lat), Number(lon), ctl.signal).then((r) => {
        if (!ctl.signal.aborted) setWsSea((prev) => ({ ...prev, [id]: r?.current ?? null }));
      });
    }
    return () => ctl.abort();
  }, [wsMidpoints]);
  const describeWsSea = (id: string): string => {
    if (!(id in wsSea)) return t('wave2.whiteSpaceLoading');
    const c = wsSea[id];
    const parts = [
      c?.waveHeightM != null ? `${c.waveHeightM.toFixed(1)} m` : null,
      c?.windKn != null ? `${Math.round(c.windKn)} kn` : null,
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(' · ') : t('wave2.whiteSpaceUnknown');
  };

  // 3. EOD Variance State
  const [eodActualPax, setEodActualPax] = useState<number>(1035);
  const [eodActualFuelKg, setEodActualFuelKg] = useState<number>(2690);
  const [eodSpeakStatus, setEodSpeakStatus] = useState<string>('');
  const eodReport = useMemo(() => {
    const base = buildSampleDailyVarianceInput({
      corridorCode: `${route.origin.unlocode}-${route.destination.unlocode}`,
      corridorLabelTr: `${route.origin.name} – ${route.destination.name}`,
      vesselName: vessel?.name ?? (locale === 'tr' ? 'Aktif Hat Gemisi' : 'Active Line Vessel'),
      plannedAvgFareEur: avgTicketFareEur,
      plannedFuelPriceEurPerTon: fuelPriceEurPerTon,
    });
    return generateEndOfDayVarianceBriefing({
      ...base,
      actualPassengers: eodActualPax,
      actualFuelKg: eodActualFuelKg,
    });
  }, [route, vessel, avgTicketFareEur, fuelPriceEurPerTon, eodActualPax, eodActualFuelKg]);

  // 4. Meeting / VHF Action Extractor State (zero static demo fallback — live mic, file upload, or direct input)
  const [meetingText, setMeetingText] = useState<string>(
    SAMPLE_MEETING_VHF_TRANSCRIPTS[0]?.transcript ?? ''
  );
  const [meetingResult, setMeetingResult] = useState<LiveMeetingExtractionResult | null>(null);
  const [meetingBusy, setMeetingBusy] = useState(false);
  const [vhfListening, setVhfListening] = useState(false);
  const [vhfMicNote, setVhfMicNote] = useState<string>('');
  const vhfRecognitionRef = useRef<{ stop: () => void } | null>(null);
  const meetingFileInputRef = useRef<HTMLInputElement | null>(null);

  // 5. Competitor Screenshot / PDF Tariff Parser State
  const [compInputText, setCompInputText] = useState<string>(
    SAMPLE_COMPETITOR_BROCHURES[0]?.rawText ?? ''
  );
  const [compFilename, setCompFilename] = useState<string>(
    SAMPLE_COMPETITOR_BROCHURES[0]?.filename ?? ''
  );
  const [compResult, setCompResult] = useState<CompetitorTariffParseResult | null>(
    latestCompetitorParse
  );
  const compFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      try {
        vhfRecognitionRef.current?.stop();
      } catch {
        // ignore stop errors on unmount
      }
    };
  }, []);

  const handleToggleVhfMic = () => {
    if (vhfListening) {
      try {
        vhfRecognitionRef.current?.stop();
      } catch {
        // ignore
      }
      vhfRecognitionRef.current = null;
      setVhfListening(false);
      return;
    }
    const SpeechRec =
      typeof window !== 'undefined'
        ? ((window as unknown as Record<string, unknown>).SpeechRecognition ??
            (window as unknown as Record<string, unknown>).webkitSpeechRecognition)
        : undefined;
    if (typeof SpeechRec !== 'function') {
      setVhfMicNote(
        locale === 'tr'
          ? 'Bu tarayıcıda canlı mikrofon tanıma desteklenmiyor; metin yapıştırın veya dosya yükleyin.'
          : locale === 'el'
            ? 'Η ζωντανή αναγνώριση μικροφώνου δεν υποστηρίζεται· επικολλήστε κείμενο ή ανεβάστε αρχείο.'
            : locale === 'fr'
              ? 'Reconnaissance micro non prise en charge ; collez un texte ou importez un fichier.'
              : 'Live browser speech recognition is unavailable; paste transcript text or upload a file.'
      );
      return;
    }
    try {
      const rec = new (SpeechRec as new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      })();
      rec.lang = speechLang;
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = (ev) => {
        const results = ev?.results;
        if (!results) return;
        const chunks: string[] = [];
        for (let i = 0; i < results.length; i++) {
          const piece = results[i]?.[0]?.transcript?.trim();
          if (piece) chunks.push(piece);
        }
        if (chunks.length > 0) {
          setMeetingText((prev) => (prev.trim() ? `${prev.trim()}\n${chunks.join(' ')}` : chunks.join(' ')));
        }
      };
      rec.onerror = () => {
        setVhfListening(false);
        vhfRecognitionRef.current = null;
      };
      rec.onend = () => {
        setVhfListening(false);
        vhfRecognitionRef.current = null;
      };
      vhfRecognitionRef.current = rec;
      setVhfMicNote('');
      setVhfListening(true);
      rec.start();
    } catch {
      setVhfListening(false);
    }
  };

  const handleUploadMeetingFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setMeetingText(text);
    setVhfMicNote(`${file.name} (${text.length} ch)`);
    e.target.value = '';
  };

  const handleUploadCompetitorFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCompInputText(text);
    setCompFilename(file.name);
    handleParseCompetitor(text, file.name);
    e.target.value = '';
  };

  const handleRunRedTeamFresh = async () => {
    const res = await runRedTeamDevilsAdvocateAsync({
      route,
      vessel,
      evalBundle,
      commercial,
      maintenance,
      avgTicketFareEur,
      expectedLoadFactorPct,
      fuelPriceEurPerTon,
      monteCarloScenarios: 2500,
    });
    setRedTeamResult(res);
  };

  useEffect(() => {
    let active = true;
    void runRedTeamDevilsAdvocateAsync({
      route,
      vessel,
      evalBundle,
      commercial,
      maintenance,
      avgTicketFareEur,
      expectedLoadFactorPct,
      fuelPriceEurPerTon,
      monteCarloScenarios: 1200,
    }).then((res) => {
      if (active) setRedTeamResult(res);
    });
    return () => {
      active = false;
    };
  }, [
    route,
    vessel,
    evalBundle,
    commercial,
    maintenance,
    avgTicketFareEur,
    expectedLoadFactorPct,
    fuelPriceEurPerTon,
  ]);

  const handleSpeakEod = () => {
    const spoken = eodReport.spokenBriefingByLocale[locale] ?? eodReport.spokenBriefingByLocale.en;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(spoken);
        u.lang = speechLang;
        u.rate = 1.02;
        window.speechSynthesis.speak(u);
        setEodSpeakStatus(
          locale === 'tr'
            ? `Sesli okuma başlatıldı (${speechLang} • ~${eodReport.estimatedSpeechSeconds} sn).`
            : `Voice briefing started (${speechLang} • ~${eodReport.estimatedSpeechSeconds}s).`
        );
        return;
      } catch {
        // Fallback metin bildirimi
      }
    }
    setEodSpeakStatus(
      locale === 'tr'
        ? `60 sn brifing metni hazır (${locale.toUpperCase()}).`
        : `60s briefing script ready (${locale.toUpperCase()}).`
    );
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
        aria-label={t('ui.autonomousModulesAria')}
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(5, 1fr)',
          gap: '4px',
          background: 'rgba(11, 20, 38, 0.84)',
          border: '1px solid var(--caelus-border-subtle)',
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
                border: active ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid transparent',
                background: active ? 'var(--caelus-accent-btn-gradient)' : 'transparent',
                color: active ? '#F8FAFC' : '#CBD5E1',
                fontSize: '12px',
                fontWeight: active ? 700 : 500,
                cursor: 'pointer',
                textAlign: 'center',
                lineHeight: 1.15,
              }}
            >
              <Icon size={13} color={active ? '#F8FAFC' : '#38BDF8'} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. KIRMIZI TAKIM (DETERMINISTIC DEVIL'S ADVOCATE) */}
      {activeTab === 'red_team' && redTeamNeedsVesselData && (
        <div data-testid="wave2-panel-red-team" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div
            data-testid="red-team-empty-state"
            style={{
              background: 'rgba(15, 25, 45, 0.72)',
              border: '1px solid var(--caelus-border-subtle)',
              borderRadius: '10px',
              padding: '11px',
              fontSize: '12px',
              color: '#CBD5E1',
              lineHeight: 1.45,
            }}
          >
            {t('ui.redTeamNeedsVesselData')}
          </div>
        </div>
      )}
      {activeTab === 'red_team' && !redTeamNeedsVesselData && (
        <div data-testid="wave2-panel-red-team" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div
            style={{
              background: 'rgba(15, 25, 45, 0.72)',
              border: '1px solid rgba(248, 113, 113, 0.45)',
              borderRadius: '10px',
              padding: '11px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9' }}>
                  {t('wave2.redTeamResilience', { score: effectiveRedTeam.overallResilienceScore })}
                </div>
                <div style={{ fontSize: '12px', color: '#FCA5A5', marginTop: '2px' }}>
                  {effectiveRedTeam.overallVerdictTr}
                </div>
              </div>
              <button
                type="button"
                data-testid="red-team-run-btn"
                onClick={handleRunRedTeamFresh}
                style={{
                  background: 'rgba(239, 68, 68, 0.22)',
                  color: '#FCA5A5',
                  border: '1px solid rgba(248, 113, 113, 0.5)',
                  borderRadius: '7px',
                  padding: '6px 10px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {t('wave2.redTeamRunBtn')}
              </button>
            </div>
            <div style={{ fontSize: '12px', color: '#CBD5E1', marginTop: '8px', lineHeight: 1.45 }}>
              {effectiveRedTeam.executiveSummaryTr}
            </div>
          </div>

          {effectiveRedTeam.counterArguments.map((arg) => (
            <div
              key={arg.id}
              data-testid="red-team-counter-arg"
              style={{
                background: 'rgba(15, 25, 45, 0.72)',
                border: '1px solid var(--caelus-border-subtle)',
                borderLeft: `3px solid ${
                  arg.severity === 'Kritik' || arg.severity === 'Critical'
                    ? '#F87171'
                    : '#38BDF8'
                }`,
                borderRadius: '9px',
                padding: '10px 11px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9' }}>
                  #{arg.rank} {arg.titleTr}
                </span>
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    padding: '2px 6px',
                    borderRadius: '999px',
                    background:
                      arg.severity === 'Kritik' || arg.severity === 'Critical'
                        ? 'rgba(239, 68, 68, 0.22)'
                        : 'rgba(56, 189, 248, 0.14)',
                    color:
                      arg.severity === 'Kritik' || arg.severity === 'Critical'
                        ? '#FCA5A5'
                        : '#7DD3FC',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {arg.severity}
                </span>
              </div>
              <div style={{ fontSize: '12px', color: '#CBD5E1', marginTop: '5px', lineHeight: 1.45 }}>
                {arg.argumentTr}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '7px' }}>
                {arg.keyMetrics.map((km) => (
                  <span
                    key={km.labelTr}
                    style={{
                      fontSize: '12px',
                      background: 'rgba(11, 20, 38, 0.84)',
                      border: '1px solid var(--caelus-border-subtle)',
                      borderRadius: '5px',
                      padding: '2px 6px',
                      color: '#E2E8F0',
                    }}
                  >
                    {km.labelTr}: <strong>{km.value}</strong>
                  </span>
                ))}
              </div>
              <div style={{ fontSize: '12px', color: '#38BDF8', marginTop: '6px', lineHeight: 1.4 }}>
                <strong>{t('ui.counterMoveLabel')}</strong> {arg.mitigationTr}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 2. KÜRESEL BOŞ HAT KEŞİFÇİSİ (WHITE-SPACE CORRIDOR FINDER) */}
      {whiteSpaceOpen && coast !== 'ready' && (
        <div role="status" style={{ fontSize: '12px', color: '#CBD5E1' }}>
          {coast === 'failed' ? passageWords.routeFailedTitle : t('wave2.whiteSpaceLoading')}
        </div>
      )}
      {whiteSpaceReport && (
        <div data-testid="wave2-panel-whitespace" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div
            style={{
              background: 'rgba(15, 25, 45, 0.72)',
              border: '1px solid var(--caelus-border-subtle)',
              borderRadius: '10px',
              padding: '10px',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9' }}>
              {t('wave2.whiteSpaceTitle')}
            </div>
            <div style={{ fontSize: '12px', color: '#94A3B8', marginTop: '3px' }}>
              {vessel ? (
                <>
                  {whiteSpaceReport.vesselLabelTr} {t('ui.draftBullet')} {whiteSpaceReport.vesselDraftMeters === null
                    ? `${t('wave2.whiteSpaceUnknown')} ${t('wave2.whiteSpaceRange')}`
                    : `${whiteSpaceReport.vesselDraftMeters} ${t('ui.rangeBullet')}`}{' '}
                  {whiteSpaceReport.rangeWindowNm[0]}–{whiteSpaceReport.rangeWindowNm[1]} {t('ui.unitNm')}
                </>
              ) : (
                t('wave2.whiteSpaceNoShip')
              )}
            </div>
            <div style={{ fontSize: '12px', color: '#94A3B8', marginTop: '3px' }}>{t('wave2.whiteSpaceIntro')}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '8px' }}>
              {(
                [
                  { id: 'all', label: locale === 'tr' ? 'Küresel' : 'Global' },
                  { id: 'mediterranean_aegean', label: locale === 'tr' ? 'Akdeniz & Ege' : 'Mediterranean & Aegean' },
                  { id: 'europe_north_sea', label: locale === 'tr' ? 'Avrupa' : 'Europe' },
                  { id: 'asia_pacific', label: locale === 'tr' ? 'Asya-Pasifik' : 'Asia-Pacific' },
                  { id: 'americas_africa', label: locale === 'tr' ? 'Amerika & Afrika' : 'Americas & Africa' },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setWsRegion(r.id)}
                  style={{
                    padding: '4px 8px',
                    borderRadius: '999px',
                    border: wsRegion === r.id ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid var(--caelus-border-subtle)',
                    background: wsRegion === r.id ? 'var(--caelus-accent-btn-gradient)' : 'rgba(11, 20, 38, 0.84)',
                    color: wsRegion === r.id ? '#F8FAFC' : '#CBD5E1',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          {vessel && !whiteSpaceReport.speedKnown && (
            <div data-testid="whitespace-no-speed" style={{ fontSize: '12px', color: '#CBD5E1' }}>
              {t('wave2.whiteSpaceNoSpeed')}
            </div>
          )}

          {vessel && whiteSpaceReport.speedKnown && whiteSpaceReport.opportunities.length === 0 && (
            <div data-testid="whitespace-empty" style={{ fontSize: '12px', color: '#CBD5E1' }}>
              {t('wave2.whiteSpaceNone')}
            </div>
          )}

          {whiteSpaceReport.opportunities.map((op) => (
            <div
              key={op.id}
              data-testid="whitespace-corridor-card"
              style={{
                background: 'rgba(15, 25, 45, 0.72)',
                border: '1px solid var(--caelus-border-subtle)',
                borderLeft: '3px solid #38BDF8',
                borderRadius: '9px',
                padding: '10px 11px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9' }}>
                    {op.origin.name} → {op.destination.name}
                  </div>
                  <div style={{ fontSize: '12px', color: '#38BDF8' }}>
                    {op.corridorCode} • {op.distanceNm} {t('ui.unitNmOpenParen')}{op.oneWayMinutes} {t('ui.unitMinCloseBullet')} {op.competitorStatusTr}
                  </div>
                </div>
                <span
                  style={{
                    fontFamily: 'JetBrains Mono, monospace',
                    fontSize: '12px',
                    fontWeight: 700,
                    padding: '3px 7px',
                    borderRadius: '7px',
                    background: 'rgba(56, 189, 248, 0.14)',
                    color: '#7DD3FC',
                  }}
                >
                  {t(
                    op.portFit === 'verified'
                      ? 'wave2.whiteSpaceFit'
                      : whiteSpaceReport.vesselDraftMeters === null || whiteSpaceReport.vesselLoaMeters === null
                        ? 'wave2.whiteSpaceShipUnknown'
                        : 'wave2.whiteSpaceFitUnknown'
                  )}
                </span>
              </div>

              <div style={{ fontSize: '12px', color: '#CBD5E1', marginTop: '5px', lineHeight: 1.4 }}>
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
                <span style={{ fontSize: '12px', color: '#94A3B8' }}>
                  {t('wave2.whiteSpaceSea')} <strong style={{ color: '#F1F5F9' }}>{describeWsSea(op.id)}</strong>
                  <br />
                  {t('wave2.whiteSpaceTrip')}{' '}
                  <strong style={{ color: '#F1F5F9' }}>
                    {op.tripContributionEur == null
                      ? t('wave2.whiteSpaceUnknown')
                      : `${op.tripContributionEur.toLocaleString(intlLocale)} €`}
                  </strong>
                  {op.tripContributionEur != null && (
                    <>
                      <br />
                      {t('wave2.whiteSpaceBasis', { fare: avgTicketFareEur, load: expectedLoadFactorPct, fuel: fuelPriceEurPerTon })}
                    </>
                  )}
                </span>
                <button
                  type="button"
                  data-testid={`open-ws-${op.corridorCode}`}
                  onClick={() => onOpenWhiteSpaceRoute(op.origin, op.destination)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    background: 'var(--caelus-accent-btn-gradient)',
                    color: '#F8FAFC',
                    border: '1px solid rgba(56, 189, 248, 0.45)',
                    borderRadius: '6px',
                    padding: '4px 8px',
                    fontSize: '12px',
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
              background: 'rgba(15, 25, 45, 0.72)',
              border: '1px solid var(--caelus-border-subtle)',
              borderRadius: '10px',
              padding: '11px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9' }}>
                  {t('wave2.eodTitle')}
                </div>
                <div style={{ fontSize: '12px', color: eodReport.totalVarianceEur >= 0 ? '#34D399' : '#FCA5A5' }}>
                  {t('ui.netMarginVarLabel')} {eodReport.totalVarianceEur >= 0 ? '+' : ''}
                  {eodReport.totalVarianceEur.toLocaleString(intlLocale)} € ({eodReport.variancePct}%) •{' '}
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
                  background: 'var(--caelus-accent-btn-gradient)',
                  color: '#F8FAFC',
                  border: '1px solid rgba(56, 189, 248, 0.45)',
                  borderRadius: '7px',
                  padding: '6px 9px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Volume2 size={13} />
                <span>{t('wave2.eodSpeakBtn')}</span>
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '10px' }}>
              <label style={{ fontSize: '12px', color: '#94A3B8' }}>
                {t('ui.actualPaxLabel')} <strong style={{ color: '#F1F5F9' }}>{eodActualPax}</strong>
                <input
                  type="range"
                  min={700}
                  max={1400}
                  step={15}
                  value={eodActualPax}
                  onChange={(e) => setEodActualPax(Number(e.target.value))}
                  style={{ width: '100%', accentColor: '#38BDF8' }}
                />
              </label>
              <label style={{ fontSize: '12px', color: '#94A3B8' }}>
                {t('ui.actualFuelLabel')} <strong style={{ color: '#F1F5F9' }}>{eodActualFuelKg} {t('ui.unitKg')}</strong>
                <input
                  type="range"
                  min={1800}
                  max={3200}
                  step={30}
                  value={eodActualFuelKg}
                  onChange={(e) => setEodActualFuelKg(Number(e.target.value))}
                  style={{ width: '100%', accentColor: '#38BDF8' }}
                />
              </label>
            </div>

            {eodSpeakStatus && (
              <div style={{ fontSize: '12px', color: '#38BDF8', marginTop: '6px' }}>{eodSpeakStatus}</div>
            )}
          </div>

          {eodReport.topThreeCauses.map((cause) => (
            <div
              key={cause.driverId}
              style={{
                background: 'rgba(15, 25, 45, 0.72)',
                border: '1px solid var(--caelus-border-subtle)',
                borderLeft: `3px solid ${cause.impactEur < 0 ? '#F87171' : '#38BDF8'}`,
                borderRadius: '8px',
                padding: '9px 11px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 700 }}>
                <span style={{ color: '#F1F5F9' }}>
                  #{cause.rank} {cause.labelTr}
                </span>
                <span style={{ color: cause.impactEur < 0 ? '#FCA5A5' : '#34D399' }}>
                  {cause.impactEur >= 0 ? '+' : ''}
                  {cause.impactEur.toLocaleString(intlLocale)} €
                </span>
              </div>
              <div style={{ fontSize: '12px', color: '#CBD5E1', marginTop: '4px' }}>{cause.rootCauseTr}</div>
            </div>
          ))}

          <div
            style={{
              background: 'rgba(56, 189, 248, 0.12)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              borderRadius: '9px',
              padding: '10px 11px',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <Sparkles size={13} color="#38BDF8" />
              <span>{t('wave2.eodTomorrowAction')}</span>
            </div>
            <div style={{ fontSize: '12px', color: '#E2E8F0', marginTop: '4px', lineHeight: 1.45 }}>
              {eodReport.tomorrowSingleActionTr}
            </div>
          </div>
        </div>
      )}

      {/* 4. CANLI TOPLANTI / VHF DİNLEYİCİ & AKSİYON ÇIKARICI */}
      {activeTab === 'meeting_vhf' && (
        <div data-testid="wave2-panel-meeting" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
            <button
              type="button"
              data-testid="meeting-vhf-mic-btn"
              onClick={handleToggleVhfMic}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                background: vhfListening ? '#7F1D1D' : '#00205B',
                border: vhfListening ? '1px solid #F87171' : '1px solid #38BDF8',
                borderRadius: '0px',
                padding: '6px 10px',
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {vhfListening ? <Square size={12} /> : <Mic size={12} />}
              <span>
                {vhfListening
                  ? locale === 'tr'
                    ? 'VHF / Mikrofonu Durdur'
                    : locale === 'el'
                      ? 'Διακοπή VHF / Μικροφώνου'
                      : locale === 'fr'
                        ? 'Arrêter VHF / Micro'
                        : 'Stop VHF / Mic'
                  : locale === 'tr'
                    ? 'Canlı VHF / Mikrofon Dinle'
                    : locale === 'el'
                      ? 'Ζωντανή Ακρόαση VHF / Μικροφώνου'
                      : locale === 'fr'
                        ? 'Écoute VHF / Micro en Direct'
                        : 'Listen Live VHF / Mic'}
              </span>
            </button>

            <input
              ref={meetingFileInputRef}
              type="file"
              accept=".txt,.md,.csv,.srt,.log"
              onChange={(e) => void handleUploadMeetingFile(e)}
              style={{ display: 'none' }}
            />
            <button
              type="button"
              data-testid="meeting-upload-file-btn"
              onClick={() => meetingFileInputRef.current?.click()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                background: 'rgba(11, 20, 38, 0.88)',
                border: '1px solid var(--caelus-border-strong)',
                borderRadius: '0px',
                padding: '6px 10px',
                color: '#E2E8F0',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Upload size={12} />
              <span>
                {locale === 'tr'
                  ? 'Kayıt Dosyası Yükle (.txt/.srt)'
                  : locale === 'el'
                    ? 'Μεταφόρτωση Αρχείου (.txt/.srt)'
                    : locale === 'fr'
                      ? 'Importer Transcription (.txt/.srt)'
                      : 'Upload Transcript (.txt/.srt)'}
              </span>
            </button>

            {SAMPLE_MEETING_VHF_TRANSCRIPTS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setMeetingText(s.transcript)}
                style={{
                  background: 'rgba(11, 20, 38, 0.84)',
                  border: '1px solid var(--caelus-border-subtle)',
                  borderRadius: '0px',
                  padding: '5px 8px',
                  color: '#CBD5E1',
                  fontSize: '12px',
                  cursor: 'pointer',
                }}
              >
                {s.labelTr}
              </button>
            ))}
          </div>

          {vhfMicNote && (
            <div style={{ fontSize: '12px', color: '#94A3B8' }}>{vhfMicNote}</div>
          )}

          <textarea
            data-testid="meeting-transcript-input"
            value={meetingText}
            onChange={(e) => setMeetingText(e.target.value)}
            placeholder={
              locale === 'tr'
                ? 'Canlı VHF kaydını, VTS anonsunu veya operasyon toplantı notunu buraya yapıştırın ya da yukarıdan mikrofon/dosya ile aktarın...'
                : locale === 'el'
                  ? 'Επικολλήστε ζωντανή απομαγνητοφώνηση VHF, ανακοίνωση VTS ή πρακτικά σύσκεψης...'
                  : locale === 'fr'
                    ? 'Collez ici une transcription VHF, une annonce VTS ou des notes de réunion opérationnelle...'
                    : 'Paste live VHF transcript, VTS advisory, or operations meeting notes here, or capture via mic/file above...'
            }
            rows={5}
            style={{
              width: '100%',
              background: 'rgba(7, 13, 25, 0.88)',
              border: '1px solid var(--caelus-border-strong)',
              borderRadius: '0px',
              padding: '9px',
              color: '#F1F5F9',
              fontSize: '12px',
              resize: 'vertical',
            }}
          />

          <button
            type="button"
            data-testid="meeting-extract-btn"
            disabled={meetingBusy || !meetingText.trim()}
            onClick={handleExtractMeeting}
            style={{
              background: 'var(--caelus-accent-btn-gradient)',
              color: '#F8FAFC',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              borderRadius: '0px',
              padding: '8px 12px',
              fontSize: '12px',
              fontWeight: 700,
              cursor: meetingBusy || !meetingText.trim() ? 'not-allowed' : 'pointer',
              opacity: meetingBusy || !meetingText.trim() ? 0.55 : 1,
            }}
          >
            {meetingBusy ? (locale === 'tr' ? 'İşleniyor...' : 'Processing...') : t('wave2.meetingExtractBtn')}
          </button>

          {meetingResult && (
            <div
              data-testid="meeting-extraction-result"
              style={{
                background: 'rgba(15, 25, 45, 0.72)',
                border: '1px solid var(--caelus-border-subtle)',
                borderRadius: '9px',
                padding: '10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ fontSize: '12px', color: '#F1F5F9', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '5px' }}>
                <CheckCircle2 size={13} color="#34D399" />
                <span>{meetingResult.executiveDigestTr}</span>
              </div>
              {meetingResult.decisions.map((d) => (
                <div key={d.id} style={{ fontSize: '12px', color: '#E2E8F0', borderLeft: '2px solid #38BDF8', paddingLeft: '7px' }}>
                  <strong style={{ color: '#F1F5F9' }}>{t('ui.decisionCapsLabel')}</strong> {d.decisionTitle}
                </div>
              ))}
              {meetingResult.tasks.map((tk) => (
                <div key={tk.id} style={{ fontSize: '12px', color: '#94A3B8', borderLeft: '2px solid #38BDF8', paddingLeft: '7px' }}>
                  <strong style={{ color: '#F1F5F9' }}>[{tk.priority}] {tk.portOrVesselRef}:</strong> {tk.titleTr} —{' '}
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
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
            <input
              ref={compFileInputRef}
              type="file"
              accept=".txt,.csv,.md,.json,.html"
              onChange={(e) => void handleUploadCompetitorFile(e)}
              style={{ display: 'none' }}
            />
            <button
              type="button"
              data-testid="competitor-upload-file-btn"
              onClick={() => compFileInputRef.current?.click()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                background: 'rgba(11, 20, 38, 0.88)',
                border: '1px solid var(--caelus-border-strong)',
                borderRadius: '0px',
                padding: '6px 10px',
                color: '#E2E8F0',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Upload size={12} />
              <span>
                {locale === 'tr'
                  ? 'Tarife Dosyası Yükle (.txt/.csv)'
                  : locale === 'el'
                    ? 'Μεταφόρτωση Τιμοκαταλόγου (.txt/.csv)'
                    : locale === 'fr'
                      ? 'Importer Tarif (.txt/.csv)'
                      : 'Upload Tariff File (.txt/.csv)'}
              </span>
            </button>
            {compFilename && (
              <span className="caelus-mono-num" style={{ fontSize: '12px', color: '#94A3B8' }}>
                {compFilename}
              </span>
            )}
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
                  background: 'rgba(11, 20, 38, 0.84)',
                  border: '1px solid var(--caelus-border-subtle)',
                  borderRadius: '0px',
                  padding: '5px 8px',
                  color: '#CBD5E1',
                  fontSize: '12px',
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
            placeholder={
              locale === 'tr'
                ? 'Rakip tarife metnini, sefer saatlerini veya broşür OCR çıktısını buraya yapıştırın (örn. 08:30 Tek Yön 35 EUR, Gidiş-Dönüş 55 EUR)...'
                : locale === 'el'
                  ? 'Επικολλήστε κείμενο τιμοκαταλόγου ή δρομολογίων ανταγωνιστή...'
                  : locale === 'fr'
                    ? 'Collez ici le tarif concurrent, les horaires ou le texte OCR de brochure...'
                    : 'Paste competitor tariff text, timetable, or brochure OCR output here (e.g. 08:30 One-Way 35 EUR, Return 55 EUR)...'
            }
            rows={4}
            style={{
              width: '100%',
              background: 'rgba(7, 13, 25, 0.88)',
              border: '1px solid var(--caelus-border-strong)',
              borderRadius: '0px',
              padding: '9px',
              color: '#F1F5F9',
              fontSize: '12px',
            }}
          />

          <button
            type="button"
            data-testid="competitor-parse-btn"
            disabled={!compInputText.trim()}
            onClick={() => handleParseCompetitor()}
            style={{
              background: 'var(--caelus-accent-btn-gradient)',
              color: '#F8FAFC',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              borderRadius: '0px',
              padding: '8px 12px',
              fontSize: '12px',
              fontWeight: 700,
              cursor: !compInputText.trim() ? 'not-allowed' : 'pointer',
              opacity: !compInputText.trim() ? 0.55 : 1,
            }}
          >
            {t('wave2.compParseBtn')} ({ingestedCount} {t('ui.recordsInVaultClose')}
          </button>

          {compResult && (
            <div
              data-testid="competitor-parse-result"
              style={{
                background: 'rgba(15, 25, 45, 0.72)',
                border: '1px solid var(--caelus-border-subtle)',
                borderRadius: '9px',
                padding: '10px',
              }}
            >
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <AlertTriangle size={13} color="#38BDF8" />
                <span>{compResult.summaryTr}</span>
              </div>
              {compResult.sailings.length > 0 && <table style={{ width: '100%', fontSize: '12px', borderCollapse: 'collapse', color: '#E2E8F0' }}>
                <thead>
                  <tr style={{ color: '#38BDF8', borderBottom: '1px solid var(--caelus-border-subtle)' }}>
                    <th style={{ textAlign: 'left', padding: '4px' }}>{t('ui.departureHeader')}</th>
                    <th style={{ textAlign: 'left', padding: '4px' }}>{t('ui.oneWayHeader')}</th>
                    <th style={{ textAlign: 'left', padding: '4px' }}>{t('ui.sameDayReturnHeader')}</th>
                    <th style={{ textAlign: 'left', padding: '4px' }}>{t('ui.openReturnHeader')}</th>
                  </tr>
                </thead>
                <tbody>
                  {compResult.sailings.map((s) => (
                    <tr key={s.id} style={{ borderBottom: '1px solid var(--caelus-border-subtle)' }}>
                      <td style={{ padding: '4px' }}>{s.departureTime}</td>
                      <td style={{ padding: '4px', color: '#F1F5F9', fontWeight: 700 }}>{s.oneWayAdultEur === null ? '—' : `${s.oneWayAdultEur} €`}</td>
                      <td style={{ padding: '4px' }}>{s.sameDayReturnEur === null ? '—' : `${s.sameDayReturnEur} €`}</td>
                      <td style={{ padding: '4px' }}>{s.openReturnEur === null ? '—' : `${s.openReturnEur} €`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
