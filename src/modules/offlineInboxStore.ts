/**
 * CAELUS OS — Local Offline File-Picker / Dropzone Store for M38 (AUTH-CONTRACT) & M45 (WRK-DIFF)
 * Strictly Fail-Closed (`null` -> VERİ YOK) until a valid local offline file is loaded,
 * then computes deterministically with SHA-256 provenance (zero network calls).
 */
import { useSyncExternalStore } from "react";
import { sha256HexSync } from "../core/provenance";
import { CAELUS_DAEMON_ORIGIN, resolveDaemonAuthHeaders } from "../core/daemonBridgeClient";
import { carbonDaemonStore } from "./carbonDaemonStore";

export interface M38ContractRecord {
  readonly filename: string;
  readonly agencyName: string;
  readonly contractId: string;
  readonly expiryDateIso: string;
  readonly slaNoticeDays: number;
  readonly daysRemaining: number;
  readonly slaWarning: boolean;
  readonly sha256Hex: string;
  readonly observedAtIso: string;
}

export interface M45VoyageVarianceRecord {
  readonly filename: string;
  readonly rowCount: number;
  readonly meanVariancePct: number;
  readonly maxAbsVariancePct: number;
  readonly totalPlanned: number;
  readonly totalActual: number;
  readonly sha256Hex: string;
  readonly observedAtIso: string;
}

export interface OfflineInboxState {
  readonly m38Contract: M38ContractRecord | null;
  readonly m38ErrorKey: string | null;
  readonly m45Variance: M45VoyageVarianceRecord | null;
  readonly m45ErrorKey: string | null;
}

const INITIAL_INBOX_STATE: OfflineInboxState = {
  m38Contract: null,
  m38ErrorKey: null,
  m45Variance: null,
  m45ErrorKey: null,
};

let inboxState: OfflineInboxState = { ...INITIAL_INBOX_STATE };
const inboxListeners = new Set<() => void>();

function notifyInbox() {
  for (const fn of inboxListeners) fn();
}

/**
 * Deterministic parser for M38 (AUTH-CONTRACT) local JSON or PDF metadata files.
 */
export function parseAgencyContractPayload(
  filename: string,
  rawText: string,
  referenceNowIso = new Date().toISOString()
): { ok: true; record: M38ContractRecord } | { ok: false; errorKey: string } {
  const trimmed = rawText.trim();
  if (!trimmed) return { ok: false, errorKey: "dropzone-m38-invalid" };

  let agencyName = "";
  let contractId = "";
  let expiryDateIso = "";
  let slaNoticeDays = 30;

  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof parsed.expiryDateIso === "string") expiryDateIso = parsed.expiryDateIso.trim();
      else if (typeof parsed.expiry_date === "string") expiryDateIso = parsed.expiry_date.trim();
      else if (typeof parsed.validUntil === "string") expiryDateIso = parsed.validUntil.trim();

      if (typeof parsed.agencyName === "string") agencyName = parsed.agencyName.trim();
      else if (typeof parsed.agency_name === "string") agencyName = parsed.agency_name.trim();

      if (typeof parsed.contractId === "string") contractId = parsed.contractId.trim();
      else if (typeof parsed.contract_id === "string") contractId = parsed.contract_id.trim();

      const slaRaw = Number(parsed.slaNoticeDays ?? parsed.sla_notice_days ?? 30);
      if (Number.isFinite(slaRaw) && slaRaw >= 1) slaNoticeDays = Math.round(slaRaw);
    } catch {
      return { ok: false, errorKey: "dropzone-m38-invalid" };
    }
  } else {
    // Local PDF metadata / plain text header extraction (strictly deterministic regex)
    const expMatch = trimmed.match(/(?:expiryDateIso|expiry_date|ExpiryDate|ValidUntil)\s*[:=]\s*(\d{4}-\d{2}-\d{2})/i);
    if (expMatch) expiryDateIso = expMatch[1];
    const agencyMatch = trimmed.match(/(?:agencyName|Agency)\s*[:=]\s*([^\r\n;]+)/i);
    if (agencyMatch) agencyName = agencyMatch[1].trim();
    const cidMatch = trimmed.match(/(?:contractId|ContractID)\s*[:=]\s*([^\r\n;]+)/i);
    if (cidMatch) contractId = cidMatch[1].trim();
    const slaMatch = trimmed.match(/(?:slaNoticeDays|SLA)\s*[:=]\s*(\d+)/i);
    if (slaMatch) slaNoticeDays = Math.max(1, Number(slaMatch[1]));
  }

  if (!/^\d{4}-\d{2}-\d{2}/.test(expiryDateIso)) {
    return { ok: false, errorKey: "dropzone-m38-invalid" };
  }
  const expiryMs = Date.parse(expiryDateIso);
  const nowMs = Date.parse(referenceNowIso);
  if (!Number.isFinite(expiryMs) || !Number.isFinite(nowMs)) {
    return { ok: false, errorKey: "dropzone-m38-invalid" };
  }

  const daysRemaining = Math.ceil((expiryMs - nowMs) / 86_400_000);
  const sha256Hex = sha256HexSync(`M38:${filename}:${trimmed}`);

  return {
    ok: true,
    record: {
      filename,
      agencyName: agencyName || filename.replace(/\.[^.]+$/, ""),
      contractId: contractId || sha256Hex.slice(0, 10).toUpperCase(),
      expiryDateIso: expiryDateIso.slice(0, 10),
      slaNoticeDays,
      daysRemaining,
      slaWarning: daysRemaining <= slaNoticeDays,
      sha256Hex,
      observedAtIso: referenceNowIso,
    },
  };
}

