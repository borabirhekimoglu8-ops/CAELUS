import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookOpen, Box, Compass, FileText, ShieldCheck, Waves } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  LIGHTING_CHANGE_EVENT,
  readResolvedLightingThemeFromDom,
  type ResolvedLightingTheme,
} from '../../theme/caelusPalette';
import { OBJECTS_COPY_BY_LOCALE } from '../../domain/objects/objectsCopy';
import {
  evaluateCertificateRingState,
  resolveFlagPaletteStrip,
  type CertificateRingColor,
} from '../../domain/trust/trustModel';
import { loadShipCertificates } from '../../data/browserCertificateStore';
import { evaluatePortEntryPrecheck } from '../../domain/portEntry/portEntryPrecheck';
import { buildVoyageEtaUrl, fetchVoyageEta, type VoyageEtaResponse } from '../../data/voyageClient';
import { TrustDot } from '../ui/TrustDot';
import { SkeletonCard } from '../ui/SkeletonCard';
import { AskCoreContextButton, type CoreScreenContextPayload } from '../ui/AskCoreContextButton';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { FIRST_RUN_COPY } from '../../domain/onboarding/firstRunCopy';
import {
  FIRST_RUN_FIELD_ORDER,
  loadOnboardedShipMeta,
} from '../../domain/onboarding/firstRunModel';
import { FirstRunImoOnboardingCard } from '../onboarding/FirstRunImoOnboardingCard';
import {
  formatUserDepth,
  formatUserSpeed,
} from '../../domain/preferences/userRegionalPrefs';
import { useUserRegionalPrefs } from '../../domain/preferences/useUserRegionalPrefs';

export interface CanonicalShipSummary {
  readonly imo: string;
  readonly name: string;
  readonly flagIso2?: string | null;
  readonly shipType?: string | null;
  readonly loaMeters?: number | null;
  readonly beamMeters?: number | null;
  readonly draftMeters?: number | null;
}

export interface CanonicalShipPageCardProps {
  readonly ship: CanonicalShipSummary | null;
  readonly ownFleetCount?: number;
  readonly destinationUnlocode?: string | null;
  readonly destinationName?: string | null;
  readonly deckLogCount?: number;
  readonly pendingCoreShipQuery?: string | null;
  readonly onFocusTwinStage?: () => void;
  readonly onStartVoyage?: (imo?: string) => void;
  readonly onAskCore?: (context: CoreScreenContextPayload) => void;
  readonly onShipOnboarded?: (vessel: VerifiedImoVessel, elapsedMs: number) => void;
}

function ringStrokeColor(color: CertificateRingColor, lighting: ResolvedLightingTheme): string {
  const isDay = lighting === 'day';
  if (color === 'green') return isDay ? '#047857' : '#10B981';
  if (color === 'amber') return isDay ? '#B45309' : '#F59E0B';
  if (color === 'red') return isDay ? '#B91C1C' : '#EF4444';
  return isDay ? '#64748B' : '#94A3B8';
}

/**
 * Task 11 PR 3 — Canonical Ship Page header card mounted at the top of Filo (`FleetStudioView`).
 * Never mounts an additional WebGL canvas (`canvasCount <= 1` stays enforced with `FleetStudio3DRoom`).
 */
