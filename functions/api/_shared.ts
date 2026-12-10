export interface PagesAssetsFetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface CloudflareAiBinding {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

export interface PagesEnv {
  ASSETS?: PagesAssetsFetcher;
  AI?: CloudflareAiBinding;
  AISSTREAM_API_KEY?: string;
  BARENTSWATCH_CLIENT_ID?: string;
  MARINETRAFFIC_API_KEY?: string;
  VESSELFINDER_API_KEY?: string;
  TRELLIS2_SIDECAR_URL?: string;
  FAL_KEY?: string;
  HF_TOKEN?: string;
  TRIPO3D_API_KEY?: string;
  MESHY_API_KEY?: string;
  COMPANIES_HOUSE_API_KEY?: string;
  OPENVERSE_CLIENT_ID?: string;
  OPENVERSE_CLIENT_SECRET?: string;
}

export interface PagesContext<P extends Record<string, string> = Record<string, string>> {
  request: Request;
  env: PagesEnv;
  params: P;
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
