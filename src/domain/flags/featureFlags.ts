/**
 * CAELUS Shared Feature Flag Registry (reused by Track 0 `weather_selfhost`,
 * Prompt 11 `new_menu`/`ocean_intro`, and Prompt 13 `sea_twin_beta`/`sea_layers`).
 *
 * Designed so Prompt 18's KV-backed flag service (`CAELUS_FLAGS`) adopts this exact schema
 * with zero duplication.
 */
export const CAELUS_FEATURE_FLAGS = [
  'weather_selfhost',
  'new_menu',
  'ocean_intro',
  'sea_twin_beta',
  'sea_layers',
  'core_model_next',
  'doc_drop_review',
  'compare_mode',
  'saved_filters',
  'night_city_lights',
  'company_white_label',
  'route_alternatives',
  'ship_voice',
  'fuel_emissions',
  'ship_collab',
  'crisis_room',
  'agency_one_click',
  'photo_damage_note',
  'captain_voice',
  'ar_table',
  'scenario_simulator',
  'public_showcase',
  'fleet_drafts',
  'world_stage',
  'kahin',
  'horizon_frame',
  'horizon_next',
  'sentinel1_ghost_lights',
  'gnss_safety_warning',
  'native_station',
  'native_bridge',
  'native_alerts',
] as const;

export type CaelusFeatureFlag = (typeof CAELUS_FEATURE_FLAGS)[number];
export type CaelusFeatureFlagMap = Record<CaelusFeatureFlag, boolean>;

