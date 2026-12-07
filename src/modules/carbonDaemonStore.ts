/**
 * CAELUS OS — Single Shared Reactive CARBON Daemon Store (127.0.0.1:8787)
 * Feeds TopTelemetryBar, M15, M32, M36, and M43 atomically with zero duplicate polling.
 * Transitions strictly Fail-Closed on disconnect (`errorKey: "diag-fail-closed-data-missing"`).
 */
import { useSyncExternalStore } from "react";
import type { DaemonHealthContract } from "../../contracts/neon_carbon_bridge";
import { subscribeDaemonStream } from "../lib/daemonClient";

export interface CarbonDaemonState {
  connected: boolean;
  wsConnected: boolean;
  verifiedRecords: number | null;
  lastHeartbeatIso: string | null;
  errorKey: string | null;
  airgapStrict: boolean;
  inboxDir: string | null;
  health: DaemonHealthContract | null;
}

export interface CarbonDaemonStore {
  getState: () => CarbonDaemonState;
  subscribe: (fn: () => void) => () => void;
  refresh: (signal?: AbortSignal) => Promise<CarbonDaemonState>;
  applyAirgapState: (next: boolean) => void;
  startAutoSync: (pollIntervalMs?: number) => () => void;
}

const FAIL_CLOSED_INITIAL: CarbonDaemonState = {
  connected: false,
  wsConnected: false,
  verifiedRecords: null,
  lastHeartbeatIso: null,
  errorKey: "diag-fail-closed-data-missing",
  airgapStrict: true,
  inboxDir: null,
  health: null,
};

/**
 * Factory for single shared polling + WebSocket store bound to 127.0.0.1:8787/api/health.
 */
export function createCarbonDaemonStore(
  endpoint = "http://127.0.0.1:8787/api/health"
): CarbonDaemonStore {
  let state: CarbonDaemonState = { ...FAIL_CLOSED_INITIAL };
  const listeners = new Set<() => void>();
  let activeSyncRefs = 0;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let unsubWs: (() => void) | null = null;
  let probeFailed = false;

  const isBrowserRuntime = (): boolean =>
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    !/jsdom/i.test(navigator.userAgent || "");

  const notify = () => {
    for (const fn of listeners) fn();
  };

  const setState = (next: CarbonDaemonState) => {
    state = next;
    notify();
  };

  const ensureWsConnected = () => {
    if (unsubWs || typeof WebSocket === "undefined") return;
    unsubWs = subscribeDaemonStream(
      (evt) => {
        if (evt.type === "AIRGAP_STATE_CHANGED") {
          setState({
            ...state,
            airgapStrict: evt.airgap_strict,
            health: state.health ? { ...state.health, airgap_strict: evt.airgap_strict } : null,
          });
        } else if (evt.type === "VAULT_RECORD_INGESTED") {
          const nextRecords = (state.verifiedRecords ?? 0) + 1;
          setState({
            ...state,
            verifiedRecords: nextRecords,
            lastHeartbeatIso: new Date().toISOString(),
            health: state.health
              ? { ...state.health, verified_records: nextRecords }
              : null,
          });
        }
      },
      (wsConnected) => {
        if (state.wsConnected !== wsConnected) {
          setState({ ...state, wsConnected });
        }
      }
    );
  };

  async function refresh(signal?: AbortSignal): Promise<CarbonDaemonState> {
    try {
      const res = await fetch(endpoint, { cache: "no-store", signal });
      if (!res.ok) throw new Error(`HTTP_${res.status}`);
      probeFailed = false;
      const data = (await res.json()) as Partial<DaemonHealthContract>;
      const verified =
        typeof data.verified_records === "number" && Number.isFinite(data.verified_records)
          ? data.verified_records
          : null;
      const nowIso = typeof data.timestamp_utc === "string" ? data.timestamp_utc : new Date().toISOString();
      const normalizedHealth: DaemonHealthContract = {
        status: data.status === "DEGRADED" ? "DEGRADED" : "OK",
        version: typeof data.version === "string" ? data.version : "4.0.0",
        airgap_strict: typeof data.airgap_strict === "boolean" ? data.airgap_strict : true,
        verified_records: verified ?? 0,
        inbox_dir: typeof data.inbox_dir === "string" ? data.inbox_dir : "./inbox",
        timestamp_utc: nowIso,
      };
      setState({
        connected: normalizedHealth.status === "OK",
        wsConnected: state.wsConnected,
        verifiedRecords: verified,
        lastHeartbeatIso: nowIso,
        errorKey: normalizedHealth.status === "OK" ? null : "diag-fail-closed-data-missing",
        airgapStrict: normalizedHealth.airgap_strict,
        inboxDir: normalizedHealth.inbox_dir,
        health: normalizedHealth,
      });
      if (normalizedHealth.status === "OK" && activeSyncRefs > 0) {
        ensureWsConnected();
      }
    } catch {
      if (isBrowserRuntime()) {
        probeFailed = true;
      }
      if (unsubWs) {
        unsubWs();
        unsubWs = null;
      }
      setState({ ...FAIL_CLOSED_INITIAL, airgapStrict: state.airgapStrict });
    }
    return state;
  }

  function applyAirgapState(next: boolean): void {
    setState({
      ...state,
      airgapStrict: next,
      health: state.health ? { ...state.health, airgap_strict: next } : null,
    });
  }

  function startAutoSync(pollIntervalMs = 15_000): () => void {
    activeSyncRefs += 1;
    if (activeSyncRefs === 1) {
      void refresh();
      if (typeof window !== "undefined") {
        pollTimer = setInterval(() => {
          if (probeFailed) return;
          void refresh();
        }, pollIntervalMs);
      }
    }
    return () => {
      activeSyncRefs = Math.max(0, activeSyncRefs - 1);
      if (activeSyncRefs === 0) {
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        if (unsubWs) {
          unsubWs();
          unsubWs = null;
        }
      }
    };
  }

  return {
    getState: () => state,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    refresh,
    applyAirgapState,
    startAutoSync,
  };
}

export const carbonDaemonStore = createCarbonDaemonStore();

export function useCarbonDaemonStore(): CarbonDaemonState {
  return useSyncExternalStore(
    carbonDaemonStore.subscribe,
    carbonDaemonStore.getState,
    carbonDaemonStore.getState
  );
}
