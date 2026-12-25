/**
 * CAELUS C2.2 — Dedicated Dark/Red Standalone Bridge Window (`#/bridge-window`).
 *
 * Mounted ONLY when running inside Tauri 2 (`isTauriRuntime() && featureFlags.native_bridge`)
 * with hash `#/bridge-window`. Uses zero external HTTP calls (matching minimal
 * `capabilities/bridge.json`) and receives live telemetry via Tauri events + local state polling
 * with a 60-second staleness indicator.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  BridgeNightModeView,
  type BridgeNightTelemetrySnapshot,
} from './BridgeNightModeView';
import {
  closeNativeBridgeWindow,
  getNativeBridgeWindowState,
  getNativeWindowState,
  listenNativeBridgeTelemetry,
  readBridgeAlwaysOnTopPref,
  setNativeAlwaysOnTop,
  setNativeFullscreen,
} from '../../platform/nativeWindow';

function formatUtcClock(now: Date): string {
  return now.toISOString().slice(11, 19);
}

function emptyBridgeTelemetry(now: Date): BridgeNightTelemetrySnapshot {
  return {
    vesselName: null,
    vesselImo: null,
    corridorLabel: null,
    distanceLabel: null,
    speedLabel: null,
    courseDeg: null,
    windLabel: null,
    waveLabel: null,
    visibilityLabel: null,
    ukcMarginLabel: null,
    nextPortLabel: null,
    clockLabel: formatUtcClock(now),
    clockZoneLabel: 'UTC',
    weatherObservedLabel: null,
    weatherSourceLabel: null,
    activeAlertCount: 0,
    topAlertHeadline: null,
  };
}

function parseSnapshot(raw: unknown, now: Date): BridgeNightTelemetrySnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const str = (k: string): string | null => (typeof obj[k] === 'string' ? (obj[k] as string) : null);
  return {
    vesselName: str('vesselName'),
    vesselImo: str('vesselImo'),
    corridorLabel: str('corridorLabel'),
    distanceLabel: str('distanceLabel'),
    speedLabel: str('speedLabel'),
    courseDeg: typeof obj.courseDeg === 'number' && Number.isFinite(obj.courseDeg) ? obj.courseDeg : null,
    windLabel: str('windLabel'),
    waveLabel: str('waveLabel'),
    visibilityLabel: str('visibilityLabel'),
    ukcMarginLabel: str('ukcMarginLabel'),
    nextPortLabel: str('nextPortLabel'),
    clockLabel: str('clockLabel') ?? formatUtcClock(now),
    clockZoneLabel: str('clockZoneLabel') ?? 'UTC',
    weatherObservedLabel: str('weatherObservedLabel'),
    weatherSourceLabel: str('weatherSourceLabel'),
    activeAlertCount:
      typeof obj.activeAlertCount === 'number' && Number.isFinite(obj.activeAlertCount)
        ? obj.activeAlertCount
        : 0,
    topAlertHeadline: str('topAlertHeadline'),
  };
}

export const StandaloneBridgeWindow: React.FC = () => {
  const [clockNow, setClockNow] = useState<Date>(() => new Date());
  const [snapshot, setSnapshot] = useState<BridgeNightTelemetrySnapshot | null>(null);
  const [receivedAtMs, setReceivedAtMs] = useState<number | null>(null);
  const [alwaysOnTop, setAlwaysOnTop] = useState<boolean>(false);
  const [fullscreen, setFullscreen] = useState<boolean>(false);

  // Live 1-second fallback clock
  useEffect(() => {
    const id = window.setInterval(() => setClockNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Sync window pin/fullscreen flags on mount
  useEffect(() => {
    let alive = true;
    const preferredPin = readBridgeAlwaysOnTopPref();
    void (async () => {
      const state = await getNativeWindowState();
      if (!alive) return;
      setFullscreen(state.fullscreen);
      if (preferredPin && !state.alwaysOnTop) {
        const applied = await setNativeAlwaysOnTop(true, { persist: false });
        if (alive) setAlwaysOnTop(applied);
      } else {
        setAlwaysOnTop(state.alwaysOnTop);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Hydrate initial telemetry + subscribe to Tauri event + 10 s local poll fallback
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | null = null;

    const applyIncoming = (rawTelemetry: unknown, epochMs: number | null) => {
      if (!alive) return;
      const parsed = parseSnapshot(rawTelemetry, new Date());
      if (parsed) {
        setSnapshot(parsed);
        setReceivedAtMs(epochMs ?? Date.now());
      }
    };

    const pollLocalState = async () => {
      const state = await getNativeBridgeWindowState();
      if (!alive || !state) return;
      if (state.latestTelemetry) {
        applyIncoming(state.latestTelemetry, state.receivedAtEpochMs);
      }
    };

    void pollLocalState();
    void listenNativeBridgeTelemetry((payload) => {
      applyIncoming(payload.telemetry, payload.receivedAtEpochMs);
    }).then((fn) => {
      if (alive) unlisten = fn;
      else fn();
    });

    const pollId = window.setInterval(() => {
      void pollLocalState();
    }, 10_000);

    return () => {
      alive = false;
      window.clearInterval(pollId);
      unlisten?.();
    };
  }, []);

  const handleToggleAlwaysOnTop = useCallback((next: boolean) => {
    void setNativeAlwaysOnTop(next).then((applied) => setAlwaysOnTop(applied));
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    setFullscreen((prev) => {
      const next = !prev;
      void setNativeFullscreen(next).then((applied) => setFullscreen(applied));
      return next;
    });
  }, []);

  const handleClose = useCallback(() => {
    void closeNativeBridgeWindow();
  }, []);

  const liveTelemetry: BridgeNightTelemetrySnapshot = snapshot
    ? {
        ...snapshot,
        clockLabel: formatUtcClock(clockNow),
      }
    : emptyBridgeTelemetry(clockNow);

  return (
    <div
      data-testid="standalone-bridge-window-root"
      style={{ background: '#000000', minHeight: '100vh', width: '100%' }}
    >
      <BridgeNightModeView
        open={true}
        onClose={handleClose}
        telemetry={liveTelemetry}
        isNativeDesktop={true}
        isStandaloneWindow={true}
        alwaysOnTop={alwaysOnTop}
        onToggleAlwaysOnTop={handleToggleAlwaysOnTop}
        isFullscreen={fullscreen}
        onToggleFullscreen={handleToggleFullscreen}
        telemetryReceivedAtMs={receivedAtMs}
      />
    </div>
  );
};
