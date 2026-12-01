import { useEffect, useState } from 'react';

export type NetworkDisciplineMode = 'AIRGAPPED_FORCED' | 'BROWSER_OFFLINE' | 'ONLINE_OPT_IN';
export type LocalSyncDaemonMode = 'DISABLED_LOCAL_ONLY' | 'CONNECTED_LOCAL_DAEMON';

export interface OfflineState {
  mode: NetworkDisciplineMode;
  airGapActive: boolean;
  browserOnline: boolean;
  onlineOptIn: boolean;
  localSyncMode: LocalSyncDaemonMode;
  blockedExternalCount: number;
  blockedWebSocketCount: number;
  lastBlockedHost: string | null;
  lastBlockedProtocol: 'http' | 'https' | 'ws' | 'wss' | null;
  lastToggledAtIso: string | null;
  circuitBreakerTripped: boolean;
}

/** Geriye dönük uyumlu görünüm (mevcut üst çubuk ve test sözleşmesi). */
export interface OfflineModeSnapshot {
  enabled: boolean;
  mode: NetworkDisciplineMode;
  browserOnline: boolean;
  onlineOptIn: boolean;
  localSyncMode: LocalSyncDaemonMode;
  blockedExternalCount: number;
  blockedWebSocketCount: number;
  lastBlockedHost: string | null;
  lastToggledAtIso: string | null;
  circuitBreakerTripped: boolean;
}

export class AirGapViolationError extends Error {
  readonly blockedUrl: string;
  readonly mode: NetworkDisciplineMode;

  constructor(url: string, mode: NetworkDisciplineMode) {
    super(`CAELUS Air-Gap Devre Kesici (${mode}): Harici bağlantı engellendi -> ${url}`);
    this.name = 'AirGapViolationError';
    this.blockedUrl = url;
    this.mode = mode;
  }
}

type Listener = (snapshot: OfflineModeSnapshot) => void;

function readInitialBrowserOnline(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') {
    return true;
  }
  return navigator.onLine;
}

const listeners = new Set<Listener>();

let internalState: {
  forcedAirGap: boolean;
  onlineOptIn: boolean;
  browserOnline: boolean;
  localSyncMode: LocalSyncDaemonMode;
  blockedExternalCount: number;
  blockedWebSocketCount: number;
  lastBlockedHost: string | null;
  lastBlockedProtocol: OfflineState['lastBlockedProtocol'];
  lastToggledAtIso: string | null;
  circuitBreakerTripped: boolean;
} = {
  forcedAirGap: false,
  onlineOptIn: false,
  browserOnline: readInitialBrowserOnline(),
  localSyncMode: 'DISABLED_LOCAL_ONLY',
  blockedExternalCount: 0,
  blockedWebSocketCount: 0,
  lastBlockedHost: null,
  lastBlockedProtocol: null,
  lastToggledAtIso: null,
  circuitBreakerTripped: false,
};

let fetchGuardInstalled = false;
let webSocketGuardInstalled = false;
let windowEventsInstalled = false;
let originalFetch: typeof window.fetch | null = null;
let OriginalWebSocket: typeof WebSocket | null = null;

function resolveMode(): NetworkDisciplineMode {
  if (internalState.forcedAirGap) return 'AIRGAPPED_FORCED';
  if (!internalState.browserOnline) return 'BROWSER_OFFLINE';
  if (internalState.onlineOptIn) return 'ONLINE_OPT_IN';
  // Varsayılan disiplin: kullanıcı açıkça ONLINE_OPT_IN seçmedikçe hava boşluklu koruma
  return 'AIRGAPPED_FORCED';
}

export function getOfflineState(): OfflineState {
  const mode = resolveMode();
  return {
    mode,
    airGapActive: mode !== 'ONLINE_OPT_IN',
    browserOnline: internalState.browserOnline,
    onlineOptIn: internalState.onlineOptIn,
    localSyncMode: internalState.localSyncMode,
    blockedExternalCount: internalState.blockedExternalCount,
    blockedWebSocketCount: internalState.blockedWebSocketCount,
    lastBlockedHost: internalState.lastBlockedHost,
    lastBlockedProtocol: internalState.lastBlockedProtocol,
    lastToggledAtIso: internalState.lastToggledAtIso,
    circuitBreakerTripped: internalState.circuitBreakerTripped,
  };
}

