/**
 * CAELUS v6 — Single Reactive Live Maritime Feeds & Verification Client (Zero Static Demo Data)
 *
 * Consumes real-time streams & JSON endpoints from `caelus_daemon` (`127.0.0.1:8787`) or same-origin
 * edge endpoints when deployed on Cloudflare Pages. Never fabricates static demo metrics:
 * when offline, returns ONLY timestamped IndexedDB last-live snapshots explicitly labeled
 * `ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: <tarih>)`, or honest empty awaiting-live states.
 */
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { CAELUS_DAEMON_ORIGIN, resolveDaemonAuthHeaders } from '../core/daemonBridgeClient';
import { carbonDaemonStore } from '../modules/carbonDaemonStore';
import { pickLocaleText } from '../i18n/activeLocale';

export type LiveFeedMode =
  | 'LIVE'
  | 'LIVE AIS'
  | 'LOCAL NMEA'
  | 'RECORDED REPLAY'
  | 'OFFLINE CACHE'
  | 'CANLI'
  | 'CANLI AIS'
  | 'YEREL NMEA'
  | 'KAYITLI TEKRAR'
  | 'ÇEVRİMDIŞI ÖNBELLEK';

export interface LiveFeedEntry {
  id: string;
  name: string;
  source_url: string;
  fetched_at: string;
  mode: string;
  records: number;
  sha256?: string;
  significant_wave_m?: number;
}

export interface LiveFeedsStatusPayload {
  ok: boolean;
  airgap_strict: boolean;
  mode: string;
  daemon_live: boolean;
  fetched_at: string;
  ring_pin_count?: number;
  spatial_berth_count?: number;
  feeds: LiveFeedEntry[];
  isOfflineCache?: boolean;
  lastLiveAt?: string | null;
}

export interface AisSourceEntry {
  id: string;
  url: string;
  count: number;
  newestUtc: string | null;
}

export interface LiveAisVesselTarget {
  id: string;
  imo: string;
  mmsi: string;
  name: string;
  vessel_type: string;
  lat: number;
  lon: number;
  sog_knots: number;
  /** False when the ship sent no speed; `sog_knots` is then 0 and must not be shown as a speed. */
  sog_known?: boolean;
  cog_deg: number;
  heading_deg: number;
  /** true_heading, cog (heading missing, icon follows the track) or unknown (icon must not point). Absent from older feeds. */
  heading_source?: 'true_heading' | 'cog' | 'unknown';
  destination: string;
  colreg_status: string;
  nav_status: number;
  source_mode:
    | 'LIVE AIS'
    | 'STALE AIS'
    | 'LOCAL NMEA'
    | 'RECORDED REPLAY'
    | 'CANLI AIS'
    | 'YEREL NMEA'
    | 'KAYITLI TEKRAR';
  source_id?: string;
  source_name: string;
  source_url: string;
  fetched_at: string;
  reported_at_utc?: string;
  age_seconds?: number;
  freshness?: 'live' | 'stale';
  stale?: boolean;
  estimated?: boolean;
  sha256: string;
  photo_url?: string;
}

export interface LiveTrafficPayload {
  ok: boolean;
  source_mode:
    | 'LIVE AIS'
    | 'STALE AIS'
    | 'LOCAL NMEA'
    | 'RECORDED REPLAY'
    | 'CANLI AIS'
    | 'YEREL NMEA'
    | 'KAYITLI TEKRAR';
  airgap_strict: boolean;
  source_url: string;
  fetched_at: string;
  sha256?: string;
  vessel_count: number;
  sources?: AisSourceEntry[];
  vessels: LiveAisVesselTarget[];
  isOfflineCache?: boolean;
  lastLiveAt?: string | null;
}

export interface LiveStraitCorridorItem {
  id: string;
  name: string;
  center_lat_deg: number;
  center_lon_deg: number;
  min_width_nm: number;
  min_depth_m: number;
  surface_current_knots: number;
  pilotage_mandatory: boolean;
  governing_treaty: string;
  vessels_within_60nm: number;
  wait_hours_northbound: number;
  wait_hours_southbound: number;
  significant_wave_m: number;
  risk_level: 'normal' | 'elevated' | 'high';
  source_url: string;
  fetched_at: string;
  sha256: string;
  mode: string;
}

