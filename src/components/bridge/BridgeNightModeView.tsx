/**
 * CAELUS Task 11 PR 6 — Reusable Red-Light Bridge Night Mode Component.
 *
 * Single cross-platform component designed for:
 *   - Web responsive desktop & mobile (Task 11 PR 6)
 *   - Tauri 2 Windows / Linux / Android native shell (Task 12, via `isNativeDesktop`,
 *     `alwaysOnTop`, and `onToggleAlwaysOnTop`)
 *   - Captain Voice Mode plug-in slot (Prompt 24, via `captainVoiceSlot`)
 *
 * Features:
 *   - Pure #000000 canvas + 625 nm red-light phosphor palette preserving night vision
 *   - Large gloved/touch targets (minHeight >= 56px, 0px sharp geometry)
 *   - Configurable brightness dimmer + automatic idle dimming (instant touch/key wake)
 *   - Full-screen API toggle
 *   - Explicit IACS UR E26/E27 air-gap guarantee (never connects to ECDIS or ship OT networks)
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Compass,
  ExternalLink,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Pin,
  Plus,
  ShieldAlert,
  Ship,
  Sparkles,
  SunDim,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { pickLocaleText } from '../../i18n/activeLocale';
import { readBrowserFeatureFlags } from '../../domain/flags/featureFlags';
import { MOBILE_BRIDGE_COPY_BY_LOCALE } from '../../domain/mobile/mobileBridgeCopy';
import { isAndroidTauriRuntime } from '../../platform/mobilePlatform';
import {
  applyBridgeNightToDom,
  BRIDGE_NIGHT_AIRGAP_INVARIANT,
  readBridgeNightPrefs,
  resolveBridgeRedPhosphor,
  writeBridgeNightPrefs,
  type BridgeNightPrefs,
} from '../../theme/bridgeNightMode';

export interface BridgeNightTelemetrySnapshot {
  readonly vesselName: string | null;
  readonly vesselImo: string | null;
  readonly corridorLabel: string | null;
  readonly distanceLabel: string | null;
  readonly speedLabel: string | null;
  readonly courseDeg: number | null;
  readonly windLabel: string | null;
  readonly waveLabel: string | null;
  readonly visibilityLabel: string | null;
  readonly ukcMarginLabel: string | null;
  readonly nextPortLabel: string | null;
  readonly clockLabel: string;
  readonly clockZoneLabel: string;
  readonly weatherObservedLabel: string | null;
  readonly weatherSourceLabel: string | null;
  readonly activeAlertCount: number;
  readonly topAlertHeadline: string | null;
}

export interface BridgeNightModeViewProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly telemetry: BridgeNightTelemetrySnapshot;
  readonly onNavigateDomain?: (domain: 'globe' | 'fleet' | 'ports_authorities' | 'assistant') => void;
  /** Task 12 / C2.1 / C2.2 Tauri 2 native window integration hooks (optional on web) */
  readonly isNativeDesktop?: boolean;
  readonly alwaysOnTop?: boolean;
  readonly onToggleAlwaysOnTop?: (next: boolean) => void;
  readonly isFullscreen?: boolean;
  readonly onToggleFullscreen?: () => void;
  readonly onOpenSeparateWindow?: () => void;
  readonly isStandaloneWindow?: boolean;
  /** Epoch ms of the most recent live telemetry snapshot (shows 60 s staleness banner if exceeded) */
  readonly telemetryReceivedAtMs?: number | null;
  /** Optional deterministic current time override in ms for unit testing staleness */
  readonly nowMsOverride?: number;
  /** Prompt 24 Captain Voice Mode plug-in slot (optional) */
  readonly captainVoiceSlot?: React.ReactNode;
  /** Optional override in milliseconds for deterministic auto-dim testing */
  readonly idleTimeoutMs?: number;
}