export const CanonicalShipPageCard: React.FC<CanonicalShipPageCardProps> = ({
  ship,
  ownFleetCount = 0,
  destinationUnlocode = null,
  destinationName = null,
  deckLogCount = 0,
  pendingCoreShipQuery = null,
  onFocusTwinStage,
  onStartVoyage,
  onAskCore,
  onShipOnboarded,
}) => {
  const { locale } = useI18n();
  const { prefs: regionalPrefs } = useUserRegionalPrefs();
  const copy = OBJECTS_COPY_BY_LOCALE[locale] ?? OBJECTS_COPY_BY_LOCALE.en;
  const onboardCopy = FIRST_RUN_COPY[locale] ?? FIRST_RUN_COPY.en;
  const [lighting, setLighting] = useState<ResolvedLightingTheme>(readResolvedLightingThemeFromDom);
  const [etaLoading, setEtaLoading] = useState(false);
  const [etaData, setEtaData] = useState<VoyageEtaResponse | null>(null);

  useEffect(() => {
    const onLight = () => setLighting(readResolvedLightingThemeFromDom());
    window.addEventListener(LIGHTING_CHANGE_EVENT, onLight);
    return () => window.removeEventListener(LIGHTING_CHANGE_EVENT, onLight);
  }, []);

  const validImo = ship?.imo && /^\d{7}$/.test(ship.imo) ? ship.imo : null;
  const targetPort = destinationUnlocode ? destinationUnlocode.toUpperCase() : null;

  useEffect(() => {
    if (!validImo || (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))) {
      setEtaData(null);
      setEtaLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setEtaLoading(true);
    void fetchVoyageEta(buildVoyageEtaUrl({ imo: validImo, unlocode: targetPort ?? undefined }), ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setEtaData(res);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setEtaData(null);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setEtaLoading(false);
      });
    return () => ctrl.abort();
  }, [validImo, targetPort]);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const certs = useMemo(() => (validImo ? loadShipCertificates(validImo) : []), [validImo]);
  const certRing = useMemo(() => evaluateCertificateRingState(certs, todayIso), [certs, todayIso]);
  const flagStrip = useMemo(() => resolveFlagPaletteStrip(ship?.flagIso2), [ship?.flagIso2]);
  const onboardMeta = useMemo(() => loadOnboardedShipMeta(validImo), [validImo]);
  const manualFieldKeys = useMemo(() => {
    if (!onboardMeta) return [];
    return FIRST_RUN_FIELD_ORDER.filter((k) => onboardMeta.fieldProvenance[k] === 'manual');
  }, [onboardMeta]);

  const readiness = useMemo(() => {
    if (!ship || !ship.loaMeters || !ship.beamMeters || !ship.draftMeters) {
      return { verdict: 'UNKNOWN_INPUT' as const, label: copy.shipReadinessUnknown, ruleCount: 0 };
    }
    const expired = certs.filter((c) => c.expiresOn !== null && c.expiresOn < todayIso);
    if (expired.length > 0) {
      return { verdict: 'NOT_ALLOWED' as const, label: copy.shipReadinessBlocked, ruleCount: expired.length };
    }
    // Only facts somebody gave. What is missing (berth limits, depth, tonnage) makes the answer "unknown",
    // never "allowed" against a berth invented to fit the ship.
    const res = evaluatePortEntryPrecheck({
      vessel: {
        imo: ship.imo,
        name: ship.name,
        loa_m: ship.loaMeters,
        beam_m: ship.beamMeters,
        draft_m: ship.draftMeters,
        ship_type: ship.shipType ?? null,
        gross_tonnage: onboardMeta?.grossTonnage ?? null,
        flag_iso2: ship.flagIso2 && /^[A-Z]{2}$/i.test(ship.flagIso2) ? ship.flagIso2 : null,
        certificates: certs.map((c) => ({ kind: c.kind, present: true, expires_on: c.expiresOn })),
      },
      port: {
        unlocode: targetPort,
        country_iso2: targetPort?.slice(0, 2) ?? null,
        berth_max_loa_m: null,
        berth_max_beam_m: null,
        depth_m: null,
        tide_m: null,
      },
      eta_date: todayIso,
      days_in_port: 1,
      forecast_at_eta: {
        hs_m: etaData?.seaAtShip?.waveHeightM ?? null,
        wind_kn: etaData?.seaAtShip?.windKn ?? null,
      },
    });
    if (res.verdict === 'NOT_ALLOWED') {
      return { verdict: res.verdict, label: copy.shipReadinessBlocked, ruleCount: res.violatedRuleIds.length };
    }
    if (res.verdict === 'UNKNOWN_INPUT') {
      return { verdict: res.verdict, label: copy.shipReadinessUnknown, ruleCount: res.missingFacts.length };
    }
    return { verdict: 'ALLOWED' as const, label: copy.shipReadinessAllowed, ruleCount: 0 };
  }, [ship, certs, targetPort, todayIso, etaData, onboardMeta, copy]);

  const circumference = 2 * Math.PI * 20;
  const strokeDashoffset = circumference * (1 - (certRing.totalCount > 0 ? Math.max(0.12, certRing.progressRatio) : 0));
  const strokeColor = ringStrokeColor(certRing.color, lighting);

  const effectivePos = etaData?.position ?? onboardMeta?.lastPosition ?? null;
  const posText = effectivePos
    ? `${effectivePos.lat.toFixed(3)}°, ${effectivePos.lon.toFixed(3)}°${
        typeof effectivePos.sogKn === 'number' ? ` · ${formatUserSpeed(effectivePos.sogKn, regionalPrefs)}` : ''
      }`
    : copy.shipPositionNone;
  const etaHours = etaData?.eta?.hours;
  const etaDisplay =
    typeof etaHours === 'number' && Number.isFinite(etaHours)
      ? `${etaHours.toFixed(1)} h`
      : copy.unknownText;
  const seaDisplay =
    etaData?.seaAtShip &&
    typeof etaData.seaAtShip.windKn === 'number' &&
    typeof etaData.seaAtShip.waveHeightM === 'number'
      ? `${formatUserSpeed(etaData.seaAtShip.windKn, regionalPrefs)} · ${formatUserDepth(etaData.seaAtShip.waveHeightM, regionalPrefs)}`
      : copy.noDataText;
  const hullDimsText =
    ship && (ship.loaMeters || ship.beamMeters || ship.draftMeters)
      ? [
          ship.loaMeters ? `LOA ${formatUserDepth(ship.loaMeters, regionalPrefs)}` : null,
          ship.beamMeters ? `B ${formatUserDepth(ship.beamMeters, regionalPrefs)}` : null,
          ship.draftMeters ? `T ${formatUserDepth(ship.draftMeters, regionalPrefs)}` : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : null;

  return (
    <section
      data-testid="canonical-ship-page"
      aria-label={copy.shipKicker}
      style={{
        width: '100%',
        background: 'var(--caelus-surface)',
        border: '1px solid var(--caelus-border-strong)',
        borderRadius: '0px',
        overflow: 'visible',
        marginBottom: '12px',
        flexShrink: 0,
      }}
    >
      {/* Thin 3-band Flag-Colour Strip */}
      <div
        data-testid="ship-flag-strip"
        data-flag-iso={ship?.flagIso2?.toUpperCase() || 'UNKNOWN'}
        aria-hidden="true"
        style={{
          height: '3px',
          width: '100%',
          display: 'grid',
          gridTemplateColumns: '1fr 1fr 1fr',
        }}
      >
        <span style={{ background: flagStrip[0] }} />
        <span style={{ background: flagStrip[1] }} />
        <span style={{ background: flagStrip[2] }} />
      </div>

      <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {/* Header Row */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div
              className="caelus-telemetry-num"
              style={{
                fontSize: '11px',
                fontWeight: 700,
                letterSpacing: '0.14em',
                color: 'var(--caelus-gold-text, #F5E7C6)',
              }}
            >
              {copy.shipKicker}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '10px', marginTop: '3px' }}>
              <h2
                style={{
                  margin: 0,
                  fontSize: '18px',
                  fontWeight: 700,
                  color: 'var(--caelus-ink-primary)',
                }}
              >
                {ship ? ship.name : copy.shipEmptyTitle}
              </h2>
              {validImo && (
                <span
                  className="caelus-telemetry-num"
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    color: 'var(--caelus-gold-text, #F5E7C6)',
                    border: '1px solid var(--caelus-border-strong)',
                    padding: '1px 6px',
                  }}
                >
                  {`IMO ${validImo}${ship?.flagIso2 ? ` · ${ship.flagIso2.toUpperCase()}` : ''}`}
                </span>
              )}
              {hullDimsText && (
                <span
                  data-testid="ship-hull-dims"
                  className="caelus-telemetry-num"
                  style={{
                    fontSize: '11.5px',
                    color: 'var(--caelus-ink-secondary)',
                  }}
                >
                  {hullDimsText}
                </span>
              )}
            </div>
            {!ship && ownFleetCount === 0 && onShipOnboarded ? (
              <div style={{ marginTop: '8px' }}>
                <FirstRunImoOnboardingCard compact onShipOnboarded={onShipOnboarded} />
              </div>
            ) : !ship ? (
              <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--caelus-ink-secondary)' }}>
                {copy.shipEmptySub}
              </p>
            ) : null}
            {onboardMeta && (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: '6px 10px',
                  marginTop: '6px',
                  fontSize: '11.5px',
                  color: 'var(--caelus-ink-secondary)',
                }}
              >
                {onboardMeta.grossTonnage && (
                  <span className="caelus-telemetry-num">
                    {`${onboardCopy.gtLabel}: ${onboardMeta.grossTonnage.toLocaleString()}`}
                  </span>
                )}
                {onboardMeta.buildYear && (
                  <span className="caelus-telemetry-num">
                    {`${onboardCopy.yearBuiltLabel}: ${onboardMeta.buildYear}`}
                  </span>
                )}
                <span
                  data-testid="first-run-elapsed-badge"
                  className="caelus-telemetry-num"
                  style={{
                    padding: '1px 6px',
                    border: '1px solid rgba(45, 212, 191, 0.45)',
                    color: 'var(--caelus-accent-cyan, #2DD4BF)',
                  }}
                >
                  {onboardCopy.elapsedBadge((onboardMeta.onboardingElapsedMs / 1000).toFixed(1))}
                </span>
                {manualFieldKeys.length > 0 && (
                  <span
                    data-testid="ship-manual-tags"
                    data-provenance="manual"
                    style={{
                      padding: '1px 6px',
                      border: '1px solid rgba(245, 158, 11, 0.55)',
                      color: '#F59E0B',
                    }}
                  >
                    {`${onboardCopy.manualTag}: ${manualFieldKeys.map((k) => onboardCopy.fieldLabels[k]).join(', ')}`}
                  </span>
                )}
              </div>
            )}
            {pendingCoreShipQuery && (
              <div
                data-testid="ship-pending-query-banner"
                style={{
                  marginTop: '6px',
                  fontSize: '12px',
                  color: 'var(--caelus-accent-cyan, #2DD4BF)',
                }}
              >
                {copy.shipPendingQueryNote(pendingCoreShipQuery)}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
            {onAskCore && (
              <AskCoreContextButton
                context={{
                  screenId: 'ship_page',
                  shipImo: validImo,
                  shipName: ship?.name ?? null,
                  portUnlocode: destinationUnlocode,
                  portName: destinationName,
                }}
                onAskCore={onAskCore}
              />
            )}
            {onFocusTwinStage && (
              <button
                type="button"
                data-testid="ship-focus-twin-btn"
                className="caelus-btn-ghost"
                onClick={onFocusTwinStage}
                style={{
                  height: '30px',
                  padding: '0 10px',
                  fontSize: '12px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  borderRadius: '0px',
                }}
              >
                <Box size={13} />
                <span>{copy.shipFocusTwinBtn}</span>
              </button>
            )}
            {onStartVoyage && (
              <button
                type="button"
                data-testid="ship-start-voyage-btn"
                className="caelus-btn-primary"
                onClick={() => onStartVoyage(validImo ?? undefined)}
                style={{
                  height: '30px',
                  padding: '0 12px',
                  fontSize: '12px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  borderRadius: '0px',
                }}
              >
                <span>{copy.shipStartVoyageBtn}</span>
                <ArrowRight size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Live Ship Card Grid: Position, Next Port/ETA, Sea State, Certificate Ring */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '10px',
          }}
        >
          {/* Position, ETA and sea state wait for the server; the certificates are on this device. */}
          {etaLoading ? (
            <SkeletonCard lines={2} minHeight="84px" />
          ) : (
            <>
            {/* 1. Position with source/age + TrustDot + Stale Disclosure */}
            <div
              style={{
                background: 'var(--caelus-canvas)',
                border: '1px solid var(--caelus-border-subtle)',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: 'var(--caelus-ink-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                <Compass size={12} />
                <span>{copy.shipPositionLabel}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                <span className="caelus-telemetry-num" style={{ fontSize: '13px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
                  {posText}
                </span>
                <TrustDot
                  evidence={{
                    sourceLabel: effectivePos ? effectivePos.source : 'AIS Feed',
                    sourceUrl: effectivePos?.sourceUrl ?? '/api/v1/voyage/eta',
                    observedUtc: effectivePos?.reportedAtUtc ?? null,
                    method: copy.methodAis,
                    confidencePct: effectivePos ? 85 : null,
                    sourceCount: effectivePos ? 1 : 0,
                    officialSource: Boolean(effectivePos && effectivePos.source !== 'manual'),
                    isUnknown: !effectivePos,
                  }}
                />
              </div>
            </div>

            {/* 2. Next Port & ETA */}
            <div
              style={{
                background: 'var(--caelus-canvas)',
                border: '1px solid var(--caelus-border-subtle)',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              <div style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                {`${copy.shipNextPortLabel} · ${copy.shipEtaLabel}`}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                <span className="caelus-telemetry-num" style={{ fontSize: '13px', fontWeight: 700, color: 'var(--caelus-accent-cyan, #2DD4BF)' }}>
                  {targetPort ? `${destinationName || targetPort} · ${etaDisplay}` : copy.unknownText}
                </span>
                <TrustDot
                  evidence={{
                    sourceLabel: 'CAELUS Sea-Lane ETA',
                    sourceUrl: '/api/v1/voyage/eta',
                    observedUtc: etaData?.computedAtUtc ?? null,
                    method: copy.methodSpeedBand,
                    confidencePct: typeof etaHours === 'number' ? 75 : null,
                    sourceCount: typeof etaHours === 'number' ? 1 : 0,
                    officialSource: false,
                    isEstimate: typeof etaHours === 'number',
                    isUnknown: typeof etaHours !== 'number',
                  }}
                />
              </div>
            </div>

            {/* 3. Live Sea State at Ship */}
            <div
              style={{
                background: 'var(--caelus-canvas)',
                border: '1px solid var(--caelus-border-subtle)',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: 'var(--caelus-ink-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                <Waves size={12} />
                <span>{copy.shipSeaStateLabel}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                <span className="caelus-telemetry-num" style={{ fontSize: '13px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
                  {seaDisplay}
                </span>
                <TrustDot
                  evidence={{
                    sourceLabel: 'CAELUS Weather',
                    sourceUrl: '/api/v1/sea-state',
                    observedUtc: etaData?.computedAtUtc ?? null,
                    method: copy.methodWeatherModel,
                    confidencePct: etaData?.seaAtShip ? 82 : null,
                    sourceCount: etaData?.seaAtShip ? 1 : 0,
                    officialSource: Boolean(etaData?.seaAtShip),
                    isUnknown: !etaData?.seaAtShip,
                  }}
                />
              </div>
            </div>
            </>
          )}

            {/* 4. Single Certificate Ring (green / amber / red / grey) */}
            <div
              data-testid="ship-certificate-ring"
              data-ring-color={certRing.color}
              style={{
                background: 'var(--caelus-canvas)',
                border: '1px solid var(--caelus-border-subtle)',
                padding: '10px 12px',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
              }}
            >
              <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true" style={{ flexShrink: 0 }}>
                <circle
                  cx="24"
                  cy="24"
                  r="20"
                  fill="none"
                  stroke="var(--caelus-border-subtle)"
                  strokeWidth="4"
                />
                <circle
                  cx="24"
                  cy="24"
                  r="20"
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth="4"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  transform="rotate(-90 24 24)"
                />
                <text
                  x="24"
                  y="28"
                  textAnchor="middle"
                  fill="var(--caelus-ink-primary)"
                  fontSize="12"
                  fontWeight="700"
                >
                  {certRing.totalCount}
                </text>
              </svg>
              <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--caelus-ink-muted)' }}>
                  {copy.shipCertRingTitle}
                </span>
                <span className="caelus-telemetry-num" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--caelus-ink-primary)' }}>
                  {certRing.totalCount === 0
                    ? copy.shipCertRingEmpty
                    : copy.shipCertRingSummary(certRing.validCount, certRing.expiringCount, certRing.expiredCount)}
                </span>
              </div>
            </div>
        </div>

        {/* Documents, Logbook & Port-Entry Readiness Strip */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '12px 20px',
            paddingTop: '8px',
            borderTop: '1px solid var(--caelus-border-subtle)',
            fontSize: '12px',
            color: 'var(--caelus-ink-secondary)',
          }}
        >
          <span className="caelus-telemetry-num" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <FileText size={13} />
            {`${copy.shipDocsLabel}: ${certs.length}`}
          </span>
          <span className="caelus-telemetry-num" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <BookOpen size={13} />
            {`${copy.shipLogbookLabel}: ${deckLogCount}`}
          </span>
          <span className="caelus-telemetry-num" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <ShieldCheck size={13} />
            <span>{`${copy.shipReadinessLabel}: ${readiness.label}`}</span>
            <TrustDot
              showStaleInline={false}
              evidence={{
                sourceLabel: 'CAELUS Z3 Situation Engine',
                sourceUrl: '/api/v1/port-entry/requirements',
                observedUtc: new Date().toISOString(),
                method: copy.methodZ3Precheck,
                confidencePct: readiness.verdict === 'UNKNOWN_INPUT' ? null : 95,
                sourceCount: readiness.verdict === 'UNKNOWN_INPUT' ? 0 : 1,
                officialSource: readiness.verdict !== 'UNKNOWN_INPUT',
                isUnknown: readiness.verdict === 'UNKNOWN_INPUT',
              }}
            />
          </span>
        </div>
      </div>
    </section>
  );
};
