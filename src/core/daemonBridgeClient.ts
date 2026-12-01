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
  timeoutMs = 500
): Promise<{ airgap_strict: boolean } | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const resp = await fetch(`${CAELUS_DAEMON_ORIGIN}/api/airgap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
  timeoutMs = 600
): Promise<{ record_id: string; sha256_hex: string } | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const resp = await fetch(`${CAELUS_DAEMON_ORIGIN}/api/vault/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
  timeoutMs = 600
): Promise<HybridSearchHit[]> {
  const q = query.trim();
  if (!q || typeof fetch !== 'function') return [];
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const resp = await fetch(
      `${CAELUS_DAEMON_ORIGIN}/api/search?q=${encodeURIComponent(q)}&limit=${limit}`,
      { signal: ctrl.signal }
    );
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
  timeoutMs = 800
): Promise<McpRpcResponse<T> | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const resp = await fetch(`${CAELUS_DAEMON_ORIGIN}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
