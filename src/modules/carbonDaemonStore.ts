/**
 * CAELUS OS — Single Shared Reactive CARBON Daemon Store (127.0.0.1:8787)
 * Feeds TopTelemetryBar, M15, M32, M36, M38, M43, M45, WorldMonitor & ForensicAuditHud
 * atomically with zero duplicate polling.
 * Consumes `/api/health`, `/api/v1/snapshot`, `/api/sse` (SSE), and `/api/stream` (WS).
 * Transitions strictly Fail-Closed on disconnect (`errorKey: "diag-fail-closed-data-missing"`).
 */
import { useSyncExternalStore } from "react";
import type { DaemonHealthContract } from "../../contracts/neon_carbon_bridge";
import { subscribeDaemonStream } from "../lib/daemonClient";
import { getDaemonBearerToken, resolveDaemonAuthHeaders } from "../core/daemonBridgeClient";

export interface CarbonDaemonSnapshotSummary {
  timestampUtc: string;
  vaultHeadBlake3: string | null;
  crdtRootBlake3: string | null;
  airgapStrict: boolean;
  m38Available: boolean;
  m45Available: boolean;
  scenarioCount: number;
  raw?: Record<string, unknown>;
}

export interface CarbonDaemonState {
  connected: boolean;
  wsConnected: boolean;
  sseConnected: boolean;
  verifiedRecords: number | null;
  lastHeartbeatIso: string | null;
  errorKey: string | null;
  airgapStrict: boolean;
  inboxDir: string | null;
  vaultHeadBlake3: string | null;
  crdtRootBlake3: string | null;
  workingSetMib: number | null;
  privateBytesMib: number | null;
  snapshot: CarbonDaemonSnapshotSummary | null;
  health: DaemonHealthContract | null;
}

export interface CarbonDaemonStore {
  getState: () => CarbonDaemonState;
  subscribe: (fn: () => void) => () => void;
  refresh: (signal?: AbortSignal, forceDirectProbe?: boolean) => Promise<CarbonDaemonState>;
  fetchSnapshot: (signal?: AbortSignal) => Promise<CarbonDaemonSnapshotSummary | null>;
  applyAirgapState: (next: boolean) => void;
  startAutoSync: (pollIntervalMs?: number) => () => void;
}

const FAIL_CLOSED_INITIAL: CarbonDaemonState = {
  connected: false,
  wsConnected: false,
  sseConnected: false,
  verifiedRecords: null,
  lastHeartbeatIso: null,
  errorKey: "diag-fail-closed-data-missing",
  airgapStrict: true,
  inboxDir: null,
  vaultHeadBlake3: null,
  crdtRootBlake3: null,
  workingSetMib: null,
  privateBytesMib: null,
  snapshot: null,
  health: null,
};

function deriveDaemonOrigin(healthEndpoint: string): string {
  try {
    return new URL(healthEndpoint).origin;
  } catch {
    return "http://127.0.0.1:8787";
  }
}

function parseSnapshotSummary(raw: Record<string, unknown>): CarbonDaemonSnapshotSummary {
  const m38Obj = raw.m38 as Record<string, unknown> | undefined;
  const m45Obj = raw.m45 as Record<string, unknown> | undefined;
  return {
    timestampUtc:
      typeof raw.timestamp_utc === "string"
        ? raw.timestamp_utc
        : typeof raw.generated_at_iso === "string"
          ? raw.generated_at_iso
          : new Date().toISOString(),
    vaultHeadBlake3: typeof raw.vault_head_blake3 === "string" ? raw.vault_head_blake3 : null,
    crdtRootBlake3: typeof raw.crdt_root_blake3 === "string" ? raw.crdt_root_blake3 : null,
    airgapStrict: typeof raw.airgap_strict === "boolean" ? raw.airgap_strict : true,
    m38Available: Boolean(Array.isArray(m38Obj?.contracts) && m38Obj.contracts.length > 0),
    m45Available: Boolean(Array.isArray(m45Obj?.rows) && m45Obj.rows.length > 0),
    scenarioCount: Array.isArray(raw.scenarios) ? raw.scenarios.length : 0,
    raw,
  };
}

/**
 * Factory for single shared polling + SSE (`/api/sse`) + WebSocket (`/api/stream`)
 * + snapshot (`/api/v1/snapshot`) store bound to 127.0.0.1:8787.
 */
