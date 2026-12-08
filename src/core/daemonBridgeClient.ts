/**
 * CAELUS OS — Single-Spine Local Daemon Client (`http://127.0.0.1:8787`)
 *
 * Strictly enforces `contracts/neon_carbon_bridge.ts`:
 * Browser / UI code communicates ONLY with `127.0.0.1:8787` (`caelus_daemon` SQLite WAL + FTS5 + MCP).
 */

import {
  CAELUS_DAEMON_ORIGIN,
  type DaemonHealthContract,
  type DaemonStreamEvent,
  type EntityType,
  type HybridSearchHit,
  type McpRpcRequest,
  type McpRpcResponse,
  type ProvenanceEnvelope as DaemonProvenanceEnvelope,
  type SourceTier,
} from '../../contracts/neon_carbon_bridge';

export {
  CAELUS_DAEMON_ORIGIN,
  type DaemonHealthContract,
  type DaemonProvenanceEnvelope,
  type DaemonStreamEvent,
  type EntityType,
  type HybridSearchHit,
  type McpRpcRequest,
  type McpRpcResponse,
  type SourceTier,
};

let activeDaemonBearerToken: string | null = null;

/**
 * Sets or clears the high-entropy local session Bearer token for `127.0.0.1:8787` endpoints.
 */
export function setDaemonBearerToken(token: string | null): void {
  activeDaemonBearerToken = token && token.trim().length > 0 ? token.trim() : null;
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      if (activeDaemonBearerToken) {
        window.localStorage.setItem('caelus_daemon_bearer_token', activeDaemonBearerToken);
      } else {
        window.localStorage.removeItem('caelus_daemon_bearer_token');
      }
    } catch {
      // Ignore storage access errors in restricted sandboxes
    }
  }
}

/**
 * Resolves the active local session Bearer token (explicit arg -> memory -> localStorage -> Node env).
 */
export function getDaemonBearerToken(explicitToken?: string): string | null {
  if (explicitToken && explicitToken.trim().length > 0) {
    return explicitToken.trim();
  }
  if (activeDaemonBearerToken) {
    return activeDaemonBearerToken;
  }
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      const stored = window.localStorage.getItem('caelus_daemon_bearer_token');
      if (stored && stored.trim().length > 0) return stored.trim();
    } catch {
      // Ignore
    }
  }
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const envTok = proc?.env?.CAELUS_SESSION_TOKEN;
  if (envTok && envTok.trim().length > 0) {
    return envTok.trim();
  }
  return null;
}

/**
 * Builds `Authorization: Bearer <token>` headers when a local session token is configured.
 */
export function resolveDaemonAuthHeaders(explicitToken?: string): Record<string, string> {
  const tok = getDaemonBearerToken(explicitToken);
  return tok ? { Authorization: `Bearer ${tok}` } : {};
}

export interface DaemonVaultIngestPayload {
  entity_id: string;
  entity_type: EntityType;
  domain_channel: string;
  source_uri: string;
  source_tier: SourceTier;
  ttl_seconds: number;
  payload_json: Record<string, unknown>;
}

export async function fetchDaemonHealth(timeoutMs = 500): Promise<DaemonHealthContract | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const resp = await fetch(`${CAELUS_DAEMON_ORIGIN}/api/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!resp.ok) return null;
    return (await resp.json()) as DaemonHealthContract;
  } catch {
    return null;
  }
}

export async function setDaemonAirgapStrict(
  airgapStrict: boolean,
  timeoutMs = 500,
  authToken?: string
): Promise<{ airgap_strict: boolean } | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const resp = await fetch(`${CAELUS_DAEMON_ORIGIN}/api/airgap`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...resolveDaemonAuthHeaders(authToken),
      },
      body: JSON.stringify({ airgap_strict: airgapStrict }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    return (await resp.json()) as { airgap_strict: boolean };
  } catch {
    return null;
  }
}

export async function ingestDaemonVaultRecord(
  payload: DaemonVaultIngestPayload,
  timeoutMs = 600,
  authToken?: string
): Promise<{ record_id: string; sha256_hex: string } | null> {
  if (typeof fetch !== 'function') return null;
  const authHeaders = resolveDaemonAuthHeaders(authToken);
  const isRealBrowser =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    !/jsdom/i.test(navigator.userAgent || '');
  if (isRealBrowser && Object.keys(authHeaders).length === 0) {
    return null;
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const resp = await fetch(`${CAELUS_DAEMON_ORIGIN}/api/vault/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    return (await resp.json()) as { record_id: string; sha256_hex: string };
  } catch {
    return null;
  }
}

export async function searchDaemonFts(
  query: string,
  limit = 20,
  timeoutMs = 600,
  moduleCode?: string,
  authToken?: string
): Promise<HybridSearchHit[]> {
  const q = query.trim();
  const mod = moduleCode?.trim() || '';
  if ((!q && !mod) || typeof fetch !== 'function') return [];
  const authHeaders = resolveDaemonAuthHeaders(authToken);
  const isRealBrowser =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    !/jsdom/i.test(navigator.userAgent || '');
  if (isRealBrowser && Object.keys(authHeaders).length === 0) {
    return [];
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const qs = new URLSearchParams({ limit: String(limit) });
    if (q) qs.set('q', q);
    if (mod) qs.set('module', mod);
    const resp = await fetch(`${CAELUS_DAEMON_ORIGIN}/api/search?${qs.toString()}`, {
      headers: authHeaders,
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return [];
    const data = (await resp.json()) as { hits?: HybridSearchHit[] };
    return Array.isArray(data.hits) ? data.hits : [];
  } catch {
    return [];
  }
}

export async function callDaemonMcpRpc<T = unknown>(
  request: McpRpcRequest,
  timeoutMs = 800,
  authToken?: string
): Promise<McpRpcResponse<T> | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const resp = await fetch(`${CAELUS_DAEMON_ORIGIN}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...resolveDaemonAuthHeaders(authToken),
      },
      body: JSON.stringify(request),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    return (await resp.json()) as McpRpcResponse<T>;
  } catch {
    return null;
  }
}
