/**
 * CAELUS Ağı — Desktop / Tauri Station Bridge & Local IPC Client (C1.2 <-> C1.3).
 *
 * IMPORTANT LICENCE BOUNDARY:
 *  - `AIS-catcher` is GPL-3.0 and MUST NEVER be linked, statically compiled, or bundled inside
 *    CAELUS. The Tauri desktop app launches or listens to a user-installed external `AIS-catcher`
 *    process (or any serial/UDP NMEA 0183 feed) strictly over localhost UDP (`127.0.0.1:10110`).
 *  - Station identity uses Ed25519 keys generated locally via WebCrypto / `caelus_vault` (never
 *    passwords or email).
 *  - Local IPC calls use standard `fetch('/api/v1/desktop/station/...')`, which
 *    `src/platform/dataAccess.ts` routes to Tauri Rust when `isTauriRuntime()` is true.
 */

import { isTauriRuntime } from '../platform/dataAccess';
import { readBrowserFeatureFlags } from '../domain/flags/featureFlags';

export interface DesktopStationConfig {
  udpListenAddr: string;
  endpointBaseUrl: string;
  stationKind: 'shore' | 'ship' | 'desktop';
  label: string;
  externalAisCatcherPath: string | null;
  locationOptIn: boolean;
}

export const DEFAULT_DESKTOP_STATION_CONFIG: DesktopStationConfig = {
  udpListenAddr: '127.0.0.1:10110',
  endpointBaseUrl: 'https://app.caelusmaritime.dev',
  stationKind: 'desktop',
  label: 'CAELUS Desktop Receiver',
  externalAisCatcherPath: null,
  locationOptIn: false,
};

export interface DesktopStationCommandPlan {
  /** User-installed external AIS-catcher CLI args (GPL-3.0, separate process only). */
  aisCatcherArgs: string[];
  /** CAELUS station forwarder CLI args (outbound-only HTTPS 443). */
  stationForwarderArgs: string[];
  /** IACS UR E26 / E27 isolation reminder for shipboard installs. */
  isolationNotice: string;
}

export function buildDesktopStationCommands(
  cfg: Partial<DesktopStationConfig> = {}
): DesktopStationCommandPlan {
  const merged = { ...DEFAULT_DESKTOP_STATION_CONFIG, ...cfg };
  const [host, portStr] = merged.udpListenAddr.split(':');
  const udpHost = host || '127.0.0.1';
  const udpPort = portStr || '10110';
  return {
    aisCatcherArgs: ['-u', udpHost, udpPort, '-q'],
    stationForwarderArgs: [
      'run',
      '--udp',
      `${udpHost}:${udpPort}`,
      '--endpoint',
      merged.endpointBaseUrl,
      '--batch-max',
      '500',
      '--flush-ms',
      '10000',
    ],
    isolationNotice:
      'AIS-catcher is GPL-3.0 and runs strictly as a separate user-installed process over UDP. On ships, connect ONLY to crew/Starlink internet — never to bridge navigation or OT networks (IACS UR E26/E27).',
  };
}

export const DESKTOP_STATION_STATUS_PATH = '/api/v1/desktop/station/status' as const;
export const DESKTOP_STATION_PORTS_PATH = '/api/v1/desktop/station/ports' as const;
export const DESKTOP_STATION_START_PATH = '/api/v1/desktop/station/start' as const;
export const DESKTOP_STATION_STOP_PATH = '/api/v1/desktop/station/stop' as const;
export const DESKTOP_STATION_HEARD_PATH = '/api/v1/desktop/station/heard' as const;
export const DESKTOP_STATION_REGISTER_PAYLOAD_PATH = '/api/v1/desktop/station/register-payload' as const;
export const DESKTOP_STATION_REGISTER_PATH = '/api/v1/desktop/station/register' as const;

export type DesktopStationInputMode = 'udp' | 'serial';
export type DesktopStationFetcher = (input: string, init?: RequestInit) => Promise<Response>;