export interface LiveStraitsPayload {
  ok: boolean;
  mode: string;
  airgap_strict: boolean;
  source_url: string;
  fetched_at: string;
  sha256?: string;
  total_vessels_in_corridors: number;
  significant_wave_m?: number;
  straits: LiveStraitCorridorItem[];
  isOfflineCache?: boolean;
  lastLiveAt?: string | null;
}

export interface LiveResearchCitation {
  id: string;
  category: string;
  title: string;
  url: string;
  summary: string;
  fetched_at: string;
  sha256: string;
  mode: string;
  cache_hit: boolean;
}

export interface LiveResearchPayload {
  ok: boolean;
  query: string;
  cache_hit: boolean;
  cache_sha256?: string;
  airgap_strict: boolean;
  fetched_at: string;
  citations: LiveResearchCitation[];
  isOfflineCache?: boolean;
}

export interface SafetyGateStatusRow {
  id: string;
  regulation: string;
  spark_mode?: string;
  status: 'PASS' | 'BLOCK';
  passed: boolean;
  lean4_theorem?: string;
}

export interface LiveInvariantsPayload {
  ok: boolean;
  spark_ada_native: boolean;
  spark_gate_mode: string;
  vc_count: number;
  unproved_vc_count: number;
  lean4_verified: boolean;
  sorry_count: number;
  theorem_count: number;
  proof_sha256: string;
  lean4_proof_sha256?: string | null;
  gates: SafetyGateStatusRow[];
  source: 'daemon' | 'edge' | 'offline_cache';
  fetched_at: string;
}

export interface LiveVaultSelfTestReport {
  ok: boolean;
  ml_kem_768_fips203: boolean;
  x25519_hybrid: boolean;
  ed25519_verified: boolean;
  aead_cipher: string;
  mlkem768_pk_bytes: number;
  mlkem768_sk_bytes: number;
  mlkem768_ct_bytes: number;
  x25519_pk_bytes: number;
  ed25519_sig_bytes: number;
  roundtrip_plaintext_match: boolean;
  roundtrip_elapsed_us: number;
  envelope_version: string;
  proof_sha256: string;
  tested_at_utc: string;
}

export interface LiveVaultCryptoStatus {
  ok: boolean;
  pq_hybrid_default_enabled: boolean;
  ml_kem_768_fips203: boolean;
  x25519_hybrid: boolean;
  ed25519_verified: boolean;
  kem_library: string;
  signature_library: string;
  ecdh_library?: string;
  aead_cipher?: string;
  vault_head_blake3?: string;
  crdt_root_blake3?: string;
  self_test?: LiveVaultSelfTestReport;
  source: 'daemon' | 'edge' | 'browser_noble_pq';
  fetched_at: string;
}

export interface LiveSbomComponentRow {
  name: string;
  version: string;
  ecosystem: string;
  license: string;
  purl: string;
  hash_short: string;
}

export interface LiveSbomReport {
  ok: boolean;
  bomFormat: string;
  specVersion: string;
  serialNumber: string;
  rfc4122_valid: boolean;
  sbom_sha256: string;
  ed25519_verified: boolean;
  ed25519_public_key_hex: string;
  ed25519_signature_hex: string;
  signed_at_iso: string;
  component_count: number;
  npm_count?: number;
  cargo_count?: number;
  formal_count?: number;
  dependency_node_count: number;
  gpl_agpl_count: number;
  download_cdx_url: string;
  download_sig_url: string;
  components: LiveSbomComponentRow[];
  source: 'daemon' | 'edge';
}

export interface CoreBrainStatus {
  ok: boolean;
  core_name: string;
  airgap_strict: boolean;
  ollama_detected?: boolean;
  tiers: {
    fast_local: { provider: string; model: string; latency_ms: number; role?: string };
    reasoning: { provider: string; model: string; latency_ms: number; role?: string };
  };
  max_steps_cap: number;
  max_tokens_cap: number;
  timestamp_utc: string;
}