export const DEFAULT_CAELUS_FLAGS: Readonly<CaelusFeatureFlagMap> = {
  weather_selfhost: true,
  new_menu: true,
  ocean_intro: true,
  // Prompt 13: sea twin (+48 h future view, CPA/TCPA risk cards). On by the owner's choice of 21 Dec 2026;
  // KV `flags:v1` with `"sea_twin_beta":false` turns it off again without a deploy.
  sea_twin_beta: true,
  // Prompt 13 (Track D): keyless sea layers (NOAA GFS-Wave, ECMWF wind, GDACS cyclones, EMODnet wrecks,
  // Sentinel-2 true colour, CAELUS Network stations) + 3 km 3D vessel transition + Wikidata/Commons ship photo.
  // On by the owner's choice of 25 Dec 2026 (Paket O); KV `flags:v1` with `"sea_layers":false` or
  // `?flags=-sea_layers` turns it off again without a deploy.
  sea_layers: true,
  // Prompt 19: gpt-oss-120b as Çekirdek's main model (Gemma 4 as fallback). On since the live answer
  // check of 19 Dec 2026 (gpt-oss 24/26, Gemma 4 25/26, Llama 3.3 failed every question).
  core_model_next: true,
  // Prompt 23.5: a dropped SOF, certificate or charter party opens a review card; nothing is saved
  // until the user confirms it.
  doc_drop_review: true,
  // Prompt 27 features below are on by the owner's choice of 22 Dec 2026, except where they say false;
  // KV `flags:v1` turns any of them off again without a deploy.
  // Prompt 27 (Part A.2): side-by-side comparison of two ships or two ports with TrustDot provenance.
  compare_mode: true,
  // Prompt 27 (Part A.3): per-user D1 saved filters (max 20 per user, Zod-validated).
  saved_filters: true,
  // Prompt 27 (Part A.4): NASA GIBS VIIRS Black Marble night city lights layer (night lighting only).
  night_city_lights: true,
  // Prompt 27 (Part A.5): applies the signed-in member's company colour and co-brand logo across the app shell.
  company_white_label: true,
  // Prompt 27 (Part A.7): two or three routes from the sea router, each with the Z3 rule check.
  route_alternatives: true,
  // Prompt 27 (Part B.1, 24.1): first-person ship lines from its own records, each with its source.
  ship_voice: true,
  // Prompt 27 (Part A.6): fuel and emissions screen (CO2 and CII from fuel the user enters, IMO factors shown).
  fuel_emissions: true,
  // Prompt 27 (Part A.9): per-ship chat, tasks and activity feed for company members (in-app only).
  ship_collab: true,
  // Prompt 27 (Part B.3, 24.5): crisis room incident view; kept in this browser, no outside contact.
  crisis_room: true,
  // Prompt 27 (Part A.10): port page fills the marketplace agency request form; the user publishes it.
  agency_one_click: true,
  // Prompt 27 (Part A.8): damage or rust note under a ship photo; Gemma 4 drafts, a member confirms.
  // On by the owner's choice of 25 Dec 2026 (Paket O); KV `flags:v1` with `"photo_damage_note":false`
  // or `?flags=-photo_damage_note` turns it off again without a deploy.
  photo_damage_note: true,
  // Prompt 27 (Part B.4, 24.6): hands-free voice questions on the bridge night screen (Web Speech API).
  captain_voice: true,
  // Prompt 27 (Part B.7, 24.9): the ship's studio GLB on a table with WebXR; 3D view where AR is missing.
  ar_table: true,
  // Prompt 27 (Part B.6 / 24.8): canal or strait closure scenario (wait or sail round) in the route options drawer.
  scenario_simulator: true,
  // Prompt 27 (Part B.5 / 24.7): settings card for the company's public verified fleet showcase.
  public_showcase: true,
  // Prompt 27 (Part B.2 / 24.2): review list of drafts prepared from the fleet's records (certificate renewals, agency requests).
  fleet_drafts: true,
  // Tek dünya (prompt 31 / K6): the one-camera world at `/` and `#/world`. Default startup landing
  // switched from HomeHubScreen to WorldStage on 25 Dec 2026 (owner-authorized Paket L); `#/home`
  // opens the app directly, and KV `flags:v1` with `"world_stage":false` or `?flags=-world_stage`
  // restores the app on `/` without a deploy.
  world_stage: true,
  // Kâhin (Rattle): the smallest upset that breaks a port call, on the port-entry step. On by the owner's
  // choice of 23 Dec 2026; KV `flags:v1` with `"kahin":false` turns it off again without a deploy.
  kahin: true,
  // Horizon design, K1b (2): unified frame around every screen (legacy top bar, side rail and phone tab bar retired in Paket E).
  horizon_frame: true,
  // Promoted Horizon work pages (K1b step 4 + K5): default-on for all approved pages (Paket E).
  horizon_next: true,
  // Phase 10 ("Second eye from space"): Sentinel-1 SAR CFAR unmatched radar detections shown as
  // faint ghost lights at exact scene UTC ("denizde parlak cisim" / "bright object at sea").
  // On by the owner's choice of 25 Dec 2026 (Paket L) after visual inspection of Actions run
  // `#50408379305` artifact `17274729804` (`s1-cfar-hand-check`): 10m land mask misses small
  // islands/piers (coastal false positives noted in UI), offshore detections are cleaner, and
  // numeric false-alarm % stays `null` until formal 50-sample tally. Kill-switch: KV `flags:v1`
  // `"sentinel1_ghost_lights":false` or URL `?flags=-sentinel1_ghost_lights`.
  sentinel1_ghost_lights: true,
  // K8: Strictly civilian AIS-based GNSS position anomaly navigation safety warning (`#/world`,
  // `#/work/worldmonitor`, `#/work/data_status`). On by the owner's choice of 25 Dec 2026 (Paket L)
  // following live `main` hourly probe GitHub Actions run `#51779372927` (`Civilian AIS GNSS safety
  // probe & hourly pack`: 528 paired vessels, 0 verified cells, 0 candidate cells, 0 false alarms,
  // SHA-256 `d4126fae00f75552`, published to `world-data-latest` and mirrored to Cloudflare KV).
  // Kill-switch: KV `flags:v1` `"gnss_safety_warning":false` or URL `?flags=-gnss_safety_warning`.
  gnss_safety_warning: true,
  // Native desktop app (Tauri 2, Paket R / C2.1): each flag takes effect ONLY inside
  // `isTauriRuntime()` and leaves browser users untouched. Kill-switch via KV `flags:v1`
  // (`"native_station":false`, `"native_bridge":false`, `"native_alerts":false`) or URL
  // `?flags=-native_station,-native_bridge,-native_alerts`.
  native_station: true,
  native_bridge: true,
  native_alerts: true,
};

export function isCaelusFeatureFlag(name: string): name is CaelusFeatureFlag {
  return (CAELUS_FEATURE_FLAGS as readonly string[]).includes(name);
}

/**
 * Parses a comma-separated flag override string such as `new_menu,sea_layers` or
 * `weather_selfhost=0,new_menu=1`.
 */
export function parseFlagOverrideString(raw: string | null | undefined): Partial<CaelusFeatureFlagMap> {
  const out: Partial<CaelusFeatureFlagMap> = {};
  if (!raw || !raw.trim()) return out;
  for (const token of raw.split(',')) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) {
      const neg = trimmed.startsWith('!') || trimmed.startsWith('-');
      const key = neg ? trimmed.slice(1).trim() : trimmed;
      if (isCaelusFeatureFlag(key)) out[key] = !neg;
    } else {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().toLowerCase();
      if (isCaelusFeatureFlag(key)) {
        out[key] = val === '1' || val === 'true' || val === 'on' || val === 'yes';
      }
    }
  }
  return out;
}

