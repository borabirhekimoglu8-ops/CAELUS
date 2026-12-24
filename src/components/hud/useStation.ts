/** What is known about the CAELUS station on this ship's own computer: whether it answers, how fresh its data is, and the evidence for it. */
import type { DaemonHealthContract, ProvenanceEnvelope } from "../../../contracts/neon_carbon_bridge";
import { useI18n } from "../../i18n";
import { useCarbonDaemonStore } from "../../modules/registry";
import { sha256HexSync } from "../../core/provenance";

export function useStation(daemonHealthProp?: DaemonHealthContract | null, wsConnectedProp?: boolean) {
  const { tf } = useI18n();
  const daemonStore = useCarbonDaemonStore();
  const daemonHealth = daemonHealthProp !== undefined ? daemonHealthProp : daemonStore.health;
  const wsConnected = wsConnectedProp !== undefined ? wsConnectedProp : daemonStore.wsConnected;
  const sseConnected = daemonStore.sseConnected;
  const daemonOnline = daemonHealth?.status === "OK";
  const airgapStrict = daemonHealth?.airgap_strict ?? daemonStore.airgapStrict;
  const activeTransportLabel =
    wsConnected && sseConnected
      ? "SSE+WS"
      : sseConnected
        ? "SSE"
        : wsConnected
          ? "WS"
          : "HTTP";

  const observedMs = daemonHealth?.timestamp_utc ? Date.parse(daemonHealth.timestamp_utc) : NaN;
  const ageSec = Number.isFinite(observedMs) ? Math.max(0, Math.round((Date.now() - observedMs) / 1000)) : null;
  const freshnessKind: "live" | "stale" | "4d" = !daemonOnline
    ? "4d"
    : ageSec !== null && ageSec > 300
      ? "stale"
      : "live";

  const minUnit = tf("unit-min");
  const freshnessAgeBadge =
    freshnessKind === "stale" && ageSec !== null
      ? ageSec >= 3600
        ? `${Math.floor(ageSec / 3600)}h`
        : `${Math.max(1, Math.floor(ageSec / 60))}${minUnit}`
      : freshnessKind === "live" && ageSec !== null
        ? `${ageSec}s`
        : "4D";

  const provenance: ProvenanceEnvelope = {
    sourceUri: daemonOnline
      ? "http://127.0.0.1:8787/api/health"
      : "local://caelus-offline-vault",
    sourceTier: daemonOnline ? "LIVE_TELEMETRY" : "USER_VAULT",
    observedAtIso: daemonHealth?.timestamp_utc ?? new Date().toISOString(),
    ttlSeconds: 300,
    sha256Hex: sha256HexSync(
      `caelus-health:${daemonOnline ? "online" : "offline"}:${daemonHealth?.version ?? "4.0.0"}:${daemonHealth?.verified_records ?? 0}:${daemonHealth?.timestamp_utc ?? ""}`
    ),
    schemaVersion: daemonHealth?.version ?? "fail-closed",
  };
  const lineage = [
    `1. CARBON caelus_daemon (127.0.0.1:8787 /api/health + /api/v1/snapshot + /api/sse + /api/stream [${activeTransportLabel}])`,
    "2. Contract: contracts/neon_carbon_bridge.ts (Zero External Fetch)",
    daemonOnline
      ? `3. Verified Records: ${daemonHealth?.verified_records ?? 0} • Inbox: ${daemonHealth?.inbox_dir ?? "./inbox"}${daemonStore.workingSetMib != null ? ` • RAM: ${daemonStore.workingSetMib} MiB` : ""}${daemonStore.vaultHeadBlake3 ? ` • Head: ${daemonStore.vaultHeadBlake3.slice(0, 12)}` : ""}`
      : `3. ${tf("diag-fail-closed-data-missing")}`,
  ];

  return { health: daemonHealth, online: daemonOnline, airgapStrict, transport: activeTransportLabel, freshness: freshnessKind, age: freshnessAgeBadge, provenance, lineage };
}
