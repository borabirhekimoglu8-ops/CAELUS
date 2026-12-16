import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileSearch,
  Sparkles,
  Volume2,
  Square,
} from 'lucide-react';
import { useI18n, type CaelusLocale } from '../../i18n';
import {
  MENU_COPY_BY_LOCALE,
  type MenuPersonaId,
} from '../../domain/navigation/menuModel';
import {
  LIGHTING_CHANGE_EVENT,
  readResolvedLightingThemeFromDom,
  type ResolvedLightingTheme,
} from '../../theme/caelusPalette';
import { BUGUN_COPY_BY_LOCALE } from '../../domain/today/bugunCopy';
import {
  buildBugunRoleMetrics,
  buildBugunSituationCards,
  buildDeterministicMorningBrief,
  type BugunActionTarget,
  type BugunCardSeverity,
  type BugunFleetVesselLite,
  type BugunLiveWeatherInput,
  type BugunStraitInput,
  type BugunWatchEventInput,
} from '../../domain/today/bugunEngine';
import type { ShipCertificate } from '../../domain/portEntry/certificateTracker';
import type { Voyage, VoyageStatus } from '../../voyage/voyageStore';
import { TrustDot } from '../ui/TrustDot';
import { AskCoreContextButton, type CoreScreenContextPayload } from '../ui/AskCoreContextButton';
import { emitCoreFaceEvent } from '../../domain/oceanIntro/coreFaceEvents';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { FirstRunImoOnboardingCard } from '../onboarding/FirstRunImoOnboardingCard';
import { PublicLiveAisFleetStrip } from '../onboarding/PublicLiveAisFleetStrip';
import { SwipeableSituationCard } from '../mobile/SwipeableSituationCard';
import { MOBILE_BRIDGE_COPY_BY_LOCALE } from '../../domain/mobile/mobileBridgeCopy';
import {
  formatUserDepth,
  formatUserSpeed,
  formatUserTimestamp,
} from '../../domain/preferences/userRegionalPrefs';
import { useUserRegionalPrefs } from '../../domain/preferences/useUserRegionalPrefs';
import { getPortByUnlocode } from '../../data/portsRegistry';

const CLIENT_BRIEF_STORAGE_PREFIX = 'caelus.morning_brief.v1';

interface StoredClientBrief {
  readonly text: string;
  readonly dateUtc: string;
  readonly role: MenuPersonaId;
  readonly locale: CaelusLocale;
  readonly source: 'workers_ai' | 'deterministic';
  readonly quotaFallback: boolean;
  readonly cached: boolean;
}

function readLocalBriefCache(
  role: MenuPersonaId,
  locale: CaelusLocale,
  dateUtc: string
): StoredClientBrief | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(
      `${CLIENT_BRIEF_STORAGE_PREFIX}:${role}:${locale}:${dateUtc}`
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredClientBrief;
    if (parsed && typeof parsed.text === 'string' && parsed.text.length > 0 && parsed.dateUtc === dateUtc) {
      return { ...parsed, cached: true };
    }
    return null;
  } catch {
    return null;
  }
}

function writeLocalBriefCache(brief: StoredClientBrief): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      `${CLIENT_BRIEF_STORAGE_PREFIX}:${brief.role}:${brief.locale}:${brief.dateUtc}`,
      JSON.stringify(brief)
    );
  } catch {
    // Ignore storage quota restrictions
  }
}

export interface BugunRoleHomeProps {
  readonly role: MenuPersonaId;
  readonly onChangeRole: (next: MenuPersonaId) => void;
  readonly fleetVessels: readonly BugunFleetVesselLite[];
  readonly selectedVessel: BugunFleetVesselLite | null;
  readonly certificates: readonly ShipCertificate[];
  readonly openVoyages: readonly Voyage[];
  readonly portNameLookup: (unlocode: string) => string;
  readonly voyageStepLabelLookup: (status: VoyageStatus) => string;
  readonly liveWeather: BugunLiveWeatherInput | null;
  readonly straits: readonly BugunStraitInput[];
  readonly openIngestCount: number;
  readonly activeCorridorLabel?: string | null;
  readonly commercialNetEur?: number | null;
  readonly shipsAtSeaCount: number;
  readonly watchEventsExternal?: readonly BugunWatchEventInput[];
  readonly onSituationAction: (target: BugunActionTarget) => void;
  readonly onAlertCountChange?: (alertCount: number) => void;
  readonly onAskCore?: (context: CoreScreenContextPayload) => void;
  readonly onShipOnboarded?: (vessel: VerifiedImoVessel, elapsedMs: number) => void;
}