export function resolveFeatureFlags(
  ...layers: ReadonlyArray<Partial<Record<string, unknown>> | null | undefined>
): CaelusFeatureFlagMap {
  const resolved: CaelusFeatureFlagMap = { ...DEFAULT_CAELUS_FLAGS };
  for (const layer of layers) {
    if (!layer || typeof layer !== 'object') continue;
    for (const key of CAELUS_FEATURE_FLAGS) {
      const v = layer[key];
      if (typeof v === 'boolean') resolved[key] = v;
    }
  }
  return resolved;
}

/**
 * Browser-safe synchronous flag reader (reads URL `?flags=...` and `localStorage['caelus:flags']`
 * over defaults; never triggers a network call).
 */
export function readBrowserFeatureFlags(
  search?: string,
  storage?: Pick<Storage, 'getItem'> | null
): CaelusFeatureFlagMap {
  const layers: Array<Partial<CaelusFeatureFlagMap>> = [];
  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    // Server flags (KV `CAELUS_FLAGS`, synced by syncRemoteFeatureFlags) sit under local overrides.
    const remote = st?.getItem(REMOTE_FLAGS_STORAGE_KEY);
    if (remote && remote.trim().startsWith('{')) {
      layers.push(JSON.parse(remote) as Partial<CaelusFeatureFlagMap>);
    }
    const saved = st?.getItem('caelus:flags');
    if (saved) {
      if (saved.trim().startsWith('{')) {
        layers.push(JSON.parse(saved) as Partial<CaelusFeatureFlagMap>);
      } else {
        layers.push(parseFlagOverrideString(saved));
      }
    }
    if (st) {
      const perKey: Partial<CaelusFeatureFlagMap> = {};
      for (const flagName of CAELUS_FEATURE_FLAGS) {
        const raw = st.getItem(`caelus_flag_${flagName}`);
        if (raw != null && raw.trim() !== '') {
          const parsed = parseFlagOverrideString(`${flagName}=${raw}`);
          if (typeof parsed[flagName] === 'boolean') perKey[flagName] = parsed[flagName];
        }
      }
      if (Object.keys(perKey).length > 0) layers.push(perKey);
    }
  } catch {
    // ignore storage errors
  }
  try {
    const qs = search ?? (typeof window !== 'undefined' ? window.location.search : '');
    if (qs) {
      const params = new URLSearchParams(qs);
      const flagsParam = params.get('flags');
      if (flagsParam) layers.push(parseFlagOverrideString(flagsParam));
      const perQuery: Partial<CaelusFeatureFlagMap> = {};
      for (const flagName of CAELUS_FEATURE_FLAGS) {
        const raw = params.get(`flag_${flagName}`);
        if (raw != null && raw.trim() !== '') {
          const parsed = parseFlagOverrideString(`${flagName}=${raw}`);
          if (typeof parsed[flagName] === 'boolean') perQuery[flagName] = parsed[flagName];
        }
      }
      if (Object.keys(perQuery).length > 0) layers.push(perQuery);
    }
  } catch {
    // ignore malformed URL
  }
  return resolveFeatureFlags(...layers);
}

/** Where the last flags read from `/api/v1/flags` are kept between visits. */
export const REMOTE_FLAGS_STORAGE_KEY = 'caelus:flags:remote';

/**
 * Prompt 18.1: reads the server flags (KV `CAELUS_FLAGS`, so the owner can flip one without a
 * deploy) and keeps them for `readBrowserFeatureFlags`. Screens read flags once when they open,
 * so a flipped flag shows on the next visit. Never throws; returns null when the server is unreachable.
 */
export async function syncRemoteFeatureFlags(
  fetchImpl: typeof fetch | undefined = typeof fetch === 'function' ? fetch : undefined,
  storage?: Pick<Storage, 'setItem'> | null
): Promise<CaelusFeatureFlagMap | null> {
  if (!fetchImpl) return null;
  try {
    const res = await fetchImpl('/api/v1/flags', { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const body = (await res.json()) as { flags?: Record<string, unknown> };
    if (!body?.flags || typeof body.flags !== 'object') return null;
    const flags = resolveFeatureFlags(body.flags);
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    st?.setItem(REMOTE_FLAGS_STORAGE_KEY, JSON.stringify(flags));
    return flags;
  } catch {
    return null;
  }
}