export function createCarbonDaemonStore(
  endpoint = "http://127.0.0.1:8787/api/health"
): CarbonDaemonStore {
  const daemonOrigin = deriveDaemonOrigin(endpoint);
  let state: CarbonDaemonState = { ...FAIL_CLOSED_INITIAL };
  const listeners = new Set<() => void>();
  let activeSyncRefs = 0;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let unsubWs: (() => void) | null = null;
  let sseSource: EventSource | null = null;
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

  const closeSse = () => {
    if (sseSource) {
      try {
        sseSource.close();
      } catch {
        // ignore close failure
      }
      sseSource = null;
    }
  };

  const ensureSseConnected = () => {
    if (sseSource || typeof EventSource === "undefined" || !isBrowserRuntime()) return;
    try {
      const tok = getDaemonBearerToken();
      const sseUrl = tok
        ? `${daemonOrigin}/api/sse?token=${encodeURIComponent(tok)}`
        : `${daemonOrigin}/api/sse`;
      const es = new EventSource(sseUrl);
      sseSource = es;

      es.addEventListener("open", () => {
        if (!state.sseConnected) {
          setState({ ...state, sseConnected: true });
        }
      });

      es.addEventListener("message", (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as Record<string, unknown>;
          const nowIso = new Date().toISOString();
          if (parsed.type === "CRDT_PIER_MERGED" && typeof parsed.crdt_root_blake3 === "string") {
            setState({
              ...state,
              sseConnected: true,
              crdtRootBlake3: parsed.crdt_root_blake3,
              lastHeartbeatIso: nowIso,
            });
          } else if (parsed.type === "AIRGAP_STATE_CHANGED" && typeof parsed.airgap_strict === "boolean") {
            setState({
              ...state,
              sseConnected: true,
              airgapStrict: parsed.airgap_strict,
              health: state.health ? { ...state.health, airgap_strict: parsed.airgap_strict } : null,
            });
          } else if (parsed.vault_head_blake3 || parsed.crdt_root_blake3) {
            const summary = parseSnapshotSummary(parsed);
            setState({
              ...state,
              sseConnected: true,
              snapshot: summary,
              vaultHeadBlake3: summary.vaultHeadBlake3 ?? state.vaultHeadBlake3,
              crdtRootBlake3: summary.crdtRootBlake3 ?? state.crdtRootBlake3,
              lastHeartbeatIso: summary.timestampUtc,
            });
          }
        } catch {
          // ignore non-JSON keepalive frames
        }
      });

      es.addEventListener("error", () => {
        closeSse();
        if (state.sseConnected) {
          setState({ ...state, sseConnected: false });
        }
      });
    } catch {
      closeSse();
    }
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

  async function fetchSnapshot(signal?: AbortSignal): Promise<CarbonDaemonSnapshotSummary | null> {
    if (typeof fetch !== "function") return null;
    try {
      const res = await fetch(`${daemonOrigin}/api/v1/snapshot`, {
        method: "GET",
        headers: resolveDaemonAuthHeaders(),
        cache: "no-store",
        signal,
      });
      if (!res.ok) return null;
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!ct.includes("json")) return null;
      const raw = (await res.json()) as Record<string, unknown>;
      const summary = parseSnapshotSummary(raw);
      setState({
        ...state,
        snapshot: summary,
        vaultHeadBlake3: summary.vaultHeadBlake3 ?? state.vaultHeadBlake3,
        crdtRootBlake3: summary.crdtRootBlake3 ?? state.crdtRootBlake3,
      });
      return summary;
    } catch {
      return null;
    }
  }

  async function refresh(
    signal?: AbortSignal,
    forceDirectProbe = false
  ): Promise<CarbonDaemonState> {
    try {
      // Zero-console-error Web/Edge preflight: in real browser runtimes served off a different
      // origin (e.g. Cloudflare Pages `app.caelusmaritime.dev` or preview `:4173`), check same-origin
      // `/api/health` first so a stopped local loopback daemon (:8787) never logs
      // `net::ERR_CONNECTION_REFUSED` to the browser console.
      let prefetchedDaemonData:
        | (Partial<DaemonHealthContract> & {
            working_set_mib?: number;
            private_bytes_mib?: number;
            vault_head_blake3?: string;
            crdt_root_blake3?: string;
          })
        | null = null;
      if (
        !forceDirectProbe &&
        isBrowserRuntime() &&
        typeof window !== "undefined" &&
        window.location.origin !== daemonOrigin &&
        /^https?:$/i.test(window.location.protocol)
      ) {
        try {
          const edgeRes = await fetch("/api/health", { cache: "no-store", signal });
          if (edgeRes.ok) {
            const ct = (edgeRes.headers.get("content-type") || "").toLowerCase();
            if (ct.includes("json")) {
              const edgeData = (await edgeRes.json()) as {
                local_daemon_available?: boolean;
                daemon_health?: Partial<DaemonHealthContract> & {
                  working_set_mib?: number;
                  private_bytes_mib?: number;
                  vault_head_blake3?: string;
                  crdt_root_blake3?: string;
                };
                runtime?: string;
              };
              if (edgeData.local_daemon_available === false) {
                probeFailed = true;
                if (unsubWs) {
                  unsubWs();
                  unsubWs = null;
                }
                closeSse();
                setState({ ...FAIL_CLOSED_INITIAL, airgapStrict: state.airgapStrict });
                return state;
              }
              if (edgeData.local_daemon_available === true && edgeData.daemon_health) {
                prefetchedDaemonData = edgeData.daemon_health;
              }
            }
          }
        } catch {
          // Proceed with direct loopback check if same-origin /api/health is unavailable
        }
      }

      let data: Partial<DaemonHealthContract> & {
        working_set_mib?: number;
        private_bytes_mib?: number;
        vault_head_blake3?: string;
        crdt_root_blake3?: string;
      };
      if (prefetchedDaemonData) {
        data = prefetchedDaemonData;
      } else {
        const res = await fetch(endpoint, { cache: "no-store", signal });
        if (!res.ok) throw new Error(`HTTP_${res.status}`);
        data = (await res.json()) as Partial<DaemonHealthContract> & {
          working_set_mib?: number;
          private_bytes_mib?: number;
          vault_head_blake3?: string;
          crdt_root_blake3?: string;
        };
      }
      probeFailed = false;
      const verified =
        typeof data.verified_records === "number" && Number.isFinite(data.verified_records)
          ? data.verified_records
          : null;
      const nowIso =
        typeof data.timestamp_utc === "string" ? data.timestamp_utc : new Date().toISOString();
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
        sseConnected: state.sseConnected,
        verifiedRecords: verified,
        lastHeartbeatIso: nowIso,
        errorKey: normalizedHealth.status === "OK" ? null : "diag-fail-closed-data-missing",
        airgapStrict: normalizedHealth.airgap_strict,
        inboxDir: normalizedHealth.inbox_dir,
        vaultHeadBlake3:
          typeof data.vault_head_blake3 === "string"
            ? data.vault_head_blake3
            : state.vaultHeadBlake3,
        crdtRootBlake3:
          typeof data.crdt_root_blake3 === "string" ? data.crdt_root_blake3 : state.crdtRootBlake3,
        workingSetMib:
          typeof data.working_set_mib === "number" && Number.isFinite(data.working_set_mib)
            ? Number(data.working_set_mib.toFixed(1))
            : state.workingSetMib,
        privateBytesMib:
          typeof data.private_bytes_mib === "number" && Number.isFinite(data.private_bytes_mib)
            ? Number(data.private_bytes_mib.toFixed(1))
            : state.privateBytesMib,
        snapshot: state.snapshot,
        health: normalizedHealth,
      });
      if (normalizedHealth.status === "OK") {
        // Only invoke bearer-protected daemon endpoints (/api/v1/snapshot, /api/stream, /api/sse)
        // when a session token is configured or running in unit tests, preventing browser 401 console spam.
        const hasSessionToken = Boolean(getDaemonBearerToken()) || !isBrowserRuntime();
        if (hasSessionToken) {
          void fetchSnapshot(signal);
          if (activeSyncRefs > 0) {
            ensureWsConnected();
            ensureSseConnected();
          }
        }
      }
    } catch {
      if (isBrowserRuntime()) {
        probeFailed = true;
      }
      if (unsubWs) {
        unsubWs();
        unsubWs = null;
      }
      closeSse();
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
        closeSse();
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
    fetchSnapshot,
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