const ROLE_ORDER: readonly MenuPersonaId[] = ['captain', 'fleet_manager', 'finance', 'agent'];

function resolveSeverityColors(
  severity: BugunCardSeverity,
  lighting: ResolvedLightingTheme
): { fg: string; bg: string; border: string } {
  const isDay = lighting === 'day';
  if (severity === 'critical') {
    return isDay
      ? { fg: '#991B1B', bg: '#FEE2E2', border: '#DC2626' }
      : { fg: '#FCA5A5', bg: 'rgba(239, 68, 68, 0.14)', border: '#EF4444' };
  }
  if (severity === 'warning') {
    return isDay
      ? { fg: '#92400E', bg: '#FEF3C7', border: '#D97706' }
      : { fg: '#FCD34D', bg: 'rgba(245, 158, 11, 0.14)', border: '#F59E0B' };
  }
  return isDay
    ? { fg: '#0F5A56', bg: '#CCFBF1', border: '#0F6B66' }
    : { fg: '#2DD4BF', bg: 'rgba(45, 212, 191, 0.12)', border: '#2DD4BF' };
}

/**
 * Task 11 PR 2 — "Bugün" Role-Based Home (lazy-loaded).
 *
 * Answers "Bugün ne yapmalıyım?" with ranked real-data situation cards (Task 06 + Task 05),
 * role-tailored metrics (`captain`, `fleet_manager`, `finance`, `agent`), and a cached
 * once-per-day Morning Brief with optional browser Web Speech API synthesis.
 */
