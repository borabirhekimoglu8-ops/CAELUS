import type {
  DaemonHealthContract,
  DaemonStreamEvent,
  HybridSearchHit,
  McpRpcRequest,
  McpRpcResponse,
} from "../../contracts/neon_carbon_bridge";
import { getDaemonBearerToken, resolveDaemonAuthHeaders } from "../core/daemonBridgeClient";

export const DAEMON_HTTP_ORIGIN = "http://127.0.0.1:8787" as const;
export const DAEMON_WS_ORIGIN = "ws://127.0.0.1:8787" as const;

function assertLocalEndpoint(path: string): string {
  if (!path.startsWith("/")) {
    throw new Error(`AirGap Violation: Relative daemon path required, got '${path}'`);
  }
  return `${DAEMON_HTTP_ORIGIN}${path}`;
}

export async function fetchDaemonHealth(signal?: AbortSignal): Promise<DaemonHealthContract | null> {
  try {
    const res = await fetch(assertLocalEndpoint("/api/health"), {
      method: "GET",
      signal,
      cache: "no-store",
    });
    return res.ok ? ((await res.json()) as DaemonHealthContract) : null;
  } catch {
    return null;
  }
}

export async function setDaemonAirgap(
  airgapStrict: boolean,
  authToken?: string
): Promise<{ airgap_strict: boolean }> {
  const res = await fetch(assertLocalEndpoint("/api/airgap"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...resolveDaemonAuthHeaders(authToken),
    },
    body: JSON.stringify({ airgap_strict: airgapStrict }),
  });
  if (!res.ok) throw new Error(`Air-gap toggle failed: HTTP ${res.status}`);
  return (await res.json()) as { airgap_strict: boolean };
}

export async function searchVaultHybrid(
  query: string,
  limit = 25,
  signal?: AbortSignal,
  moduleCode?: string,
  authToken?: string
): Promise<{ hits: HybridSearchHit[]; count: number }> {
  const trimmed = query.trim();
  const mod = moduleCode?.trim() || "";
  if (!trimmed && !mod) return { hits: [], count: 0 };
  const qs = new URLSearchParams({ limit: String(Math.min(limit, 100)) });
  if (trimmed) qs.set("q", trimmed);
  if (mod) qs.set("module", mod);
  const res = await fetch(assertLocalEndpoint(`/api/search?${qs.toString()}`), {
    method: "GET",
    headers: resolveDaemonAuthHeaders(authToken),
    signal,
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Vault search failed: HTTP ${res.status}`);
  return (await res.json()) as { hits: HybridSearchHit[]; count: number };
}

export async function invokeMcpRpc<T = unknown>(
  method: McpRpcRequest["method"],
  params: Record<string, unknown> = {},
  authToken?: string
): Promise<McpRpcResponse<T>> {
  const payload: McpRpcRequest = { jsonrpc: "2.0", id: Date.now(), method, params };
  const res = await fetch(assertLocalEndpoint("/mcp"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...resolveDaemonAuthHeaders(authToken),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`MCP RPC HTTP error ${res.status}`);
  return (await res.json()) as McpRpcResponse<T>;
}

export function subscribeDaemonStream(
  onEvent: (evt: DaemonStreamEvent) => void,
  onStatusChange?: (connected: boolean) => void
): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    if (closed || typeof WebSocket === "undefined") return;
    try {
      const tok = getDaemonBearerToken();
      const wsUrl = tok
        ? `${DAEMON_WS_ORIGIN}/api/stream?token=${encodeURIComponent(tok)}`
        : `${DAEMON_WS_ORIGIN}/api/stream`;
      ws = new WebSocket(wsUrl);
      ws.addEventListener("open", () => onStatusChange?.(true));
      ws.addEventListener("message", (m) => {
        try {
          onEvent(JSON.parse(String(m.data)) as DaemonStreamEvent);
        } catch {
          // ignore malformed event frame
        }
      });
      ws.addEventListener("close", () => {
        onStatusChange?.(false);
        if (!closed) timer = setTimeout(connect, 3000);
      });
      ws.addEventListener("error", () => ws?.close());
    } catch {
      onStatusChange?.(false);
    }
  };
  connect();
  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    ws?.close();
  };
}