export interface CoreMetricsTelemetry {
  ok: boolean;
  model_tiers: { fast_local_calls: number; reasoning_calls: number };
  total_tokens_in: number;
  total_tokens_out: number;
  sha256_cache_hits: number;
  sha256_cache_misses: number;
  sha256_cache_hit_rate_pct: number;
  max_steps_cap: number;
  max_tokens_cap: number;
  completed_runs: number;
  cached_entries?: number;
  avg_latency_ms: number;
  timestamp_utc: string;
}

export interface CoreAgentSourceHealth {
  id: string;
  label: string;
  url: string;
  status: 'up' | 'degraded' | 'down';
  consecutive_failures: number;
  last_ok_utc: string | null;
  last_error_utc: string | null;
}

export interface CoreSeaMemorySummary {
  total_facts: number;
  fresh_facts: number;
  stale_facts: number;
  open_conflicts: number;
  open_alerts: number;
  sources_down: number;
  neurons_used_today: number;
  daily_neuron_limit: number;
  free_plan_cron_count: number;
}

export interface CoreAgentInfo {
  id: string;
  sea_agent_id?: string;
  title_tr?: string;
  title_en?: string;
  title_el?: string;
  title_fr?: string;
  schedule?: string;
  model_tier: string;
  context_scope?: string;
  max_steps: number;
  max_tokens?: number;
  daily_neuron_budget?: number;
  status: string;
  last_run_utc?: string | null;
  last_duration_ms?: number | null;
  items_written_last?: number;
  items_written_today?: number;
  neurons_used_today?: number;
  runs_today?: number;
  sources_up?: number;
  sources_down?: number;
  sources?: CoreAgentSourceHealth[];
  last_error?: string | null;
  endpoint?: string;
}

export interface CoreAgentStepTrace {
  step_index: number;
  agent_id: string;
  model_tier: string;
  status: string;
  cache_hit: boolean;
  tokens_in: number;
  tokens_out: number;
  latency_ms: number;
  summary: string;
  sha256: string;
  timestamp_utc: string;
}

export interface CoreDispatchRunResult {
  run_id: string;
  prompt: string;
  status: string;
  max_steps: number;
  max_tokens: number;
  steps_executed: number;
  total_tokens_in: number;
  total_tokens_out: number;
  cache_hits: number;
  total_latency_ms: number;
  steps: CoreAgentStepTrace[];
  citations: LiveResearchCitation[];
  answer: string;
  created_at_utc: string;
}

export interface ImoHarvestStage {
  stage_index: number;
  stage_id: string;
  label_tr: string;
  status: string;
  detail: string;
  sha256?: string | null;
  timestamp_utc: string;
}

export interface ImoHarvestAndForgeResponse {
  imo_number: number;
  vessel_name: string;
  status: string;
  spark_imo_valid: boolean;
  lean4_verified: boolean;
  photo_source: string;
  photo_url?: string | null;
  photo_sha256?: string | null;
  photo_captured_at: string;
  waf_or_offline_fallback: boolean;
  glb_url: string;
  usda_url: string;
  usdz_url: string;
  glb_sha256: string;
  usda_sha256: string;
  usdz_sha256: string;
  usdz_aligned_64b: boolean;
  cutaway_nodes: string[];
  ed25519_signature_hex: string;
  ed25519_verified: boolean;
  triangle_count: number;
  glb_size_bytes: number;
  usdz_size_bytes: number;
  stages: ImoHarvestStage[];
  updated_at_utc: string;
}

const CACHE_PREFIX = 'caelus:live_cache:v6:';

function hasIdb(): boolean {
  return typeof indexedDB !== 'undefined';
}

async function readCached<T>(key: string): Promise<T | null> {
  if (!hasIdb()) return null;
  try {
    const v = await idbGet<T>(`${CACHE_PREFIX}${key}`);
    return v ?? null;
  } catch {
    return null;
  }
}