export function getOfflineModeSnapshot(): OfflineModeSnapshot {
  const st = getOfflineState();
  // `enabled` bayrağı Uçak Modu anahtarının açık olduğunu (veya tarayıcının çevrimdışı olduğunu) gösterir
  const enabled = internalState.forcedAirGap || !internalState.browserOnline;
  return {
    enabled,
    mode: st.mode,
    browserOnline: st.browserOnline,
    onlineOptIn: st.onlineOptIn,
    localSyncMode: st.localSyncMode,
    blockedExternalCount: st.blockedExternalCount,
    blockedWebSocketCount: st.blockedWebSocketCount,
    lastBlockedHost: st.lastBlockedHost,
    lastToggledAtIso: st.lastToggledAtIso,
    circuitBreakerTripped: st.circuitBreakerTripped,
  };
}

function notify(): void {
  const snap = getOfflineModeSnapshot();
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.setAttribute('data-offline-mode', String(snap.enabled));
    document.documentElement.setAttribute('data-network-discipline', snap.mode);
  }
  if (typeof window !== 'undefined') {
    (window as any).__CAELUS_OFFLINE__ = snap;
  }
  for (const fn of listeners) {
    try {
      fn(snap);
    } catch {
      // İzole bildirim koruması
    }
  }
}

export function isOfflineModeEnabled(): boolean {
  return getOfflineModeSnapshot().enabled;
}

export function isOnlineOptInActive(): boolean {
  return getOfflineState().mode === 'ONLINE_OPT_IN';
}

export function setNetworkDisciplineMode(
  mode: NetworkDisciplineMode,
  transitionIso = '1970-01-01T00:00:00.000Z'
): OfflineState {
  if (mode === 'ONLINE_OPT_IN') {
    internalState.forcedAirGap = false;
    internalState.onlineOptIn = true;
  } else if (mode === 'BROWSER_OFFLINE') {
    internalState.browserOnline = false;
    internalState.onlineOptIn = false;
  } else {
    internalState.forcedAirGap = true;
    internalState.onlineOptIn = false;
  }
  internalState.lastToggledAtIso = transitionIso;
  notify();
  return getOfflineState();
}

export function setOfflineModeEnabled(
  enabled: boolean,
  transitionIso = '1970-01-01T00:00:00.000Z'
): OfflineModeSnapshot {
  internalState.forcedAirGap = enabled;
  if (enabled) {
    internalState.onlineOptIn = false;
  }
  internalState.lastToggledAtIso = transitionIso;
  notify();
  return getOfflineModeSnapshot();
}

export function toggleOfflineMode(transitionIso?: string): OfflineModeSnapshot {
  return setOfflineModeEnabled(!isOfflineModeEnabled(), transitionIso);
}

export function setLocalSyncDaemonMode(mode: LocalSyncDaemonMode): void {
  internalState.localSyncMode = mode;
  notify();
}

export function resetOfflineModeTelemetry(): void {
  internalState = {
    forcedAirGap: false,
    onlineOptIn: false,
    browserOnline: readInitialBrowserOnline(),
    localSyncMode: 'DISABLED_LOCAL_ONLY',
    blockedExternalCount: 0,
    blockedWebSocketCount: 0,
    lastBlockedHost: null,
    lastBlockedProtocol: null,
    lastToggledAtIso: null,
    circuitBreakerTripped: false,
  };
  notify();
}

export function isExternalNetworkUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  const trimmed = rawUrl.trim();
  if (
    trimmed.startsWith('/') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('../') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:')
  ) {
    return false;
  }
  try {
    const base =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://127.0.0.1:5173';
    const parsed = new URL(trimmed, base);
    const host = parsed.hostname.toLowerCase();
    const isLocalHost =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '[::1]' ||
      host === '::1' ||
      (typeof window !== 'undefined' && host === window.location.hostname.toLowerCase());
    const proto = parsed.protocol.toLowerCase();
    const isNetworkProto =
      proto === 'http:' || proto === 'https:' || proto === 'ws:' || proto === 'wss:';
    return !isLocalHost && isNetworkProto;
  } catch {
    return false;
  }
}

export function recordBlockedExternalRequest(url: string, isWebSocket = false): void {
  let host = url;
  let proto: OfflineState['lastBlockedProtocol'] = isWebSocket ? 'wss' : 'https';
  try {
    const parsed = new URL(url);
    host = parsed.hostname;
    const p = parsed.protocol.replace(':', '').toLowerCase();
    if (p === 'http' || p === 'https' || p === 'ws' || p === 'wss') {
      proto = p;
    }
  } catch {
    // Ham adres korunur
  }
  internalState = {
    ...internalState,
    blockedExternalCount: internalState.blockedExternalCount + 1,
    blockedWebSocketCount: internalState.blockedWebSocketCount + (isWebSocket ? 1 : 0),
    lastBlockedHost: host,
    lastBlockedProtocol: proto,
    circuitBreakerTripped: true,
  };
  notify();
}

