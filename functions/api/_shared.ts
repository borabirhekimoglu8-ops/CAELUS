export interface PagesAssetsFetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface CloudflareAiBinding {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

/** Minimal Cloudflare D1 surface used by the company ecosystem API. */
export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
export interface D1DatabaseLike {
  prepare(sql: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
}
/** Minimal Workers KV surface (ship photos and company logos). */
export interface KvNamespaceLike {
  get(key: string, type: 'arrayBuffer'): Promise<ArrayBuffer | null>;
  getWithMetadata?(key: string, type: 'arrayBuffer'): Promise<{ value: ArrayBuffer | null; metadata: unknown }>;
  put(key: string, value: ArrayBuffer | Uint8Array, options?: { metadata?: Record<string, unknown> }): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Cloudflare Workers Rate Limiting binding (`ratelimits` in wrangler.jsonc). */
export interface RateLimiterLike {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface PagesEnv {
  ASSETS?: PagesAssetsFetcher;
  DB?: D1DatabaseLike;
  SHIP_PHOTOS?: KvNamespaceLike;
  AI?: CloudflareAiBinding;
  /** Cloudflare rate limiter binding for the AI endpoints (see functions/api/_ai_guard.ts). */
  AI_RATE_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  /** Cloudflare rate limiter binding for strait history queries (30 req/min per IP). */
  RL_TRAFFIC_HISTORY?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  AISSTREAM_API_KEY?: string;
  BARENTSWATCH_CLIENT_ID?: string;
  MARINETRAFFIC_API_KEY?: string;
  VESSELFINDER_API_KEY?: string;
  TRELLIS2_SIDECAR_URL?: string;
  /** Base URL of this app's own TRELLIS.2 GPU service (services/ship3d-modal), e.g. https://<workspace>--caelus-ship3d.modal.run */
  CAELUS_SHIP3D_URL?: string;
  HF_TOKEN?: string;
  TRIPO3D_API_KEY?: string;
  MESHY_API_KEY?: string;
  COMPANIES_HOUSE_API_KEY?: string;
  /** Port-call Notary signing key, PKCS#8 base64 (created by .github/workflows/notary-key.yml). */
  CAELUS_NOTARY_SIGNING_KEY?: string;
  OPENVERSE_CLIENT_ID?: string;
  OPENVERSE_CLIENT_SECRET?: string;
  /** Per-IP limits for the endpoints that spend paid quota (see functions/api/_paid_guard.ts). */
  RL_FLEET?: RateLimiterLike;
  RL_VISION?: RateLimiterLike;
  RL_IMAGE3D?: RateLimiterLike;
  RL_SHIP3D?: RateLimiterLike;
  /** Optional KV namespace for runtime feature flags (Task 11/13/18). */
  CAELUS_FLAGS?: KvNamespaceLike;
  /** Optional comma-separated feature flag overrides (`weather_selfhost=1,new_menu=0`). */
  CAELUS_FEATURE_FLAGS?: string;
  /** Track 0 self-hosted Open-Meteo Cloudflare Tunnel origin (default: https://wx.caelusmaritime.dev). */
  CAELUS_WEATHER_TUNNEL_URL?: string;
  /** Shared header secret verified at the Cloudflare Tunnel / Access boundary. */
  CAELUS_WEATHER_TUNNEL_TOKEN?: string;
  /** Optional Cloudflare Access service-token headers when tunnel uses CF Access. */
  CAELUS_WEATHER_CF_ACCESS_ID?: string;
  CAELUS_WEATHER_CF_ACCESS_SECRET?: string;
  /** Optional remote JSON URL for hourly GitHub Actions fallback weather tiles (e.g. GitHub Release asset). */
  CAELUS_WEATHER_FALLBACK_URL?: string;
}

export interface PagesContext<P extends Record<string, string> = Record<string, string>> {
  request: Request;
  env: PagesEnv;
  params: P;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      ...extraHeaders,
    },
  });
}

export async function fetchAssetFromContext(
  context: PagesContext,
  assetPath: string,
  init?: RequestInit
): Promise<Response | null> {
  const origin = new URL(context.request.url).origin;
  const targetUrl = new URL(assetPath, origin).toString();
  if (context.env?.ASSETS?.fetch) {
    return context.env.ASSETS.fetch(new Request(targetUrl, init));
  }
  return null;
}
