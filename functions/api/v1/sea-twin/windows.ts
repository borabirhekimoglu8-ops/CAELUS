/**
 * `GET /api/v1/sea-twin/windows` (Task 13, Track A3), behind the `sea_twin_beta` flag.
 * Serves `sea-twin-latest/sea_twin_windows.json` (no ship data). See ./_asset.ts.
 */
import type { PagesContext } from '../../_shared';
import { SEA_TWIN_RELEASE_BASE, serveSeaTwinAsset } from './_asset';

export const SEA_TWIN_WINDOWS_URL = `${SEA_TWIN_RELEASE_BASE}sea_twin_windows.json`;

export function onRequestGet(context: PagesContext, fetchFn: typeof fetch = fetch): Promise<Response> {
  return serveSeaTwinAsset(context, 'sea_twin_windows.json', 'areas', fetchFn);
}