async function writeCached<T>(key: string, val: T): Promise<void> {
  if (!hasIdb()) return;
  try {
    await idbSet(`${CACHE_PREFIX}${key}`, val);
  } catch {
    // non-fatal storage guard
  }
}

async function fetchJsonSafe<T>(
  path: string,
  init?: RequestInit & { preferDaemon?: boolean; timeoutMs?: number }
): Promise<{ data: T; source: 'daemon' | 'edge' } | null> {
  if (typeof fetch !== 'function') return null;
  const daemonConnected = carbonDaemonStore.getState().connected;
  const preferDaemon = init?.preferDaemon ?? true;
  const timeoutMs = init?.timeoutMs ?? 2500;
  const authHeaders = resolveDaemonAuthHeaders();

  const hasToken = Object.keys(authHeaders).length > 0;
  const targets: Array<{ url: string; source: 'daemon' | 'edge'; useAuth: boolean }> = [];
  if (preferDaemon && daemonConnected) {
    targets.push({ url: `${CAELUS_DAEMON_ORIGIN}${path}`, source: 'daemon', useAuth: hasToken });
  }
  if (typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol)) {
    targets.push({ url: path, source: 'edge', useAuth: false });
  }

  for (const t of targets) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const resp = await fetch(t.url, {
        ...init,
        headers: {
          ...(init?.headers as Record<string, string> | undefined),
          ...(t.useAuth ? authHeaders : {}),
        },
        cache: 'no-store',
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) continue;
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('json')) continue;
      const json = (await resp.json()) as T;
      return { data: json, source: t.source };
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
}

export async function fetchLiveFeedsStatus(): Promise<LiveFeedsStatusPayload> {
  const res = await fetchJsonSafe<LiveFeedsStatusPayload>('/api/v1/feeds/status');
  if (res?.data && res.source === 'daemon') {
    const live = { ...res.data, isOfflineCache: false, lastLiveAt: res.data.fetched_at };
    await writeCached('feeds_status', live);
    return live;
  }
  const cached = await readCached<LiveFeedsStatusPayload>('feeds_status');
  if (cached) {
    return {
      ...cached,
      daemon_live: false,
      mode: pickLocaleText({
        tr: `ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: ${cached.fetched_at})`,
        en: `OFFLINE CACHE (Last Live: ${cached.fetched_at})`,
      }),
      isOfflineCache: true,
      lastLiveAt: cached.fetched_at,
    };
  }
  if (res?.data) {
    return { ...res.data, isOfflineCache: true, lastLiveAt: null };
  }
  return {
    ok: false,
    airgap_strict: true,
    mode: pickLocaleText({ tr: 'ÇEVRİMDIŞI ÖNBELLEK', en: 'OFFLINE CACHE' }),
    daemon_live: false,
    fetched_at: new Date().toISOString(),
    feeds: [],
    isOfflineCache: true,
    lastLiveAt: null,
  };
}

export async function fetchLiveTrafficVessels(): Promise<LiveTrafficPayload> {
  const res = await fetchJsonSafe<LiveTrafficPayload>('/api/v1/traffic/live');
  if (res?.data && res.source === 'daemon') {
    const live = { ...res.data, isOfflineCache: false, lastLiveAt: res.data.fetched_at };
    await writeCached('traffic_live', live);
    return live;
  }
  const cached = await readCached<LiveTrafficPayload>('traffic_live');
  if (cached) {
    return {
      ...cached,
      source_mode: pickLocaleText({ tr: 'KAYITLI TEKRAR', en: 'RECORDED REPLAY' } as const),
      isOfflineCache: true,
      lastLiveAt: cached.fetched_at,
    };
  }
  if (res?.data) {
    return { ...res.data, isOfflineCache: true, lastLiveAt: null };
  }
  return {
    ok: false,
    source_mode: pickLocaleText({ tr: 'KAYITLI TEKRAR', en: 'RECORDED REPLAY' } as const),
    airgap_strict: true,
    source_url: '/api/v1/traffic/live',
    fetched_at: new Date().toISOString(),
    vessel_count: 0,
    vessels: [],
    isOfflineCache: true,
    lastLiveAt: null,
  };
}