export const BugunRoleHome: React.FC<BugunRoleHomeProps> = ({
  role,
  onChangeRole,
  fleetVessels,
  selectedVessel,
  certificates,
  openVoyages,
  portNameLookup,
  voyageStepLabelLookup,
  liveWeather,
  straits,
  openIngestCount,
  activeCorridorLabel = null,
  commercialNetEur = null,
  shipsAtSeaCount,
  watchEventsExternal,
  onSituationAction,
  onAlertCountChange,
  onAskCore,
  onShipOnboarded,
}) => {
  const { locale } = useI18n();
  const { prefs: regionalPrefs, fx: ecbFx } = useUserRegionalPrefs();
  const [prefillPublicImo, setPrefillPublicImo] = useState<string | null>(null);
  const [acknowledgedIds, setAcknowledgedIds] = useState<Record<string, boolean>>({});
  const copy = BUGUN_COPY_BY_LOCALE[locale] ?? BUGUN_COPY_BY_LOCALE.en;
  const menuCopy = MENU_COPY_BY_LOCALE[locale] ?? MENU_COPY_BY_LOCALE.en;
  const mobileCopy = MOBILE_BRIDGE_COPY_BY_LOCALE[locale] ?? MOBILE_BRIDGE_COPY_BY_LOCALE.en;
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [lighting, setLighting] = useState<ResolvedLightingTheme>(readResolvedLightingThemeFromDom);
  const [serverWatchEvents, setServerWatchEvents] = useState<BugunWatchEventInput[]>([]);
  const [openEvidenceIds, setOpenEvidenceIds] = useState<Record<string, boolean>>({});
  const [brief, setBrief] = useState<StoredClientBrief | null>(() =>
    readLocalBriefCache(role, locale, todayIso)
  );
  const [speaking, setSpeaking] = useState(false);

  const speechSupported =
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined';

  useEffect(() => {
    const onLight = () => setLighting(readResolvedLightingThemeFromDom());
    window.addEventListener(LIGHTING_CHANGE_EVENT, onLight);
    return () => window.removeEventListener(LIGHTING_CHANGE_EVENT, onLight);
  }, []);

  // Cancel browser speech cleanly on unmount or role/locale switch
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [role, locale]);

  const effectiveWatchEvents = watchEventsExternal ?? serverWatchEvents;

  const situationInput = useMemo(
    () => ({
      locale,
      role,
      todayIso,
      fleetVessels,
      selectedVessel,
      certificates,
      openVoyages,
      portNameLookup,
      voyageStepLabelLookup,
      liveWeather,
      straits,
      watchEvents: effectiveWatchEvents,
      openIngestCount,
      activeCorridorLabel,
      commercialNetEur,
      regionalPrefs,
      ecbFx,
    }),
    [
      locale,
      role,
      todayIso,
      fleetVessels,
      selectedVessel,
      certificates,
      openVoyages,
      portNameLookup,
      voyageStepLabelLookup,
      liveWeather,
      straits,
      effectiveWatchEvents,
      openIngestCount,
      activeCorridorLabel,
      commercialNetEur,
      regionalPrefs,
      ecbFx,
    ]
  );

  const cards = useMemo(() => buildBugunSituationCards(situationInput), [situationInput]);
  const orderedCards = useMemo(() => {
    const active = cards.filter((c) => !acknowledgedIds[c.id]);
    const done = cards.filter((c) => acknowledgedIds[c.id]);
    return [...active, ...done];
  }, [cards, acknowledgedIds]);
  const activeWeatherCoords = useMemo(() => {
    if (!liveWeather?.portUnlocode) return null;
    const p = getPortByUnlocode(liveWeather.portUnlocode);
    return p ? { lat: p.lat, lon: p.lon } : null;
  }, [liveWeather?.portUnlocode]);
  const toggleCardAck = (cardId: string) => {
    setAcknowledgedIds((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
  };
  const roleMetrics = useMemo(
    () => buildBugunRoleMetrics(situationInput, cards),
    [situationInput, cards]
  );
  const alertCount = useMemo(
    () => cards.filter((c) => c.severity === 'critical' || c.severity === 'warning').length,
    [cards]
  );

  useEffect(() => {
    onAlertCountChange?.(alertCount);
  }, [alertCount, onAlertCountChange]);

  const weatherBriefSummary = useMemo(() => {
    if (!liveWeather) return null;
    return `${liveWeather.portName} ${formatUserSpeed(liveWeather.windKnots, regionalPrefs)}, ${formatUserDepth(liveWeather.waveMeters, regionalPrefs)}`;
  }, [liveWeather, regionalPrefs]);

  const topHeadlinesKey = useMemo(
    () =>
      cards
        .slice(0, 3)
        .map((c) => c.headline)
        .join('|'),
    [cards]
  );

  // Fetch Task 05 watch alerts + cached 1x/day Morning Brief (never breaks offline or in jsdom)
  useEffect(() => {
    let cancelled = false;
    const localCached = readLocalBriefCache(role, locale, todayIso);
    if (localCached) {
      setBrief(localCached);
    }

    const run = async () => {
      const topHeadlines = topHeadlinesKey ? topHeadlinesKey.split('|').filter(Boolean) : [];
      const fallbackText = buildDeterministicMorningBrief({
        locale,
        role,
        shipsAtSeaCount,
        alertCount,
        topHeadlines,
        weatherSummary: weatherBriefSummary,
      });

      if (typeof fetch !== 'function' || (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))) {
        if (!cancelled && !localCached) {
          const det: StoredClientBrief = {
            text: fallbackText,
            dateUtc: todayIso,
            role,
            locale,
            source: 'deterministic',
            quotaFallback: false,
            cached: false,
          };
          setBrief(det);
          writeLocalBriefCache(det);
        }
        return;
      }

      try {
        const getRes = await fetch(
          `/api/v1/core/morning-brief?locale=${encodeURIComponent(locale)}&role=${encodeURIComponent(role)}`,
          { method: 'GET', headers: { Accept: 'application/json' } }
        );
        if (getRes.ok) {
          const data = (await getRes.json()) as {
            watch_alerts?: BugunWatchEventInput[];
            cached_brief?: {
              text: string;
              date_utc: string;
              role: MenuPersonaId;
              locale: CaelusLocale;
              source: 'workers_ai' | 'deterministic';
              quota_fallback: boolean;
            } | null;
          };
          if (!cancelled && Array.isArray(data.watch_alerts) && !watchEventsExternal) {
            setServerWatchEvents(data.watch_alerts);
          }
          if (!cancelled && data.cached_brief && data.cached_brief.text) {
            const stored: StoredClientBrief = {
              text: data.cached_brief.text,
              dateUtc: data.cached_brief.date_utc,
              role: data.cached_brief.role,
              locale: data.cached_brief.locale,
              source: data.cached_brief.source,
              quotaFallback: Boolean(data.cached_brief.quota_fallback),
              cached: true,
            };
            setBrief(stored);
            writeLocalBriefCache(stored);
            return;
          }
        }
      } catch {
        // Offline or network restricted — fall through gracefully
      }

      if (localCached || cancelled) return;

      emitCoreFaceEvent('thinking', { source: 'morning-brief' });
      try {
        const postRes = await fetch('/api/v1/core/morning-brief', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            locale,
            role,
            shipsAtSeaCount,
            fleetCount: fleetVessels.length,
            alertCount,
            topHeadlines,
            weatherSummary: weatherBriefSummary,
          }),
        });
        if (postRes.ok) {
          const payload = (await postRes.json()) as {
            cached?: boolean;
            brief?: {
              text: string;
              date_utc: string;
              role: MenuPersonaId;
              locale: CaelusLocale;
              source: 'workers_ai' | 'deterministic';
              quota_fallback: boolean;
            };
          };
          if (!cancelled && payload.brief?.text) {
            const stored: StoredClientBrief = {
              text: payload.brief.text,
              dateUtc: payload.brief.date_utc,
              role: payload.brief.role,
              locale: payload.brief.locale,
              source: payload.brief.source,
              quotaFallback: Boolean(payload.brief.quota_fallback),
              cached: Boolean(payload.cached),
            };
            setBrief(stored);
            writeLocalBriefCache(stored);
            emitCoreFaceEvent('answering', { source: 'morning-brief' });
            window.setTimeout(() => emitCoreFaceEvent('idle', { source: 'morning-brief' }), 650);
            return;
          }
        }
      } catch {
        // Offline fallback below
      } finally {
        if (cancelled) emitCoreFaceEvent('idle', { source: 'morning-brief' });
      }

      if (!cancelled) {
        const det: StoredClientBrief = {
          text: fallbackText,
          dateUtc: todayIso,
          role,
          locale,
          source: 'deterministic',
          quotaFallback: false,
          cached: false,
        };
        setBrief(det);
        writeLocalBriefCache(det);
        emitCoreFaceEvent('idle', { source: 'morning-brief' });
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [
    role,
    locale,
    todayIso,
    shipsAtSeaCount,
    fleetVessels.length,
    alertCount,
    topHeadlinesKey,
    weatherBriefSummary,
    watchEventsExternal,
  ]);

  const displayedBriefText = useMemo(() => {
    if (brief?.text) return brief.text;
    return buildDeterministicMorningBrief({
      locale,
      role,
      shipsAtSeaCount,
      alertCount,
      topHeadlines: cards.slice(0, 2).map((c) => c.headline),
      weatherSummary: weatherBriefSummary,
    });
  }, [brief, locale, role, shipsAtSeaCount, alertCount, cards, weatherBriefSummary]);

  const handleToggleSpeech = () => {
    if (!speechSupported) return;
    try {
      if (speaking) {
        window.speechSynthesis.cancel();
        setSpeaking(false);
        emitCoreFaceEvent('idle', { source: 'morning-brief-speech' });
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(displayedBriefText);
      utterance.lang = copy.speechLang;
      utterance.rate = 0.98;
      utterance.onend = () => {
        setSpeaking(false);
        emitCoreFaceEvent('idle', { source: 'morning-brief-speech' });
      };
      utterance.onerror = () => {
        setSpeaking(false);
        emitCoreFaceEvent('idle', { source: 'morning-brief-speech' });
      };
      setSpeaking(true);
      emitCoreFaceEvent('answering', { source: 'morning-brief-speech' });
      window.speechSynthesis.speak(utterance);
    } catch {
      setSpeaking(false);
      emitCoreFaceEvent('idle', { source: 'morning-brief-speech' });
    }
  };

  const toggleEvidence = (cardId: string) => {
    setOpenEvidenceIds((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
  };

  const resolveCalmTarget = (): BugunActionTarget => {
    if (role === 'fleet_manager') return { kind: 'open_fleet_ship' };
    if (role === 'finance') return { kind: 'open_finance' };
    if (role === 'agent') return { kind: 'open_ports_entry' };
    return { kind: 'focus_route_planner' };
  };

  const metricToneColor = (tone: 'live' | 'gold' | 'warn' | 'muted'): string => {
    if (tone === 'live') return 'var(--caelus-accent-cyan, #2DD4BF)';
    if (tone === 'gold') return 'var(--caelus-gold-text, #F5E7C6)';
    if (tone === 'warn') return lighting === 'day' ? '#92400E' : '#FCD34D';
    return 'var(--caelus-ink-secondary)';
  };

  return (
    <section
      className="caelus-bugun-home-section"
      data-testid="bugun-role-home"
      data-active-role={role}
      aria-label={copy.questionTitle}
      style={{
        background: 'var(--caelus-canvas, #040B14)',
        borderBottom: '1px solid var(--caelus-border-subtle, #16304D)',
        color: 'var(--caelus-ink-primary)',
      }}
    >
      <div
        style={{
          maxWidth: '1240px',
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        {/* Top Row: "Bugün ne yapmalıyım?" + 4-Role Switcher synced with 3-heading menu */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div
              className="caelus-telemetry-num"
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                color: 'var(--caelus-gold-text, #F5E7C6)',
              }}
            >
              {copy.kicker}
            </div>
            <h2
              style={{
                margin: '4px 0 0',
                fontSize: 'clamp(19px, 2vw, 24px)',
                fontWeight: 600,
                letterSpacing: '-0.01em',
                color: 'var(--caelus-ink-primary)',
              }}
            >
              {copy.questionTitle}
            </h2>
            <p
              style={{
                margin: '4px 0 0',
                fontSize: '13px',
                color: 'var(--caelus-ink-secondary)',
              }}
            >
              {copy.roleShortSubtitle[role]}
            </p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
            {onAskCore && (
              <AskCoreContextButton
                context={{
                  screenId: 'bugun_home',
                  shipImo: selectedVessel?.imo ?? null,
                  shipName: selectedVessel?.name ?? null,
                  portUnlocode: liveWeather?.portUnlocode ?? null,
                  portName: liveWeather?.portName ?? null,
                  voyageId: openVoyages[0]?.id ?? null,
                }}
                onAskCore={onAskCore}
              />
            )}
            <div
              role="group"
              aria-label={copy.roleLensAria}
              data-testid="bugun-role-switcher"
              style={{
                display: 'inline-flex',
                flexWrap: 'wrap',
                gap: '4px',
                border: '1px solid var(--caelus-border-strong)',
                padding: '3px',
                background: 'var(--caelus-surface)',
                borderRadius: '0px',
              }}
            >
              {ROLE_ORDER.map((r) => {
                const active = role === r;
                return (
                  <button
                    key={r}
                    type="button"
                    data-testid={`bugun-role-btn-${r}`}
                    aria-pressed={active}
                    onClick={() => onChangeRole(r)}
                    className={active ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
                    style={{
                      height: '30px',
                      padding: '0 10px',
                      fontSize: '12px',
                      fontWeight: active ? 700 : 500,
                      borderRadius: '0px',
                      border: active ? '1px solid var(--caelus-gold, #C4A66F)' : '1px solid transparent',
                    }}
                  >
                    {menuCopy.personaLabels[r]}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Role-Tailored 3-Fact Summary Strip (Strictly Real Counts or "No data") */}
        <div
          className="caelus-bugun-metrics-grid"
          data-testid="bugun-role-metrics"
        >
          {roleMetrics.map((m) => (
            <div
              key={m.id}
              data-testid={`bugun-metric-${m.id}`}
              style={{
                background: 'var(--caelus-surface)',
                border: '1px solid var(--caelus-border-subtle)',
                borderLeft: '2px solid var(--caelus-gold, #C4A66F)',
                padding: '12px 14px',
                borderRadius: '0px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                minWidth: 0,
              }}
            >
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: 'var(--caelus-ink-muted)',
                }}
              >
                {m.label}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span
                  className="caelus-telemetry-num"
                  style={{
                    fontSize: '16px',
                    fontWeight: 700,
                    color: metricToneColor(m.tone),
                    overflowWrap: 'anywhere',
                  }}
                >
                  {m.value}
                </span>
                <TrustDot
                  showStaleInline={false}
                  evidence={{
                    sourceLabel:
                      m.id === 'captain-weather' && liveWeather
                        ? liveWeather.sourceLabel
                        : m.id === 'agent-straits' && straits.length > 0
                          ? 'Live AIS Straits Feed'
                          : 'CAELUS Workspace Store',
                    sourceUrl:
                      m.id === 'captain-weather'
                        ? '/api/v1/sea-state'
                        : m.id === 'agent-straits'
                          ? '/api/v1/traffic/straits'
                          : 'local://caelus.workspace',
                    observedUtc:
                      m.id === 'captain-weather' && liveWeather
                        ? liveWeather.fetchedAtIso
                        : new Date().toISOString(),
                    method: m.id === 'finance-net' ? 'Planning estimate' : 'Real workspace count',
                    confidencePct: m.tone === 'muted' ? null : m.id === 'finance-net' ? 65 : 95,
                    sourceCount: m.tone === 'muted' ? 0 : 1,
                    officialSource: m.id !== 'finance-net' && m.tone !== 'muted',
                    isEstimate: m.id === 'finance-net',
                    isUnknown: m.value === copy.noData || m.value === copy.noShipSelected || m.value === copy.noActiveRoute,
                  }}
                />
              </div>
            </div>
          ))}
        </div>

        {/* Task 11 PR 4: First-run 30-second IMO onboarding + 3 live public AIS ships (disappear once own ship exists) */}
        {fleetVessels.length === 0 && onShipOnboarded && (
          <FirstRunImoOnboardingCard
            onShipOnboarded={onShipOnboarded}
            prefillImo={prefillPublicImo}
          />
        )}
        {fleetVessels.length === 0 && (
          <PublicLiveAisFleetStrip
            ownFleetCount={fleetVessels.length}
            onInspectPublicImo={(imo) => setPrefillPublicImo(imo)}
          />
        )}

        {/* Main 2-Column Split on Desktop (Wide Layout) / Single-Column Card Stack on Mobile */}
        <div className="caelus-bugun-main-grid">
          {/* Left / Primary: Ranked Situation Cards Stack (Swipeable on Touch/Mobile) */}
          <div
            data-testid="bugun-situation-stack"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              minWidth: 0,
            }}
          >
            {orderedCards.length === 0 ? (
              <div
                data-testid="bugun-calm-empty-card"
                style={{
                  background: 'var(--caelus-surface)',
                  border: '1px solid var(--caelus-border-subtle)',
                  borderLeft: '3px solid var(--caelus-accent-cyan, #2DD4BF)',
                  padding: '16px',
                  borderRadius: '0px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <CheckCircle2 size={16} style={{ color: 'var(--caelus-accent-cyan, #2DD4BF)', flexShrink: 0 }} />
                  <strong style={{ fontSize: '14px', color: 'var(--caelus-ink-primary)' }}>
                    {copy.calmHeadline}
                  </strong>
                </div>
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--caelus-ink-secondary)', lineHeight: 1.5 }}>
                  {copy.calmReason}
                </p>
                <div>
                  <button
                    type="button"
                    data-testid="bugun-calm-primary-action"
                    className="caelus-btn-ghost"
                    onClick={() => onSituationAction(resolveCalmTarget())}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      height: '32px',
                      padding: '0 12px',
                      fontSize: '12.5px',
                      borderRadius: '0px',
                    }}
                  >
                    <span>{copy.calmCtaByRole[role]}</span>
                    <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            ) : (
              orderedCards.map((card) => {
                const sevStyle = resolveSeverityColors(card.severity, lighting);
                const evidenceOpen = Boolean(openEvidenceIds[card.id]);
                const isAck = Boolean(acknowledgedIds[card.id]);
                return (
                  <SwipeableSituationCard
                    key={card.id}
                    cardId={card.id}
                    acknowledged={isAck}
                    onSwipePrimary={() => onSituationAction(card.action)}
                    onSwipeToggleAck={() => toggleCardAck(card.id)}
                  >
                    <article
                      data-testid="bugun-situation-card"
                      data-card-id={card.id}
                      data-severity={card.severity}
                      data-category={card.category}
                      data-acknowledged={isAck ? 'true' : 'false'}
                      style={{
                        background: 'var(--caelus-surface)',
                        border: '1px solid var(--caelus-border-subtle)',
                        borderLeft: `3px solid ${sevStyle.border}`,
                        padding: '14px 16px',
                        borderRadius: '0px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                        }}
                      >
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <span
                            className="caelus-telemetry-num"
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              letterSpacing: '0.08em',
                              padding: '2px 6px',
                              color: sevStyle.fg,
                              background: sevStyle.bg,
                              border: `1px solid ${sevStyle.border}`,
                              borderRadius: '0px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                            }}
                          >
                            {card.severity !== 'action' && <AlertTriangle size={11} />}
                            <span>{copy.severityLabels[card.severity]}</span>
                          </span>
                          {isAck && (
                            <span
                              data-testid={`bugun-card-ack-badge-${card.id}`}
                              className="caelus-telemetry-num"
                              style={{
                                fontSize: '10.5px',
                                fontWeight: 700,
                                padding: '2px 6px',
                                border: '1px solid var(--caelus-border-strong)',
                                color: 'var(--caelus-ink-secondary)',
                              }}
                            >
                              {mobileCopy.acknowledgedBadge}
                            </span>
                          )}
                        </div>
                        <span
                          className="caelus-telemetry-num"
                          style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)' }}
                        >
                          {card.evidence.ruleId}
                        </span>
                      </div>

                      <div
                        data-testid="bugun-card-headline"
                        style={{
                          fontSize: '14px',
                          fontWeight: 700,
                          color: 'var(--caelus-ink-primary)',
                          lineHeight: 1.35,
                        }}
                      >
                        {card.headline}
                      </div>

                      <p
                        data-testid="bugun-card-reason"
                        style={{
                          margin: 0,
                          fontSize: '13px',
                          color: 'var(--caelus-ink-secondary)',
                          lineHeight: 1.45,
                        }}
                      >
                        {card.reason}
                      </p>

                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          paddingTop: '4px',
                        }}
                      >
                        <button
                          type="button"
                          data-testid="bugun-card-action"
                          className="caelus-btn-primary caelus-mobile-touch-btn"
                          onClick={() => onSituationAction(card.action)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            minHeight: '34px',
                            padding: '0 12px',
                            fontSize: '12px',
                            fontWeight: 700,
                            borderRadius: '0px',
                          }}
                        >
                          <span>{card.actionLabel}</span>
                          <ArrowRight size={13} />
                        </button>

                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <button
                            type="button"
                            data-testid={`bugun-card-ack-${card.id}`}
                            aria-pressed={isAck}
                            className="caelus-btn-ghost"
                            onClick={() => toggleCardAck(card.id)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              minHeight: '30px',
                              padding: '0 9px',
                              fontSize: '11.5px',
                              borderRadius: '0px',
                            }}
                          >
                            <span>{isAck ? mobileCopy.swipeRestoreBtn : mobileCopy.swipeAckBtn}</span>
                          </button>

                          <button
                            type="button"
                            data-testid="bugun-card-evidence-btn"
                            aria-expanded={evidenceOpen}
                            className="caelus-btn-ghost"
                            onClick={() => toggleEvidence(card.id)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              minHeight: '30px',
                              padding: '0 10px',
                              fontSize: '12px',
                              borderRadius: '0px',
                            }}
                          >
                            <FileSearch size={12} />
                            <span>{evidenceOpen ? copy.evidenceHide : copy.evidenceShow}</span>
                          </button>
                        </div>
                      </div>

                      {evidenceOpen && (
                        <div
                          data-testid="bugun-card-evidence-drawer"
                          className="caelus-telemetry-num"
                          style={{
                            marginTop: '4px',
                            padding: '8px 10px',
                            background: 'var(--caelus-canvas)',
                            border: '1px solid var(--caelus-border-subtle)',
                            fontSize: '11.5px',
                            color: 'var(--caelus-ink-secondary)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '3px',
                            overflowWrap: 'anywhere',
                          }}
                        >
                          <div>{`${copy.evidenceRuleLabel}: ${card.evidence.ruleId}`}</div>
                          <div>{`${copy.evidenceSourceLabel}: ${card.evidence.sourceLabel} (${card.evidence.sourceUrl})`}</div>
                          <div>{`${copy.evidenceObservedLabel}: ${formatUserTimestamp(card.evidence.observedUtc, locale, regionalPrefs.timeZoneMode, activeWeatherCoords)}`}</div>
                        </div>
                      )}
                    </article>
                  </SwipeableSituationCard>
                );
              })
            )}
          </div>

          {/* Right: 1-Minute Morning Brief (Cached 1x/day + Optional Web Speech API) */}
          <aside
            data-testid="bugun-morning-brief"
            aria-label={copy.morningBriefTitle}
            style={{
              background: 'var(--caelus-surface)',
              border: '1px solid var(--caelus-border-strong)',
              borderTop: '2px solid var(--caelus-gold, #C4A66F)',
              padding: '16px',
              borderRadius: '0px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              minWidth: 0,
            }}
          >
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                <Sparkles size={14} style={{ color: 'var(--caelus-gold, #C4A66F)', flexShrink: 0 }} />
                <span
                  className="caelus-telemetry-num"
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: 'var(--caelus-gold-text, #F5E7C6)',
                  }}
                >
                  {copy.morningBriefTitle}
                </span>
              </div>

              <button
                type="button"
                data-testid="bugun-brief-speak-btn"
                aria-label={copy.speakAria}
                aria-pressed={speaking}
                disabled={!speechSupported}
                title={speechSupported ? copy.speakAria : copy.speakUnsupported}
                onClick={handleToggleSpeech}
                className="caelus-btn-ghost"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  height: '30px',
                  padding: '0 10px',
                  fontSize: '12px',
                  borderRadius: '0px',
                }}
              >
                {speaking ? <Square size={12} /> : <Volume2 size={13} />}
                <span>{speaking ? copy.speakStop : copy.speakStart}</span>
              </button>
            </div>

            <p
              data-testid="bugun-morning-brief-text"
              style={{
                margin: 0,
                fontSize: '13.5px',
                lineHeight: 1.6,
                color: 'var(--caelus-ink-primary)',
              }}
            >
              {displayedBriefText}
            </p>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                paddingTop: '8px',
                borderTop: '1px solid var(--caelus-border-subtle)',
                fontSize: '11.5px',
                color: 'var(--caelus-ink-muted)',
              }}
            >
              <span data-testid="bugun-brief-cache-badge" className="caelus-telemetry-num">
                {brief?.cached
                  ? copy.morningBriefCachedBadge
                  : brief?.source === 'workers_ai'
                    ? copy.morningBriefLiveBadge
                    : copy.morningBriefDeterministicBadge}
              </span>
              <span className="caelus-telemetry-num">{todayIso}</span>
            </div>

            {brief?.quotaFallback && (
              <div style={{ fontSize: '11.5px', color: 'var(--caelus-ink-secondary)' }}>
                {copy.morningBriefQuotaFallbackNote}
              </div>
            )}
          </aside>
        </div>
      </div>
    </section>
  );
};