function installWindowConnectivityListeners(): void {
  if (windowEventsInstalled || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return;
  }
  windowEventsInstalled = true;
  internalState.browserOnline = readInitialBrowserOnline();

  window.addEventListener('online', () => {
    internalState.browserOnline = true;
    notify();
  });

  window.addEventListener('offline', () => {
    internalState.browserOnline = false;
    internalState.onlineOptIn = false;
    notify();
  });
}

function installWebSocketCircuitBreaker(): void {
  if (webSocketGuardInstalled || typeof globalThis === 'undefined' || typeof globalThis.WebSocket !== 'function') {
    return;
  }
  OriginalWebSocket = globalThis.WebSocket;
  webSocketGuardInstalled = true;

  const GuardedWebSocket = function (this: unknown, url: string | URL, protocols?: string | string[]) {
    const urlStr = typeof url === 'string' ? url : url.toString();
    const st = getOfflineState();
    const shouldBlock = (isOfflineModeEnabled() || st.mode !== 'ONLINE_OPT_IN') && isExternalNetworkUrl(urlStr);
    if (shouldBlock) {
      recordBlockedExternalRequest(urlStr, true);
      throw new AirGapViolationError(urlStr, st.mode);
    }
    return protocols !== undefined
      ? new OriginalWebSocket!(url, protocols)
      : new OriginalWebSocket!(url);
  } as unknown as typeof WebSocket;

  Object.defineProperty(GuardedWebSocket, 'CONNECTING', { value: 0 });
  Object.defineProperty(GuardedWebSocket, 'OPEN', { value: 1 });
  Object.defineProperty(GuardedWebSocket, 'CLOSING', { value: 2 });
  Object.defineProperty(GuardedWebSocket, 'CLOSED', { value: 3 });
  GuardedWebSocket.prototype = OriginalWebSocket.prototype;

  try {
    globalThis.WebSocket = GuardedWebSocket;
    if (typeof window !== 'undefined') {
      (window as any).WebSocket = GuardedWebSocket;
    }
  } catch {
    // Salt-okunur küresel alan koruması
  }
}

/**
 * Air-Gap Circuit Breaker:
 * Uçak modu etkinse, tarayıcı çevrimdışıysa veya ONLINE_OPT_IN açık değilse
 * tüm harici fetch ve WebSocket çağrılarını çalışma anında yakalayıp durdurur.
 * Yerel köprü (/api/*) ve cihaz içi deterministik motorlar sıfır hatayla çalışır.
 */
export function installOfflineFetchGuard(): void {
  installWindowConnectivityListeners();
  installWebSocketCircuitBreaker();

  if (fetchGuardInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  originalFetch = window.fetch.bind(window);
  fetchGuardInstalled = true;

  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    const st = getOfflineState();
    const shouldBlock = (isOfflineModeEnabled() || st.mode !== 'ONLINE_OPT_IN') && isExternalNetworkUrl(urlStr);

    if (shouldBlock) {
      recordBlockedExternalRequest(urlStr, false);
      return Promise.resolve(
        new Response(
          JSON.stringify({
            offlineBlocked: true,
            mode: st.mode,
            reason: 'CAELUS Air-Gap Devre Kesici etkin: Harici ağ bağlantısı durduruldu.',
          }),
          {
            status: 503,
            statusText: 'Offline Mode Active',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          }
        )
      );
    }

    return originalFetch!(input, init);
  };

  notify();
}

export function subscribeOfflineMode(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useOfflineMode(): {
  offlineMode: boolean;
  snapshot: OfflineModeSnapshot;
  offlineState: OfflineState;
  setOfflineMode: (next: boolean) => void;
  toggleOfflineMode: () => void;
  setDisciplineMode: (mode: NetworkDisciplineMode) => void;
} {
  const [snap, setSnap] = useState<OfflineModeSnapshot>(() => getOfflineModeSnapshot());

  useEffect(() => {
    installOfflineFetchGuard();
    return subscribeOfflineMode(setSnap);
  }, []);

  return {
    offlineMode: snap.enabled,
    snapshot: snap,
    offlineState: getOfflineState(),
    setOfflineMode: (next: boolean) => setOfflineModeEnabled(next),
    toggleOfflineMode: () => toggleOfflineMode(),
    setDisciplineMode: (mode: NetworkDisciplineMode) => setNetworkDisciplineMode(mode),
  };
}