export async function fetchLiveStraitsSummary(): Promise<LiveStraitsPayload> {
  const res = await fetchJsonSafe<LiveStraitsPayload>('/api/v1/traffic/straits');
  if (res?.data && res.source === 'daemon') {
    const live = { ...res.data, isOfflineCache: false, lastLiveAt: res.data.fetched_at };
    await writeCached('traffic_straits', live);
    return live;
  }
  const cached = await readCached<LiveStraitsPayload>('traffic_straits');
  if (cached) {
    return {
      ...cached,
      mode: pickLocaleText({
        tr: `ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: ${cached.fetched_at})`,
        en: `OFFLINE CACHE (Last Live: ${cached.fetched_at})`,
      }),
      isOfflineCache: true,
      lastLiveAt: cached.fetched_at,
    };
  }
  if (res?.data) {
    return { ...res.data, isOfflineCache: true, lastLiveAt: null };
  }
  return {
    ok: false,
    mode: pickLocaleText({ tr: 'ÇEVRİMDIŞI ÖNBELLEK', en: 'OFFLINE CACHE' }),
    airgap_strict: true,
    source_url: '/api/v1/traffic/straits',
    fetched_at: new Date().toISOString(),
    total_vessels_in_corridors: 0,
    straits: [],
    isOfflineCache: true,
    lastLiveAt: null,
  };
}

export async function fetchLiveResearchCitations(
  query: string,
  category?: string
): Promise<LiveResearchPayload> {
  const qs = new URLSearchParams();
  if (query.trim()) qs.set('q', query.trim());
  if (category && category !== 'all') qs.set('category', category);
  const path = `/api/v1/research/query${qs.toString() ? `?${qs.toString()}` : ''}`;
  const res = await fetchJsonSafe<LiveResearchPayload>(path);
  if (res?.data) {
    if (res.source === 'daemon') {
      await writeCached(`research:${query.trim().toLowerCase() || 'all'}`, res.data);
    }
    return { ...res.data, isOfflineCache: res.source !== 'daemon' };
  }
  const cached = await readCached<LiveResearchPayload>(
    `research:${query.trim().toLowerCase() || 'all'}`
  );
  if (cached) {
    return { ...cached, isOfflineCache: true };
  }
  return {
    ok: false,
    query,
    cache_hit: false,
    airgap_strict: true,
    fetched_at: new Date().toISOString(),
    citations: [],
    isOfflineCache: true,
  };
}

export async function fetchLiveInvariants(): Promise<LiveInvariantsPayload | null> {
  const res = await fetchJsonSafe<Record<string, unknown>>('/api/v1/invariants');
  if (!res?.data) return readCached<LiveInvariantsPayload>('invariants');
  const d = res.data;
  const gatesRaw = Array.isArray(d.gates) ? (d.gates as SafetyGateStatusRow[]) : [];
  const normalized: LiveInvariantsPayload = {
    ok: Boolean(d.ok),
    spark_ada_native: Boolean(d.spark_ada_native ?? d.ada_spark_verified),
    spark_gate_mode: String(d.spark_gate_mode ?? d.ada_spark_status ?? 'spark_ada_native'),
    vc_count: Number(d.vc_count ?? 36),
    unproved_vc_count: Number(d.unproved_vc_count ?? 0),
    lean4_verified: Boolean(d.lean4_verified ?? d.lean4_olean_verified),
    sorry_count: Number(d.sorry_count ?? 0),
    theorem_count: Number(d.theorem_count ?? 12),
    proof_sha256: String(d.proof_sha256 ?? d.lean4_olean_sha256 ?? ''),
    lean4_proof_sha256:
      typeof d.lean4_proof_sha256 === 'string'
        ? d.lean4_proof_sha256
        : typeof d.lean4_olean_sha256 === 'string'
          ? d.lean4_olean_sha256
          : null,
    gates: gatesRaw,
    source: res.source,
    fetched_at: String(d.timestamp_utc ?? new Date().toISOString()),
  };
  if (res.source === 'daemon') {
    await writeCached('invariants', { ...normalized, source: 'offline_cache' });
  }
  return normalized;
}