export interface DesktopStationStatus {
  ok: boolean;
  running: boolean;
  station_id: string | null;
  pubkey_hex?: string | null;
  input_mode?: DesktopStationInputMode | null;
  udp_listen_addr?: string | null;
  serial_port?: string | null;
  baud_rate?: number | null;
  endpoint_base_url?: string | null;
  batches_sent: number;
  sentences_received: number;
  sentences_queued?: number;
  last_flush_utc: string | null;
  last_error: string | null;
  linked_company?: boolean;
}

export interface DesktopSerialPortInfo {
  port_name: string;
  port_type: string | null;
  manufacturer: string | null;
  product: string | null;
  vid: number | null;
  pid: number | null;
  serial_number: string | null;
}

export interface DesktopSerialPortsResponse {
  ok: boolean;
  ports: DesktopSerialPortInfo[];
  error: string | null;
}

export interface StartDesktopStationRequest {
  mode: DesktopStationInputMode;
  udp_listen_addr?: string;
  serial_port?: string;
  baud_rate?: number;
  endpoint_base_url?: string;
  station_kind?: 'shore' | 'ship' | 'desktop';
  label?: string;
  lat?: number | null;
  lon?: number | null;
  location_opt_in?: boolean;
  flush_ms?: number;
}

export interface DesktopStationHeardSentence {
  raw: string;
  received_utc: string | null;
}

export interface DesktopStationHeardResponse {
  ok: boolean;
  station_id: string | null;
  sentences: DesktopStationHeardSentence[];
  fetched_at_utc: string | null;
  error: string | null;
}

export interface DesktopStationRegisterEnvelope {
  pubkey_hex: string;
  timestamp_utc: string;
  signature_hex: string;
  station_id?: string;
  label?: string;
  station_kind?: 'shore' | 'ship' | 'desktop';
  lat?: number | null;
  lon?: number | null;
  location_opt_in?: boolean;
}

export interface LinkDesktopStationOptions {
  label?: string;
  station_kind?: 'shore' | 'ship' | 'desktop';
  lat?: number | null;
  lon?: number | null;
  location_opt_in?: boolean;
  fetcher?: DesktopStationFetcher;
}

export interface LinkDesktopStationResult {
  ok: boolean;
  station_id: string | null;
  linked_company: boolean;
  status_code: number;
  error: string | null;
  registered_utc: string | null;
}

const MIN_STATION_FLUSH_MS = 10_000;

const defaultFetcher: DesktopStationFetcher = (input, init) => fetch(input, init);

/**
 * Returns true only inside the Tauri desktop runtime when the `native_station` feature flag
 * has not been explicitly disabled. Ordinary web browser views always return `false`.
 */
export function isNativeStationVisible(): boolean {
  if (!isTauriRuntime()) return false;
  return (readBrowserFeatureFlags() as Record<string, boolean>).native_station !== false;
}

async function readJsonSafe<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function asNonNegativeInt(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? Math.trunc(val) : 0;
}

function asNullableString(val: unknown): string | null {
  return typeof val === 'string' && val.trim().length > 0 ? val : null;
}

