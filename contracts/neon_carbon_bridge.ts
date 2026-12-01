/**
 * CAELUS OS — Strict TypeScript Bridge Contract (CARBON <-> NEON)
 * Browser UI MUST ONLY communicate with http://127.0.0.1:8787 (Zero external fetch).
 */

export const CAELUS_DAEMON_ORIGIN = "http://127.0.0.1:8787" as const;

export type SourceTier =
  | "USER_VAULT"
  | "OFFICIAL_REGISTRY"
  | "LIVE_TELEMETRY"
  | "SPATIAL_GRID"
  | "HEADLESS_HARVEST";

export type EntityType =
  | "port"
  | "vessel"
  | "competitor"
  | "sales_channel"
  | "agency"
  | "hinterland"
  | "customer_pool"
  | "authority"
  | "regulation"
  | "sanction"
  | "vault_artifact";

export interface ProvenanceEnvelope {
  sourceUri: string;
  sourceTier: SourceTier;
  observedAtIso: string;
  ttlSeconds: number;
  sha256Hex: string;
  schemaVersion: string;
}

export interface DaemonHealthContract {
  status: "OK" | "DEGRADED";
  version: string;
  airgap_strict: boolean;
  verified_records: number;
  inbox_dir: string;
  timestamp_utc: string;
}

export interface HybridSearchHit {
  record_id: string;
  entity_id: string;
  entity_type: EntityType;
  domain_channel: string;
  source_tier: SourceTier;
  observed_at_iso: string;
  ttl_seconds: number;
  sha256_hex: string;
  payload_json: Record<string, unknown>;
}

export interface McpRpcRequest {
  jsonrpc: "2.0";
  id: string | number;
  method: "initialize" | "tools/list" | "tools/call";
  params?: Record<string, unknown>;
}

export interface McpRpcResponse<T = unknown> {
  jsonrpc: "2.0";
  id: string | number;
  result?: T;
  error?: { code: number; message: string };
}

export type DaemonStreamEvent =
  | {
      type: "INBOX_ARTIFACT_DETECTED";
      file: string;
      extension: string;
      size_bytes: number;
      sha256_hex: string;
      detected_at_iso: string;
    }
  | {
      type: "VAULT_RECORD_INGESTED";
      record_id: string;
      entity_id: string;
      sha256_hex: string;
    }
  | {
      type: "AIRGAP_STATE_CHANGED";
      airgap_strict: boolean;
    };