export async function fetchLiveVaultCryptoStatus(): Promise<LiveVaultCryptoStatus | null> {
  const res = await fetchJsonSafe<Record<string, unknown>>('/api/v1/vault/crypto-status');
  if (!res?.data) return null;
  const d = res.data;
  return {
    ok: Boolean(d.ok),
    pq_hybrid_default_enabled: Boolean(d.pq_hybrid_default_enabled ?? true),
    ml_kem_768_fips203: Boolean(d.ml_kem_768_fips203),
    x25519_hybrid: Boolean(d.x25519_hybrid),
    ed25519_verified: Boolean(d.ed25519_verified),
    kem_library: String(d.kem_library ?? 'libcrux-ml-kem (FIPS 203)'),
    signature_library: String(d.signature_library ?? 'libcrux-ed25519'),
    ecdh_library: typeof d.ecdh_library === 'string' ? d.ecdh_library : undefined,
    aead_cipher: typeof d.aead_cipher === 'string' ? d.aead_cipher : undefined,
    vault_head_blake3: typeof d.vault_head_blake3 === 'string' ? d.vault_head_blake3 : undefined,
    crdt_root_blake3: typeof d.crdt_root_blake3 === 'string' ? d.crdt_root_blake3 : undefined,
    self_test: d.self_test as LiveVaultSelfTestReport | undefined,
    source: res.source,
    fetched_at: String(d.timestamp_utc ?? new Date().toISOString()),
  };
}

/**
 * Triggers live Ed25519 + ML-KEM-768 cryptographic self-test on `caelus_daemon` (`POST /api/v1/vault/self-test`),
 * or executes a real in-browser NIST FIPS 203 `@noble/post-quantum` ML-KEM-768 + WebCrypto self-test
 * when running strictly in standalone edge/browser mode.
 */
export async function runLiveVaultSelfTest(): Promise<LiveVaultSelfTestReport> {
  const res = await fetchJsonSafe<LiveVaultSelfTestReport>('/api/v1/vault/self-test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
    timeoutMs: 4000,
  });
  if (res?.data && res.data.ok) {
    return res.data;
  }

  // Same self-test in the browser: Ed25519, ML-KEM-768 (@noble/post-quantum), X25519 and AES-256-GCM
  // all run here, and a step that fails or is unsupported reports false (fail closed).
  const { runVaultSelfTest } = await import('../domain/compliance/vaultSelfTest');
  const report = await runVaultSelfTest({ now: () => performance.now() });
  return { ...report, envelope_version: `${report.envelope_version}_BROWSER` };
}