function normalizeStationStatus(
  raw: Record<string, unknown> | null,
  fallbackError: string | null
): DesktopStationStatus {
  if (!raw) {
    return {
      ok: false,
      running: false,
      station_id: null,
      batches_sent: 0,
      sentences_received: 0,
      last_flush_utc: null,
      last_error: fallbackError,
    };
  }
  const inputModeRaw = raw.input_mode ?? raw.mode;
  const inputMode: DesktopStationInputMode | null =
    inputModeRaw === 'udp' || inputModeRaw === 'serial' ? inputModeRaw : null;

  return {
    ok: raw.ok !== false && fallbackError === null,
    running: Boolean(raw.running),
    station_id: asNullableString(raw.station_id),
    pubkey_hex: asNullableString(raw.pubkey_hex),
    input_mode: inputMode,
    udp_listen_addr: asNullableString(raw.udp_listen_addr ?? raw.udp),
    serial_port: asNullableString(raw.serial_port),
    baud_rate:
      typeof raw.baud_rate === 'number' && Number.isFinite(raw.baud_rate) ? raw.baud_rate : null,
    endpoint_base_url: asNullableString(raw.endpoint_base_url ?? raw.endpoint),
    batches_sent: asNonNegativeInt(raw.batches_sent),
    sentences_received: asNonNegativeInt(raw.sentences_received),
    sentences_queued:
      raw.sentences_queued !== undefined ? asNonNegativeInt(raw.sentences_queued) : undefined,
    last_flush_utc: asNullableString(raw.last_flush_utc),
    last_error: asNullableString(raw.last_error) ?? asNullableString(raw.error) ?? fallbackError,
    linked_company: typeof raw.linked_company === 'boolean' ? raw.linked_company : undefined,
  };
}

export async function fetchDesktopStationStatus(
  fetcher: DesktopStationFetcher = defaultFetcher
): Promise<DesktopStationStatus> {
  try {
    const res = await fetcher(DESKTOP_STATION_STATUS_PATH, { method: 'GET' });
    const body = await readJsonSafe<Record<string, unknown>>(res);
    return normalizeStationStatus(body, res.ok ? null : `HTTP_${res.status}`);
  } catch (err) {
    return normalizeStationStatus(null, err instanceof Error ? err.message : 'STATION_UNREACHABLE');
  }
}

export async function fetchDesktopSerialPorts(
  fetcher: DesktopStationFetcher = defaultFetcher
): Promise<DesktopSerialPortsResponse> {
  try {
    const res = await fetcher(DESKTOP_STATION_PORTS_PATH, { method: 'GET' });
    const body = await readJsonSafe<Record<string, unknown>>(res);
    if (!res.ok || !body) {
      return {
        ok: false,
        ports: [],
        error: asNullableString(body?.error) ?? `HTTP_${res.status}`,
      };
    }
    const rawPorts = Array.isArray(body.ports) ? body.ports : [];
    const ports: DesktopSerialPortInfo[] = [];
    for (const item of rawPorts) {
      if (typeof item === 'string' && item.trim().length > 0) {
        ports.push({
          port_name: item.trim(),
          port_type: null,
          manufacturer: null,
          product: null,
          vid: null,
          pid: null,
          serial_number: null,
        });
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const name = asNullableString(rec.port_name ?? rec.name ?? rec.path);
        if (!name) continue;
        ports.push({
          port_name: name,
          port_type: asNullableString(rec.port_type),
          manufacturer: asNullableString(rec.manufacturer),
          product: asNullableString(rec.product),
          vid: typeof rec.vid === 'number' && Number.isFinite(rec.vid) ? rec.vid : null,
          pid: typeof rec.pid === 'number' && Number.isFinite(rec.pid) ? rec.pid : null,
          serial_number: asNullableString(rec.serial_number),
        });
      }
    }
    return {
      ok: body.ok !== false,
      ports,
      error: asNullableString(body.error),
    };
  } catch (err) {
    return {
      ok: false,
      ports: [],
      error: err instanceof Error ? err.message : 'PORTS_UNREACHABLE',
    };
  }
}

