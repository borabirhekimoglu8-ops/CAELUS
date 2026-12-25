/**
 * CAELUS Native Desktop Window Control Bridge (Tauri 2, C2.1 / C2.2).
 *
 * Pure TypeScript IPC wrapper over `window.__TAURI_INTERNALS__.invoke` with zero
 * `@tauri-apps/api` bundle imports and zero extra npm dependencies. Every call is
 * fail-safe in web browsers (returns `false` / safe defaults without throwing).
 */
import { isTauriRuntime } from './dataAccess';

export const BRIDGE_ALWAYS_ON_TOP_STORAGE_KEY = 'caelus.bridge.alwaysOnTop.v1' as const;

export interface NativeWindowState {
  readonly alwaysOnTop: boolean;
  readonly fullscreen: boolean;
}

type TauriInvokeFn = <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

interface TauriInternalsLike {
  readonly invoke?: TauriInvokeFn;
  readonly metadata?: {
    readonly currentWindow?: {
      readonly label?: string;
    };
  };
}

function getTauriInternals(): TauriInternalsLike | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  if (!candidate || typeof candidate !== 'object') return null;
  return candidate as TauriInternalsLike;
}

function getTauriInvoke(): TauriInvokeFn | null {
  if (!isTauriRuntime()) return null;
  const internals = getTauriInternals();
  return typeof internals?.invoke === 'function' ? internals.invoke : null;
}

function getCurrentWindowLabel(): string {
  const label = getTauriInternals()?.metadata?.currentWindow?.label;
  return typeof label === 'string' && label.trim().length > 0 ? label : 'main';
}

/**
 * Returns `true` only when running inside the Tauri 2 desktop runtime with an active IPC bridge.
 */
export function isNativeWindowControlAvailable(): boolean {
  return getTauriInvoke() !== null;
}

/**
 * Reads the user's persisted Bridge Night Mode always-on-top preference safely.
 */
export function readBridgeAlwaysOnTopPref(storage?: Pick<Storage, 'getItem'> | null): boolean {
  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    const raw = st?.getItem(BRIDGE_ALWAYS_ON_TOP_STORAGE_KEY);
    return raw === 'true' || raw === '1';
  } catch {
    return false;
  }
}

/**
 * Persists the user's Bridge Night Mode always-on-top preference safely.
 */
export function writeBridgeAlwaysOnTopPref(
  enabled: boolean,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    st?.setItem(BRIDGE_ALWAYS_ON_TOP_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors (private mode / quota / non-browser environments).
  }
}

/**
 * Toggles the native Tauri window always-on-top state.
 * Tries the standard Tauri v2 window plugin command first and falls back to `desktop_set_always_on_top`.
 * Never throws; returns `false` cleanly in web browsers or if IPC is unavailable.
 */
export async function setNativeAlwaysOnTop(
  enabled: boolean,
  options?: { readonly persist?: boolean }
): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  const label = getCurrentWindowLabel();
  const desired = Boolean(enabled);
  const persist = options?.persist ?? true;

  try {
    const res = await invoke<boolean | void>('plugin:window|set_always_on_top', {
      label,
      value: desired,
    });
    const applied = typeof res === 'boolean' ? res : desired;
    if (persist) writeBridgeAlwaysOnTopPref(applied);
    return applied;
  } catch {
    try {
      const fallbackRes = await invoke<boolean | void>('desktop_set_always_on_top', {
        enabled: desired,
      });
      const applied = typeof fallbackRes === 'boolean' ? fallbackRes : desired;
      if (persist) writeBridgeAlwaysOnTopPref(applied);
      return applied;
    } catch {
      return false;
    }
  }
}

async function applyBrowserFullscreenFallback(enabled: boolean): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  try {
    if (enabled) {
      if (typeof document.documentElement?.requestFullscreen !== 'function') return false;
      await document.documentElement.requestFullscreen();
      return true;
    }
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      await document.exitFullscreen();
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Toggles native Tauri window full-screen state (`plugin:window|set_fullscreen` or fallback
 * `desktop_set_fullscreen`). Outside desktop, returns `false` unless `browserFallback` is enabled.
 */
export async function setNativeFullscreen(
  enabled: boolean,
  options?: { readonly browserFallback?: boolean }
): Promise<boolean> {
  const desired = Boolean(enabled);
  const invoke = getTauriInvoke();
  if (!invoke) {
    return options?.browserFallback ? applyBrowserFullscreenFallback(desired) : false;
  }
  const label = getCurrentWindowLabel();

  try {
    const res = await invoke<boolean | void>('plugin:window|set_fullscreen', {
      label,
      value: desired,
    });
    return typeof res === 'boolean' ? res : desired;
  } catch {
    try {
      const fallbackRes = await invoke<boolean | void>('desktop_set_fullscreen', {
        enabled: desired,
      });
      return typeof fallbackRes === 'boolean' ? fallbackRes : desired;
    } catch {
      return options?.browserFallback ? applyBrowserFullscreenFallback(desired) : false;
    }
  }
}

/**
 * Safely queries current native window always-on-top and fullscreen flags.
 * Returns `{ alwaysOnTop: false, fullscreen: false }` outside desktop or on IPC errors.
 */
export async function getNativeWindowState(): Promise<NativeWindowState> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { alwaysOnTop: false, fullscreen: false };
  }
  const label = getCurrentWindowLabel();

  const readAlwaysOnTop = async (): Promise<boolean> => {
    try {
      return Boolean(await invoke<boolean>('plugin:window|is_always_on_top', { label }));
    } catch {
      try {
        return Boolean(await invoke<boolean>('desktop_get_always_on_top'));
      } catch {
        return false;
      }
    }
  };

  const readFullscreen = async (): Promise<boolean> => {
    try {
      return Boolean(await invoke<boolean>('plugin:window|is_fullscreen', { label }));
    } catch {
      try {
        return Boolean(await invoke<boolean>('desktop_get_fullscreen'));
      } catch {
        return false;
      }
    }
  };

  const [alwaysOnTop, fullscreen] = await Promise.all([readAlwaysOnTop(), readFullscreen()]);
  return { alwaysOnTop, fullscreen };
}

/**
 * Opens the dedicated C2.2 Bridge Night Mode native window when supported by the desktop host.
 * Returns `false` cleanly in browsers or older desktop hosts without the command registered.
 */
export async function openNativeBridgeWindow(telemetry?: unknown): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  try {
    const args = telemetry === undefined ? {} : { telemetry };
    const res = await invoke<boolean | void>('desktop_open_bridge_window', args);
    return typeof res === 'boolean' ? res : true;
  } catch {
    return false;
  }
}

/**
 * Forwards live Bridge Night Mode telemetry snapshots to the native desktop host (C2.2).
 * No-op returning `false` outside native desktop.
 */
export async function forwardNativeBridgeTelemetry(telemetry: unknown): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  try {
    const res = await invoke<boolean | void>('desktop_bridge_telemetry', { telemetry });
    return typeof res === 'boolean' ? res : true;
  } catch {
    return false;
  }
}
