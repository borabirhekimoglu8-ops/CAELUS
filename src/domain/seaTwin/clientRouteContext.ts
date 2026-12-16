/**
 * Browser-side projection context for the sea twin future view: the same marnet sea-lane graph and
 * UN/LOCODE port index that the hourly batch (scripts/sea-twin-batch.ts) projects with, so the
 * `route` method on the map is the method that was scored. Both are loaded only when the future
 * view is first used (a separate chunk and one static file), never at app start.
 */
import type { PortPoint, ProjectionContext } from './project';
import type { SeaRoute } from '../voyage/seaRoute';

let pending: Promise<ProjectionContext> | null = null;

export function loadClientProjectionContext(fetchFn: typeof fetch = fetch): Promise<ProjectionContext> {
  if (!pending) {
    pending = (async () => {
      const [{ SeaRouter }, graphMod, portsRes] = await Promise.all([
        import('../voyage/seaRoute'),
        import('../voyage/marnetGraph.json'),
        fetchFn('/data/ports_index.json', { headers: { Accept: 'application/json' } }),
      ]);
      const graph = (graphMod as { default?: unknown }).default ?? graphMod;
      const router = new SeaRouter(graph as ConstructorParameters<typeof SeaRouter>[0]);
      const ports = new Map<string, PortPoint>();
      if (portsRes.ok) {
        const file = (await portsRes.json()) as { ports?: Array<{ unlocode: string; lat: number; lon: number }> };
        for (const p of file.ports ?? []) {
          if (Number.isFinite(p.lat) && Number.isFinite(p.lon)) ports.set(p.unlocode, { unlocode: p.unlocode, lat: p.lat, lon: p.lon });
        }
      }
      const memo = new Map<string, SeaRoute | null>();
      return {
        portByLocode: (code: string) => ports.get(code),
        route: (from: { lat: number; lon: number }, to: { lat: number; lon: number }) => {
          const key = `${from.lat},${from.lon}>${to.lat},${to.lon}`;
          if (!memo.has(key)) memo.set(key, router.route(from, to));
          return memo.get(key) ?? null;
        },
      };
    })().catch((e) => {
      pending = null;
      throw e;
    });
  }
  return pending;
}