export const BridgeNightModeView: React.FC<BridgeNightModeViewProps> = ({
  open,
  onClose,
  telemetry,
  onNavigateDomain,
  isNativeDesktop = false,
  alwaysOnTop = false,
  onToggleAlwaysOnTop,
  isFullscreen: isFullscreenProp,
  onToggleFullscreen,
  onOpenSeparateWindow,
  isStandaloneWindow = false,
  telemetryReceivedAtMs = null,
  nowMsOverride,
  captainVoiceSlot,
  idleTimeoutMs,
}) => {
  const { locale } = useI18n();
  const copy = MOBILE_BRIDGE_COPY_BY_LOCALE[locale] ?? MOBILE_BRIDGE_COPY_BY_LOCALE.en;
  const isAndroidNative = isAndroidTauriRuntime();
  const nativeControlsActive = Boolean(
    isNativeDesktop && !isAndroidNative && readBrowserFeatureFlags().native_bridge
  );

  const [prefs, setPrefs] = useState<BridgeNightPrefs>(() => readBridgeNightPrefs());
  const [isAutoDimmed, setIsAutoDimmed] = useState(false);
  const [domFullscreen, setDomFullscreen] = useState(false);
  const [staleClockMs, setStaleClockMs] = useState<number>(() => nowMsOverride ?? Date.now());
  const effectiveFullscreen =
    nativeControlsActive && typeof isFullscreenProp === 'boolean'
      ? isFullscreenProp
      : domFullscreen;

  // Live 1-second staleness check while tracking external telemetry timestamps
  useEffect(() => {
    if (!open || typeof telemetryReceivedAtMs !== 'number' || typeof nowMsOverride === 'number') {
      return;
    }
    setStaleClockMs(Date.now());
    const id = window.setInterval(() => setStaleClockMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open, telemetryReceivedAtMs, nowMsOverride]);

  // Sync html[data-bridge-night="true"] while active
  useEffect(() => {
    applyBridgeNightToDom(open);
    return () => {
      applyBridgeNightToDom(false);
    };
  }, [open]);

  // Listen to native Fullscreen API state changes
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncFs = () => setDomFullscreen(Boolean(document.fullscreenElement));
    syncFs();
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);

  // Esc key closes Bridge Night Mode cleanly
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Automatic idle dimming with instant wake on any pointer/touch/key interaction
  useEffect(() => {
    if (!open || !prefs.autoDimEnabled) {
      setIsAutoDimmed(false);
      return;
    }
    const timeoutMs =
      typeof idleTimeoutMs === 'number' && idleTimeoutMs > 0
        ? idleTimeoutMs
        : prefs.autoDimSeconds * 1000;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const resetIdleTimer = () => {
      setIsAutoDimmed(false);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setIsAutoDimmed(true);
      }, timeoutMs);
    };

    resetIdleTimer();
    window.addEventListener('pointerdown', resetIdleTimer, { passive: true });
    window.addEventListener('pointermove', resetIdleTimer, { passive: true });
    window.addEventListener('keydown', resetIdleTimer);
    window.addEventListener('touchstart', resetIdleTimer, { passive: true });

    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('pointerdown', resetIdleTimer);
      window.removeEventListener('pointermove', resetIdleTimer);
      window.removeEventListener('keydown', resetIdleTimer);
      window.removeEventListener('touchstart', resetIdleTimer);
    };
  }, [open, prefs.autoDimEnabled, prefs.autoDimSeconds, idleTimeoutMs]);

  const updatePrefs = useCallback((patch: Partial<BridgeNightPrefs>) => {
    setPrefs(writeBridgeNightPrefs(patch));
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    if (typeof document === 'undefined') return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setDomFullscreen(false);
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        setDomFullscreen(true);
      }
    } catch {
      // Graceful fallback in headless or sandboxed contexts where Fullscreen API is blocked
      setDomFullscreen((prev) => !prev);
    }
  }, []);

  const phosphor = useMemo(
    () => resolveBridgeRedPhosphor(prefs.brightnessPct, isAutoDimmed),
    [prefs.brightnessPct, isAutoDimmed]
  );

  if (!open) return null;

  const noData = copy.bridgeNoData;
  const speedCourseVal =
    telemetry.speedLabel || telemetry.courseDeg !== null
      ? `${telemetry.speedLabel ?? noData} · ${telemetry.courseDeg !== null ? `${Math.round(telemetry.courseDeg)}°` : noData}`
      : noData;
  const seaStateVal =
    telemetry.windLabel || telemetry.waveLabel
      ? `${telemetry.windLabel ?? noData} · ${telemetry.waveLabel ?? noData}`
      : noData;
  const visUkcVal =
    telemetry.visibilityLabel || telemetry.ukcMarginLabel
      ? `${telemetry.visibilityLabel ?? noData} · ${telemetry.ukcMarginLabel ?? noData}`
      : noData;

  const nativeAlwaysOnTopLabel = alwaysOnTop
    ? pickLocaleText(
        {
          tr: 'Üstte tut: Açık',
          en: 'Always on top: On',
          el: 'Πάντα στην κορυφή: Ναι',
          fr: 'Toujours au premier plan : Oui',
        },
        locale
      )
    : pickLocaleText(
        {
          tr: 'Üstte tut',
          en: 'Always on top',
          el: 'Πάντα στην κορυφή',
          fr: 'Toujours au premier plan',
        },
        locale
      );

  const nativeFullscreenLabel = effectiveFullscreen
    ? pickLocaleText(
        {
          tr: 'Tam ekrandan çık',
          en: 'Exit fullscreen',
          el: 'Έξοδος πλήρους οθόνης',
          fr: 'Quitter le plein écran',
        },
        locale
      )
    : pickLocaleText(
        {
          tr: 'Tam ekran',
          en: 'Fullscreen',
          el: 'Πλήρης οθόνη',
          fr: 'Plein écran',
        },
        locale
      );

  const nativeSeparateWindowLabel = pickLocaleText(
    {
      tr: 'Ayrı pencerede aç',
      en: 'Open in separate window',
      el: 'Άνοιγμα σε ξεχωριστό παράθυρο',
      fr: 'Ouvrir dans une fenêtre dédiée',
    },
    locale
  );

  const effectiveNowMs = typeof nowMsOverride === 'number' ? nowMsOverride : staleClockMs;
  const staleElapsedMs =
    typeof telemetryReceivedAtMs === 'number' && Number.isFinite(telemetryReceivedAtMs)
      ? Math.max(0, effectiveNowMs - telemetryReceivedAtMs)
      : null;
  const staleElapsedSecs = staleElapsedMs !== null ? Math.floor(staleElapsedMs / 1000) : null;
  const isTelemetryStale = staleElapsedMs !== null && staleElapsedMs > 60_000;
  const staleWarningText =
    staleElapsedSecs !== null
      ? pickLocaleText(
          {
            tr: `Telemetri verisi gecikti — son güncelleme ${staleElapsedSecs} sn önce`,
            en: `Telemetry stale — last update ${staleElapsedSecs}s ago`,
            el: `Παλαιά τηλεμετρία — τελευταία ενημέρωση πριν ${staleElapsedSecs} δευτ.`,
            fr: `Télémétrie ancienne — dernière mise à jour il y a ${staleElapsedSecs} s`,
          },
          locale
        )
      : '';

  const nativeControlStyle = (pressed: boolean): React.CSSProperties => ({
    background: pressed ? '#240404' : '#060000',
    color: '#ff6a4d',
    borderColor: pressed ? '#ff6a4d' : phosphor.borderStrong,
    borderRadius: '0px',
    fontSize: '14px',
    minHeight: '56px',
  });

  return (
    <section
      className="caelus-bridge-night-overlay"
      data-testid="bridge-night-mode-overlay"
      data-auto-dimmed={isAutoDimmed ? 'true' : 'false'}
      data-fullscreen={effectiveFullscreen ? 'true' : 'false'}
      data-ecdis-connected={String(BRIDGE_NIGHT_AIRGAP_INVARIANT.connectsToEcdis)}
      data-ot-connected={String(BRIDGE_NIGHT_AIRGAP_INVARIANT.connectsToOtNetwork)}
      data-native-desktop={nativeControlsActive ? 'true' : 'false'}
      data-standalone-window={isStandaloneWindow ? 'true' : 'false'}
      role="dialog"
      aria-modal="true"
      aria-label={copy.bridgeDialogAria}
      style={{ color: phosphor.primaryText }}
    >
      {/* Top Bridge Header: Sacred Logo (red-filtered only via CSS), Title, Live Clock & Air-Gap Seal */}
      <header
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          paddingBottom: '12px',
          borderBottom: `1px solid ${phosphor.borderStrong}`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
          <img
            src="/brand/caelus-logo.svg"
            alt="CAELUS"
            width={34}
            height={34}
            style={{
              display: 'block',
              borderRadius: '0px',
              filter: 'sepia(1) hue-rotate(-50deg) saturate(4) brightness(0.85)',
              flexShrink: 0,
            }}
          />
          <div style={{ minWidth: 0 }}>
            <div
              className="caelus-telemetry-num"
              style={{
                fontSize: '15px',
                fontWeight: 700,
                letterSpacing: '0.16em',
                color: phosphor.primaryText,
              }}
            >
              {copy.bridgeTitle}
            </div>
            <div style={{ fontSize: '12px', color: phosphor.secondaryText }}>
              {isAutoDimmed ? copy.bridgeDimmedStatus : copy.bridgeSubtitle}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
          <div
            data-testid="bridge-night-clock"
            className="caelus-telemetry-num"
            style={{
              padding: '8px 12px',
              border: `1px solid ${phosphor.borderStrong}`,
              background: '#0A0101',
              fontSize: '15px',
              fontWeight: 700,
              color: phosphor.primaryText,
            }}
          >
            {`${telemetry.clockLabel} ${telemetry.clockZoneLabel}`}
          </div>

          <button
            type="button"
            data-testid="bridge-night-exit-btn"
            className="caelus-bridge-touch-btn caelus-bridge-touch-btn-exit"
            onClick={onClose}
          >
            <X size={18} />
            <span>{copy.bridgeExitBtn}</span>
          </button>
        </div>
      </header>

      {/* Mandatory IACS UR E26/E27 Air-Gap Notice */}
      <div
        data-testid="bridge-night-airgap-notice"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          padding: '10px 14px',
          background: '#0A0101',
          border: `1px solid ${phosphor.borderStrong}`,
          fontSize: '12.5px',
        }}
      >
        <span
          className="caelus-telemetry-num"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontWeight: 700, color: phosphor.primaryText }}
        >
          <ShieldAlert size={15} />
          <span>{copy.bridgeAirgapBadge}</span>
        </span>
        <span style={{ color: phosphor.secondaryText }}>{copy.bridgeAirgapDetail}</span>
      </div>

      {/* C2.2 60-second telemetry staleness banner */}
      {isTelemetryStale && staleElapsedSecs !== null && (
        <div
          role="status"
          data-testid="bridge-telemetry-stale"
          data-stale-secs={String(staleElapsedSecs)}
          className="caelus-telemetry-num"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 14px',
            background: '#1C0303',
            border: '1px solid #FF6A4D',
            borderRadius: '0px',
            color: '#FF6A4D',
            fontSize: '13.5px',
            fontWeight: 700,
          }}
        >
          <AlertTriangle size={16} />
          <span>{staleWarningText}</span>
        </div>
      )}

      {/* Real-Data Bridge Telemetry Grid */}
      <div className="caelus-bridge-night-grid" data-testid="bridge-night-telemetry-grid">
        <div className="caelus-bridge-tile" style={{ borderColor: phosphor.borderStrong }}>
          <span className="caelus-bridge-tile-label">{copy.bridgeVesselTile}</span>
          <span className="caelus-bridge-tile-value caelus-telemetry-num" style={{ color: phosphor.primaryText }}>
            {telemetry.vesselName ?? noData}
          </span>
          <span className="caelus-bridge-tile-sub caelus-telemetry-num">
            {telemetry.vesselImo ? `IMO ${telemetry.vesselImo}` : noData}
          </span>
        </div>

        <div className="caelus-bridge-tile" style={{ borderColor: phosphor.borderStrong }}>
          <span className="caelus-bridge-tile-label">{copy.bridgeCorridorTile}</span>
          <span className="caelus-bridge-tile-value caelus-telemetry-num" style={{ color: phosphor.primaryText }}>
            {telemetry.corridorLabel ?? noData}
          </span>
          <span className="caelus-bridge-tile-sub caelus-telemetry-num">
            {telemetry.distanceLabel ?? telemetry.nextPortLabel ?? noData}
          </span>
        </div>

        <div className="caelus-bridge-tile" style={{ borderColor: phosphor.borderStrong }}>
          <span className="caelus-bridge-tile-label">{copy.bridgeSpeedCourseTile}</span>
          <span className="caelus-bridge-tile-value caelus-telemetry-num" style={{ color: phosphor.primaryText }}>
            {speedCourseVal}
          </span>
          <span className="caelus-bridge-tile-sub">
            {telemetry.nextPortLabel ?? noData}
          </span>
        </div>

        <div className="caelus-bridge-tile" style={{ borderColor: phosphor.borderStrong }}>
          <span className="caelus-bridge-tile-label">{copy.bridgeSeaStateTile}</span>
          <span className="caelus-bridge-tile-value caelus-telemetry-num" style={{ color: phosphor.primaryText }}>
            {seaStateVal}
          </span>
          <span className="caelus-bridge-tile-sub">
            {telemetry.weatherObservedLabel
              ? `${copy.bridgeLastObserved}: ${telemetry.weatherObservedLabel}${telemetry.weatherSourceLabel ? ` · ${telemetry.weatherSourceLabel}` : ''}`
              : noData}
          </span>
        </div>

        <div className="caelus-bridge-tile" style={{ borderColor: phosphor.borderStrong }}>
          <span className="caelus-bridge-tile-label">{copy.bridgeVisibilityUkcTile}</span>
          <span className="caelus-bridge-tile-value caelus-telemetry-num" style={{ color: phosphor.primaryText }}>
            {visUkcVal}
          </span>
          <span className="caelus-bridge-tile-sub">{copy.bridgeActiveStatus}</span>
        </div>

        <div className="caelus-bridge-tile" style={{ borderColor: phosphor.borderStrong }}>
          <span className="caelus-bridge-tile-label">{copy.bridgeAlertsTile}</span>
          <span className="caelus-bridge-tile-value caelus-telemetry-num" style={{ color: phosphor.primaryText }}>
            {telemetry.activeAlertCount > 0
              ? copy.bridgeAlertsCount(telemetry.activeAlertCount)
              : copy.bridgeNoActiveAlerts}
          </span>
          <span className="caelus-bridge-tile-sub" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            {telemetry.activeAlertCount > 0 && <AlertTriangle size={13} />}
            <span>{telemetry.topAlertHeadline ?? copy.bridgeNoActiveAlerts}</span>
          </span>
        </div>
      </div>

      {/* Large Touch Bridge Controls: Brightness Dimmer, Auto-Dim, Fullscreen & Optional Native Always-on-Top */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          padding: '14px',
          background: '#0A0101',
          border: `1px solid ${phosphor.borderStrong}`,
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'auto minmax(120px, 1fr) auto',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <button
            type="button"
            data-testid="bridge-night-dim-down-btn"
            aria-label={copy.bridgeDimDownAria}
            className="caelus-bridge-touch-btn"
            onClick={() => updatePrefs({ brightnessPct: prefs.brightnessPct - 10 })}
          >
            <Minus size={18} />
          </button>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
            <span
              className="caelus-telemetry-num"
              style={{ fontSize: '12px', fontWeight: 700, color: phosphor.primaryText }}
            >
              {`${copy.bridgeBrightnessLabel}: ${prefs.brightnessPct}%`}
            </span>
            <input
              type="range"
              min={35}
              max={100}
              step={5}
              value={prefs.brightnessPct}
              data-testid="bridge-night-dim-slider"
              aria-label={copy.bridgeBrightnessLabel}
              className="caelus-bridge-slider"
              onChange={(e) => updatePrefs({ brightnessPct: Number(e.target.value) })}
            />
          </label>

          <button
            type="button"
            data-testid="bridge-night-dim-up-btn"
            aria-label={copy.bridgeDimUpAria}
            className="caelus-bridge-touch-btn"
            onClick={() => updatePrefs({ brightnessPct: prefs.brightnessPct + 10 })}
          >
            <Plus size={18} />
          </button>
        </div>

        <div className="caelus-bridge-controls-grid">
          <button
            type="button"
            data-testid="bridge-night-autodim-btn"
            aria-pressed={prefs.autoDimEnabled}
            className="caelus-bridge-touch-btn"
            onClick={() => updatePrefs({ autoDimEnabled: !prefs.autoDimEnabled })}
          >
            <SunDim size={18} />
            <span>{prefs.autoDimEnabled ? copy.bridgeAutoDimOn : copy.bridgeAutoDimOff}</span>
          </button>

          <button
            type="button"
            data-testid="bridge-night-fullscreen-btn"
            data-native-control={nativeControlsActive && onToggleFullscreen ? 'fullscreen' : undefined}
            data-fullscreen-mode={nativeControlsActive && onToggleFullscreen ? 'native' : 'web'}
            aria-pressed={effectiveFullscreen}
            className="caelus-bridge-touch-btn"
            style={nativeControlsActive ? nativeControlStyle(effectiveFullscreen) : undefined}
            onClick={() => {
              if (nativeControlsActive && onToggleFullscreen) {
                onToggleFullscreen();
              } else {
                void handleToggleFullscreen();
              }
            }}
          >
            {effectiveFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            <span>
              {nativeControlsActive
                ? nativeFullscreenLabel
                : effectiveFullscreen
                  ? copy.bridgeFullscreenExit
                  : copy.bridgeFullscreenEnter}
            </span>
          </button>

          {nativeControlsActive && onToggleAlwaysOnTop && (
            <button
              type="button"
              data-testid="bridge-night-always-on-top-btn"
              data-native-control="always-on-top"
              aria-pressed={alwaysOnTop}
              className="caelus-bridge-touch-btn"
              style={nativeControlStyle(alwaysOnTop)}
              onClick={() => onToggleAlwaysOnTop(!alwaysOnTop)}
            >
              <Pin size={18} />
              <span>{nativeAlwaysOnTopLabel}</span>
            </button>
          )}

          {nativeControlsActive && onOpenSeparateWindow && !isStandaloneWindow && (
            <button
              type="button"
              data-testid="bridge-night-open-separate-window-btn"
              data-native-control="separate-window"
              className="caelus-bridge-touch-btn"
              style={nativeControlStyle(false)}
              onClick={onOpenSeparateWindow}
            >
              <ExternalLink size={18} />
              <span>{nativeSeparateWindowLabel}</span>
            </button>
          )}
        </div>
      </div>

      {/* Prompt 24 Plug-in Slot for Captain Voice Mode */}
      {captainVoiceSlot && (
        <div
          data-testid="bridge-night-voice-slot"
          style={{
            padding: '14px',
            background: '#0A0101',
            border: `1px solid ${phosphor.borderStrong}`,
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <span className="caelus-bridge-tile-label">{copy.bridgeVoiceSlotTitle}</span>
          {captainVoiceSlot}
        </div>
      )}

      {/* Large 56px Touch Navigation Tiles */}
      {onNavigateDomain && (
        <div className="caelus-bridge-nav-grid" data-testid="bridge-night-quick-nav">
          <button
            type="button"
            data-testid="bridge-night-nav-globe"
            className="caelus-bridge-touch-btn"
            onClick={() => {
              onNavigateDomain('globe');
              onClose();
            }}
          >
            <Compass size={18} />
            <span>{copy.bridgeQuickNavMap}</span>
          </button>
          <button
            type="button"
            data-testid="bridge-night-nav-fleet"
            className="caelus-bridge-touch-btn"
            onClick={() => {
              onNavigateDomain('fleet');
              onClose();
            }}
          >
            <Ship size={18} />
            <span>{copy.bridgeQuickNavShip}</span>
          </button>
          <button
            type="button"
            data-testid="bridge-night-nav-sefer"
            className="caelus-bridge-touch-btn"
            onClick={() => {
              onNavigateDomain('ports_authorities');
              onClose();
            }}
          >
            <Moon size={18} />
            <span>{copy.bridgeQuickNavPort}</span>
          </button>
          <button
            type="button"
            data-testid="bridge-night-nav-cekirdek"
            className="caelus-bridge-touch-btn"
            onClick={() => {
              onNavigateDomain('assistant');
              onClose();
            }}
          >
            <Sparkles size={18} />
            <span>{copy.bridgeQuickNavCore}</span>
          </button>
        </div>
      )}
    </section>
  );
};
