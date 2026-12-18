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
] as const;

export type CaelusFeatureFlag = (typeof CAELUS_FEATURE_FLAGS)[number];
export type CaelusFeatureFlagMap = Record<CaelusFeatureFlag, boolean>;

export const DEFAULT_CAELUS_FLAGS: Readonly<CaelusFeatureFlagMap> = {
  weather_selfhost: true,
  new_menu: true,
  ocean_intro: true,
  sea_twin_beta: false,
  sea_layers: false,
  // Prompt 19: gpt-oss-120b as Çekirdek's main model (Gemma 4 as fallback). Off until the
  // answer check (scripts/core-eval.mjs) has measured it on live data.
  core_model_next: false,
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