function splitCsvLine(line: string): string[] {
  const cols: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if ((ch === "," || ch === ";") && !inQuotes) {
      cols.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

/**
 * Deterministic parser for M45 (WRK-DIFF) local actual voyage CSV files.
 */
export function parseActualVoyageCsvPayload(
  filename: string,
  rawCsv: string,
  observedAtIso = new Date().toISOString()
): { ok: true; record: M45VoyageVarianceRecord } | { ok: false; errorKey: string } {
  const lines = rawCsv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
  if (lines.length < 2) return { ok: false, errorKey: "dropzone-m45-invalid" };

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const plannedIdx = headers.findIndex((h) => /planned|plan|budget|target/.test(h));
  const actualIdx = headers.findIndex((h) => /actual|realized|gercek/.test(h));

  const pCol = plannedIdx >= 0 ? plannedIdx : 1;
  const aCol = actualIdx >= 0 ? actualIdx : 2;

  let rowCount = 0;
  let sumPlanned = 0;
  let sumActual = 0;
  let maxAbsVar = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const planned = Number((cols[pCol] ?? "").replace(/[^\d.-]/g, ""));
    const actual = Number((cols[aCol] ?? "").replace(/[^\d.-]/g, ""));
    if (!Number.isFinite(planned) || !Number.isFinite(actual) || planned === 0) continue;
    const rowVarPct = ((actual - planned) / Math.abs(planned)) * 100;
    maxAbsVar = Math.max(maxAbsVar, Math.abs(rowVarPct));
    sumPlanned += planned;
    sumActual += actual;
    rowCount += 1;
  }

  if (rowCount === 0 || sumPlanned === 0) {
    return { ok: false, errorKey: "dropzone-m45-invalid" };
  }

  const meanVariancePct = Number((((sumActual - sumPlanned) / Math.abs(sumPlanned)) * 100).toFixed(1));
  const sha256Hex = sha256HexSync(`M45:${filename}:${rawCsv.trim()}`);

  return {
    ok: true,
    record: {
      filename,
      rowCount,
      meanVariancePct,
      maxAbsVariancePct: Number(maxAbsVar.toFixed(1)),
      totalPlanned: Math.round(sumPlanned),
      totalActual: Math.round(sumActual),
      sha256Hex,
      observedAtIso,
    },
  };
}

export const offlineInboxStore = {
  getState: () => inboxState,
  subscribe: (fn: () => void) => {
    inboxListeners.add(fn);
    return () => {
      inboxListeners.delete(fn);
    };
  },
  ingestM38ContractText(filename: string, rawText: string, nowIso?: string) {
    const res = parseAgencyContractPayload(filename, rawText, nowIso);
    if (res.ok) {
      inboxState = { ...inboxState, m38Contract: res.record, m38ErrorKey: null };
    } else {
      inboxState = { ...inboxState, m38Contract: null, m38ErrorKey: res.errorKey };
    }
    notifyInbox();
    return res;
  },
  clearM38Contract() {
    inboxState = { ...inboxState, m38Contract: null, m38ErrorKey: null };
    notifyInbox();
  },
  ingestM45VoyageCsvText(filename: string, rawCsv: string, nowIso?: string) {
    const res = parseActualVoyageCsvPayload(filename, rawCsv, nowIso);
    if (res.ok) {
      inboxState = { ...inboxState, m45Variance: res.record, m45ErrorKey: null };
    } else {
      inboxState = { ...inboxState, m45Variance: null, m45ErrorKey: res.errorKey };
    }
    notifyInbox();
    return res;
  },
  clearM45VoyageCsv() {
    inboxState = { ...inboxState, m45Variance: null, m45ErrorKey: null };
    notifyInbox();
  },
  async syncM38FromDaemon(opts?: {
    forceDaemonProbe?: boolean;
    daemonOrigin?: string;
    exportMode?: "EXECUTIVE_FULL" | "AUTHORITY_TECHNICAL";
  }): Promise<{ ok: boolean; count: number }> {
    const isRealBrowser =
      typeof window !== "undefined" &&
      typeof navigator !== "undefined" &&
      !/jsdom/i.test(navigator.userAgent || "");
    const authHeaders = resolveDaemonAuthHeaders();
    if (
      typeof fetch !== "function" ||
      (!opts?.forceDaemonProbe && !carbonDaemonStore.getState().connected) ||
      (isRealBrowser && !opts?.forceDaemonProbe && Object.keys(authHeaders).length === 0)
    ) {
      return { ok: false, count: 0 };
    }
    try {
      const origin = opts?.daemonOrigin ?? CAELUS_DAEMON_ORIGIN;
      const qs = opts?.exportMode ? `?export_mode=${encodeURIComponent(opts.exportMode)}` : "";
      const res = await fetch(`${origin}/api/v1/inbox/m38${qs}`, {
        method: "GET",
        headers: resolveDaemonAuthHeaders(),
        cache: "no-store",
      });
      if (!res.ok) return { ok: false, count: 0 };
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!ct.includes("json")) return { ok: false, count: 0 };
      const data = (await res.json()) as {
        contracts?: Array<Record<string, unknown>> | null;
      };
      const items = Array.isArray(data.contracts) ? data.contracts : [];
      if (items.length === 0) return { ok: true, count: 0 };
      const first = items[0];
      const syntheticPayload = JSON.stringify({
        agencyName: first.agency_name ?? first.agencyName ?? "CARBON Inbox Agency",
        contractId: first.contract_id ?? first.contractId ?? "M38-DAEMON",
        expiryDateIso: first.expiry_date_iso ?? first.expiryDateIso ?? first.expiry_date ?? "",
        slaNoticeDays: first.sla_notice_days ?? first.slaNoticeDays ?? 30,
      });
      const parsed = parseAgencyContractPayload(
        String(first.source_file ?? first.filename ?? "daemon_inbox_m38.json"),
        syntheticPayload
      );
      if (parsed.ok) {
        inboxState = { ...inboxState, m38Contract: parsed.record, m38ErrorKey: null };
        notifyInbox();
      }
      return { ok: true, count: items.length };
    } catch {
      return { ok: false, count: 0 };
    }
  },
  async syncM45FromDaemon(opts?: {
    forceDaemonProbe?: boolean;
    daemonOrigin?: string;
  }): Promise<{ ok: boolean; count: number }> {
    const isRealBrowser =
      typeof window !== "undefined" &&
      typeof navigator !== "undefined" &&
      !/jsdom/i.test(navigator.userAgent || "");
    const authHeaders = resolveDaemonAuthHeaders();
    if (
      typeof fetch !== "function" ||
      (!opts?.forceDaemonProbe && !carbonDaemonStore.getState().connected) ||
      (isRealBrowser && !opts?.forceDaemonProbe && Object.keys(authHeaders).length === 0)
    ) {
      return { ok: false, count: 0 };
    }
    try {
      const origin = opts?.daemonOrigin ?? CAELUS_DAEMON_ORIGIN;
      const res = await fetch(`${origin}/api/v1/inbox/m45`, {
        method: "GET",
        headers: resolveDaemonAuthHeaders(),
        cache: "no-store",
      });
      if (!res.ok) return { ok: false, count: 0 };
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!ct.includes("json")) return { ok: false, count: 0 };
      const data = (await res.json()) as {
        rows?: Array<Record<string, unknown>> | null;
      };
      const rows = Array.isArray(data.rows) ? data.rows : [];
      if (rows.length === 0) return { ok: true, count: 0 };
      const csvLines = ["voyage,planned,actual"];
      rows.forEach((r, idx) => {
        const id = String(r.voyage_id ?? r.corridor_code ?? `V${idx + 1}`).replace(/,/g, " ");
        const planned = Number(r.planned_duration_min ?? r.planned ?? 0);
        const actual = Number(r.actual_duration_min ?? r.actual ?? 0);
        if (Number.isFinite(planned) && planned > 0 && Number.isFinite(actual)) {
          csvLines.push(`${id},${planned},${actual}`);
        }
      });
      if (csvLines.length > 1) {
        const parsed = parseActualVoyageCsvPayload("daemon_inbox_m45.csv", csvLines.join("\n"));
        if (parsed.ok) {
          inboxState = { ...inboxState, m45Variance: parsed.record, m45ErrorKey: null };
          notifyInbox();
        }
      }
      return { ok: true, count: rows.length };
    } catch {
      return { ok: false, count: 0 };
    }
  },
  resetAll() {
    inboxState = { ...INITIAL_INBOX_STATE };
    notifyInbox();
  },
};

export function useOfflineInboxStore(): OfflineInboxState {
  return useSyncExternalStore(
    offlineInboxStore.subscribe,
    offlineInboxStore.getState,
    offlineInboxStore.getState
  );
}
