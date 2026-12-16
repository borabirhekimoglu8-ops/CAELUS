/**
 * CAELUS Task 11 PR 6 — Reusable Bridge Night Mode State & Air-Gap Invariant.
 *
 * Shared directly between the web app (Task 11 PR 6) and the Tauri 2 desktop/mobile
 * shell (Task 12). Strictly red-light scotopic protection; never connects to ECDIS,
 * ship NMEA networks, or vessel OT networks (IACS UR E26/E27).
 */

export const BRIDGE_NIGHT_STORAGE_KEY = 'caelus_bridge_night_v1';
export const BRIDGE_NIGHT_CHANGE_EVENT = 'caelus:bridge-night-change';

/**
 * Machine-verifiable IACS UR E26/E27 architectural air-gap invariant.
 * Bridge Night Mode is standalone decision support only.
 */
export const BRIDGE_NIGHT_AIRGAP_INVARIANT = Object.freeze({
  connectsToEcdis: false as const,
  connectsToShipNmeaNetwork: false as const,
  connectsToOtNetwork: false as const,
  standard: 'IACS UR E26/E27' as const,
});

export interface BridgeNightPrefs {
  readonly brightnessPct: number;
  readonly autoDimEnabled: boolean;
  readonly autoDimSeconds: number;
}

export const DEFAULT_BRIDGE_NIGHT_PREFS: BridgeNightPrefs = {
  brightnessPct: 80,
  autoDimEnabled: true,
  autoDimSeconds: 45,
};

export function clampBridgeBrightness(pct: number): number {
  if (!Number.isFinite(pct)) return DEFAULT_BRIDGE_NIGHT_PREFS.brightnessPct;
  return Math.max(35, Math.min(100, Math.round(pct)));
}

export function clampAutoDimSeconds(sec: number): number {
  if (!Number.isFinite(sec)) return DEFAULT_BRIDGE_NIGHT_PREFS.autoDimSeconds;
  return Math.max(10, Math.min(300, Math.round(sec)));
}

export function readBridgeNightPrefs(
  storage?: Pick<Storage, 'getItem'> | null
): BridgeNightPrefs {
  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    const raw = st?.getItem(BRIDGE_NIGHT_STORAGE_KEY);
    if (!raw) return DEFAULT_BRIDGE_NIGHT_PREFS;
    const p = JSON.parse(raw) as Partial<BridgeNightPrefs>;
    return {
      brightnessPct: clampBridgeBrightness(
        typeof p.brightnessPct === 'number'
          ? p.brightnessPct
          : DEFAULT_BRIDGE_NIGHT_PREFS.brightnessPct
      ),
      autoDimEnabled:
        typeof p.autoDimEnabled === 'boolean'
          ? p.autoDimEnabled
          : DEFAULT_BRIDGE_NIGHT_PREFS.autoDimEnabled,
      autoDimSeconds: clampAutoDimSeconds(
        typeof p.autoDimSeconds === 'number'
          ? p.autoDimSeconds
          : DEFAULT_BRIDGE_NIGHT_PREFS.autoDimSeconds
      ),
    };
  } catch {
    return DEFAULT_BRIDGE_NIGHT_PREFS;
  }
}

export function writeBridgeNightPrefs(
  patch: Partial<BridgeNightPrefs>,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): BridgeNightPrefs {
  const current = readBridgeNightPrefs(storage);
  const next: BridgeNightPrefs = {
    brightnessPct:
      patch.brightnessPct !== undefined
        ? clampBridgeBrightness(patch.brightnessPct)
        : current.brightnessPct,
    autoDimEnabled:
      patch.autoDimEnabled !== undefined ? Boolean(patch.autoDimEnabled) : current.autoDimEnabled,
    autoDimSeconds:
      patch.autoDimSeconds !== undefined
        ? clampAutoDimSeconds(patch.autoDimSeconds)
        : current.autoDimSeconds,
  };
  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    st?.setItem(BRIDGE_NIGHT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

/**
 * Resolves WCAG-AA-compliant red-phosphor foreground & border colors for a given
 * brightness slider level (35..100%) and auto-dim standby state on pure #000000.
 */
export function resolveBridgeRedPhosphor(
  brightnessPct: number,
  autoDimmed: boolean
): {
  readonly primaryText: string;
  readonly secondaryText: string;
  readonly borderStrong: string;
} {
  const effective = autoDimmed ? Math.min(45, clampBridgeBrightness(brightnessPct)) : clampBridgeBrightness(brightnessPct);
  if (effective >= 85) {
    return { primaryText: '#FCA5A5', secondaryText: '#F87171', borderStrong: '#DC2626' };
  }
  if (effective >= 60) {
    return { primaryText: '#F87171', secondaryText: '#FF5C5C', borderStrong: '#991B1B' };
  }
  return { primaryText: '#EF4444', secondaryText: '#EF4444', borderStrong: '#7F1D1D' };
}

export function applyBridgeNightToDom(active: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (active) {
    root.setAttribute('data-bridge-night', 'true');
  } else {
    root.removeAttribute('data-bridge-night');
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent<boolean>(BRIDGE_NIGHT_CHANGE_EVENT, { detail: active }));
  }
}