export async function startDesktopStation(
  req: StartDesktopStationRequest,
  fetcher: DesktopStationFetcher = defaultFetcher
): Promise<DesktopStationStatus> {
  const flushMs =
    typeof req.flush_ms === 'number' && Number.isFinite(req.flush_ms)
      ? Math.max(MIN_STATION_FLUSH_MS, Math.trunc(req.flush_ms))
      : MIN_STATION_FLUSH_MS;

  const payload: StartDesktopStationRequest = {
    ...req,
    udp_listen_addr:
      req.mode === 'udp'
        ? req.udp_listen_addr?.trim() || DEFAULT_DESKTOP_STATION_CONFIG.udpListenAddr
        : undefined,
    serial_port: req.mode === 'serial' ? req.serial_port?.trim() : undefined,
    baud_rate: req.mode === 'serial' ? (req.baud_rate ?? 38_400) : undefined,
    endpoint_base_url:
      req.endpoint_base_url?.trim() || DEFAULT_DESKTOP_STATION_CONFIG.endpointBaseUrl,
    station_kind: req.station_kind ?? 'desktop',
    flush_ms: flushMs,
  };

  try {
    const res = await fetcher(DESKTOP_STATION_START_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await readJsonSafe<Record<string, unknown>>(res);
    return normalizeStationStatus(body, res.ok ? null : `HTTP_${res.status}`);
  } catch (err) {
    return normalizeStationStatus(null, err instanceof Error ? err.message : 'START_FAILED');
  }
}

export async function stopDesktopStation(
  fetcher: DesktopStationFetcher = defaultFetcher
): Promise<DesktopStationStatus> {
  try {
    const res = await fetcher(DESKTOP_STATION_STOP_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const body = await readJsonSafe<Record<string, unknown>>(res);
    return normalizeStationStatus(body, res.ok ? null : `HTTP_${res.status}`);
  } catch (err) {
    return normalizeStationStatus(null, err instanceof Error ? err.message : 'STOP_FAILED');
  }
}

export async function fetchDesktopStationHeard(
  fetcher: DesktopStationFetcher = defaultFetcher
): Promise<DesktopStationHeardResponse> {
  try {
    const res = await fetcher(DESKTOP_STATION_HEARD_PATH, { method: 'GET' });
    const body = await readJsonSafe<Record<string, unknown>>(res);
    if (!res.ok || !body) {
      return {
        ok: false,
        station_id: null,
        sentences: [],
        fetched_at_utc: null,
        error: asNullableString(body?.error) ?? `HTTP_${res.status}`,
      };
    }

    const rawList = Array.isArray(body.sentences)
      ? body.sentences
      : Array.isArray(body.items)
        ? body.items
        : [];
    const sentences: DesktopStationHeardSentence[] = [];
    for (const entry of rawList) {
      if (typeof entry === 'string' && entry.trim().length > 0) {
        sentences.push({ raw: entry.trim(), received_utc: null });
      } else if (entry && typeof entry === 'object') {
        const rec = entry as Record<string, unknown>;
        const raw = asNullableString(rec.raw ?? rec.sentence ?? rec.nmea);
        if (!raw) continue;
        sentences.push({
          raw,
          received_utc: asNullableString(rec.received_utc ?? rec.heard_at_utc ?? rec.timestamp_utc),
        });
      }
    }

    return {
      ok: body.ok !== false,
      station_id: asNullableString(body.station_id),
      sentences,
      fetched_at_utc: asNullableString(body.fetched_at_utc),
      error: asNullableString(body.error),
    };
  } catch (err) {
    return {
      ok: false,
      station_id: null,
      sentences: [],
      fetched_at_utc: null,
      error: err instanceof Error ? err.message : 'HEARD_UNREACHABLE',
    };
  }
}

function extractRegisterEnvelope(
  body: Record<string, unknown> | null,
  opts: LinkDesktopStationOptions
): DesktopStationRegisterEnvelope | null {
  if (!body) return null;
  const src =
    body.payload && typeof body.payload === 'object'
      ? (body.payload as Record<string, unknown>)
      : body;
  const pubkey_hex = asNullableString(src.pubkey_hex);
  const timestamp_utc = asNullableString(src.timestamp_utc);
  const signature_hex = asNullableString(src.signature_hex);
  if (!pubkey_hex || !timestamp_utc || !signature_hex) return null;

  const envelope: DesktopStationRegisterEnvelope = {
    pubkey_hex,
    timestamp_utc,
    signature_hex,
  };
  const stationId = asNullableString(src.station_id ?? body.station_id);
  if (stationId) envelope.station_id = stationId;

  const label = asNullableString(opts.label ?? src.label);
  if (label) envelope.label = label;

  const rawKind = opts.station_kind ?? src.station_kind;
  if (rawKind === 'shore' || rawKind === 'ship' || rawKind === 'desktop') {
    envelope.station_kind = rawKind;
  } else {
    envelope.station_kind = 'desktop';
  }

  const lat = typeof opts.lat === 'number' ? opts.lat : typeof src.lat === 'number' ? src.lat : null;
  const lon = typeof opts.lon === 'number' ? opts.lon : typeof src.lon === 'number' ? src.lon : null;
  if (lat !== null && lon !== null) {
    envelope.lat = lat;
    envelope.lon = lon;
  }
  if (typeof opts.location_opt_in === 'boolean') {
    envelope.location_opt_in = opts.location_opt_in;
  } else if (typeof src.location_opt_in === 'boolean') {
    envelope.location_opt_in = src.location_opt_in;
  }

  return envelope;
}

/**
 * Links the local desktop station to the signed-in user's company:
 *  1. Requests a freshly Ed25519-signed registration envelope from local Tauri Rust
 *     (`POST /api/v1/desktop/station/register-payload`).
 *  2. Submits that signed envelope with session cookies (`credentials: 'include'`) to
 *     `POST /api/v1/desktop/station/register`.
 */
export async function linkDesktopStationToCompany(
  opts: LinkDesktopStationOptions = {}
): Promise<LinkDesktopStationResult> {
  const fetcher = opts.fetcher ?? defaultFetcher;

  const payloadReqBody: Record<string, unknown> = {
    station_kind: opts.station_kind ?? 'desktop',
  };
  if (opts.label) payloadReqBody.label = opts.label;
  if (typeof opts.lat === 'number') payloadReqBody.lat = opts.lat;
  if (typeof opts.lon === 'number') payloadReqBody.lon = opts.lon;
  if (typeof opts.location_opt_in === 'boolean') {
    payloadReqBody.location_opt_in = opts.location_opt_in;
  }

  let envelope: DesktopStationRegisterEnvelope | null = null;
  try {
    const signRes = await fetcher(DESKTOP_STATION_REGISTER_PAYLOAD_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadReqBody),
    });
    const signBody = await readJsonSafe<Record<string, unknown>>(signRes);
    if (!signRes.ok) {
      return {
        ok: false,
        station_id: null,
        linked_company: false,
        status_code: signRes.status,
        error: asNullableString(signBody?.error) ?? `SIGN_HTTP_${signRes.status}`,
        registered_utc: null,
      };
    }
    envelope = extractRegisterEnvelope(signBody, opts);
    if (!envelope) {
      return {
        ok: false,
        station_id: null,
        linked_company: false,
        status_code: signRes.status,
        error: 'INVALID_REGISTER_PAYLOAD',
        registered_utc: null,
      };
    }
  } catch (err) {
    return {
      ok: false,
      station_id: null,
      linked_company: false,
      status_code: 0,
      error: err instanceof Error ? err.message : 'REGISTER_PAYLOAD_FAILED',
      registered_utc: null,
    };
  }

  try {
    const regRes = await fetcher(DESKTOP_STATION_REGISTER_PATH, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(envelope),
    });
    const regBody = await readJsonSafe<Record<string, unknown>>(regRes);
    const ok = regRes.ok && regBody?.ok !== false;
    return {
      ok,
      station_id: asNullableString(regBody?.station_id) ?? envelope.station_id ?? null,
      linked_company: Boolean(regBody?.linked_company),
      status_code: regRes.status,
      error: ok ? null : (asNullableString(regBody?.error) ?? `REGISTER_HTTP_${regRes.status}`),
      registered_utc: asNullableString(regBody?.registered_utc),
    };
  } catch (err) {
    return {
      ok: false,
      station_id: envelope.station_id ?? null,
      linked_company: false,
      status_code: 0,
      error: err instanceof Error ? err.message : 'REGISTER_REQUEST_FAILED',
      registered_utc: null,
    };
  }
}