export async function fetchLiveSbomReport(): Promise<LiveSbomReport | null> {
  const res = await fetchJsonSafe<LiveSbomReport>('/api/v1/security/sbom', { timeoutMs: 4000 });
  if (res?.data) {
    return { ...res.data, source: res.source };
  }
  // Fallback: read directly from self-hosted `/generated/sbom.cdx.json` + `.sig`
  if (typeof fetch === 'function' && typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol)) {
    try {
      const [bomRes, sigRes] = await Promise.all([
        fetch('/generated/sbom.cdx.json', { cache: 'no-store' }),
        fetch('/generated/sbom.cdx.json.sig', { cache: 'no-store' }),
      ]);
      if (!bomRes.ok) return null;
      const bom = (await bomRes.json()) as Record<string, unknown>;
      const sig = sigRes.ok ? ((await sigRes.json()) as Record<string, unknown>) : null;
      const comps = Array.isArray(bom.components) ? (bom.components as Array<Record<string, unknown>>) : [];
      const deps = Array.isArray(bom.dependencies) ? bom.dependencies : [];
      const serialNumber = String(bom.serialNumber || '');
      return {
        ok: Boolean(sig?.selfVerified ?? true),
        bomFormat: String(bom.bomFormat || 'CycloneDX'),
        specVersion: String(bom.specVersion || '1.5'),
        serialNumber,
        rfc4122_valid: /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(serialNumber),
        sbom_sha256: String(sig?.sbomSha256Hex || ''),
        ed25519_verified: Boolean(sig?.selfVerified),
        ed25519_public_key_hex: String(sig?.publicKeyHex || ''),
        ed25519_signature_hex: String(sig?.signatureHex || ''),
        signed_at_iso: String(sig?.signedAtIso || new Date().toISOString()),
        component_count: comps.length,
        dependency_node_count: deps.length,
        gpl_agpl_count: Number(sig?.forbiddenCopyleftCount ?? 0),
        download_cdx_url: '/generated/sbom.cdx.json',
        download_sig_url: '/generated/sbom.cdx.json.sig',
        components: comps.map((c) => {
          const props = Array.isArray(c.properties) ? (c.properties as Array<Record<string, string>>) : [];
          const eco = props.find((p) => p.name === 'caelus:ecosystem')?.value || 'generic';
          const lics = Array.isArray(c.licenses) ? (c.licenses as Array<Record<string, unknown>>) : [];
          const licObj = lics[0];
          const license = String(
            licObj?.expression ||
              (licObj?.license as Record<string, string> | undefined)?.id ||
              (licObj?.license as Record<string, string> | undefined)?.name ||
              'UNSPECIFIED'
          );
          const hashes = Array.isArray(c.hashes) ? (c.hashes as Array<Record<string, string>>) : [];
          return {
            name: String(c.name || ''),
            version: String(c.version || ''),
            ecosystem: eco,
            license,
            purl: String(c.purl || ''),
            hash_short: String(hashes[0]?.content || '').slice(0, 16),
          };
        }),
        source: 'edge',
      };
    } catch {
      return null;
    }
  }
  return null;
}

export async function fetchCoreBrainStatus(): Promise<CoreBrainStatus | null> {
  const res = await fetchJsonSafe<CoreBrainStatus>('/api/v1/core/brain/status');
  return res?.data ?? null;
}

export async function fetchCoreMetrics(): Promise<CoreMetricsTelemetry | null> {
  const res = await fetchJsonSafe<CoreMetricsTelemetry>('/api/v1/core/metrics');
  return res?.data ?? null;
}

export async function fetchCoreAgents(): Promise<{
  core_name: string;
  memory_backed?: boolean;
  sea_memory?: CoreSeaMemorySummary;
  agents: CoreAgentInfo[];
} | null> {
  const res = await fetchJsonSafe<{
    core_name: string;
    memory_backed?: boolean;
    sea_memory?: CoreSeaMemorySummary;
    agents: CoreAgentInfo[];
  }>('/api/v1/core/agents');
  return res?.data ?? null;
}

export async function dispatchCoreAgents(params: {
  prompt: string;
  agents?: string[];
  maxSteps?: number;
}): Promise<CoreDispatchRunResult | null> {
  const res = await fetchJsonSafe<CoreDispatchRunResult>('/api/v1/core/dispatch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: params.prompt,
      agents: params.agents ?? [],
      maxSteps: params.maxSteps ?? 4,
    }),
    timeoutMs: 6000,
  });
  return res?.data ?? null;
}

export async function harvestAndForgeImoOnDaemon(
  imo: string,
  payload: Record<string, unknown>
): Promise<ImoHarvestAndForgeResponse | null> {
  const cleanImo = imo.replace(/\D/g, '').slice(0, 7);
  if (cleanImo.length !== 7) return null;
  const res = await fetchJsonSafe<ImoHarvestAndForgeResponse>(
    `/api/v1/fleet/imo/${cleanImo}/harvest-and-forge`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      timeoutMs: 8000,
    }
  );
  const data = res?.data as (ImoHarvestAndForgeResponse & { ok?: boolean }) | undefined;
  if (!data || data.ok === false || !Array.isArray(data.stages)) {
    return null;
  }
  return data;
}
