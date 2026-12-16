/**
 * Pure converters from the `/api/v1/sea-layers/:layer` payloads to MapLibre GeoJSON.
 * Kept free of React and MapLibre so they can be unit-tested.
 */
import { pickStepIndex, windFromUv, type WaveGridFile, type WindGridFile } from '../domain/seaLayers/grid';
import type { CyclonePack } from '../domain/seaLayers/cyclones';
import type { WrecksPage } from '../domain/seaLayers/wrecks';
import type { PublicStationPoint } from '../domain/seaLayers/stations';

type FC = GeoJSON.FeatureCollection;
const fc = (features: GeoJSON.Feature[]): FC => ({ type: 'FeatureCollection', features });

/** One square polygon per sea cell, coloured by significant wave height (`h`, metres). */
export function waveGridToGeoJson(file: WaveGridFile, nowMs: number): { geo: FC; validUtc: string | null } {
  const idx = pickStepIndex(file.steps.map((s) => s.valid_utc), nowMs);
  const step = file.steps[idx];
  if (!step) return { geo: fc([]), validUtc: null };
  const half = file.step_deg / 2;
  const features: GeoJSON.Feature[] = [];
  for (let r = 0; r < file.nlat; r++) {
    const lat = file.lat_min + r * file.step_deg;
    for (let c = 0; c < file.nlon; c++) {
      const h = step.wave_height_m[r * file.nlon + c];
      if (h === null || h === undefined) continue;
      const lon = file.lon_min + c * file.step_deg;
      const w = Math.max(-180, lon - half);
      const e = Math.min(180, lon + half);
      const s = Math.max(-85, lat - half);
      const n = Math.min(85, lat + half);
      features.push({
        type: 'Feature',
        properties: { h },
        geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
      });
    }
  }
  return { geo: fc(features), validUtc: step.valid_utc };
}

/**
 * Short downwind segments from each cell centre: length grows with speed (capped below one cell),
 * `kn` carries the speed in knots for colouring. Cells with no value are skipped, never guessed.
 */
export function windGridToGeoJson(file: WindGridFile, nowMs: number, stride = 1): { geo: FC; validUtc: string | null } {
  const idx = pickStepIndex(file.steps.map((s) => s.valid_utc), nowMs);
  const step = file.steps[idx];
  if (!step) return { geo: fc([]), validUtc: null };
  const features: GeoJSON.Feature[] = [];
  const maxLen = file.step_deg * stride * 0.85;
  for (let r = 0; r < file.nlat; r += stride) {
    const lat = file.lat_min + r * file.step_deg;
    for (let c = 0; c < file.nlon; c += stride) {
      const i = r * file.nlon + c;
      const u = step.u_ms[i];
      const v = step.v_ms[i];
      if (u === null || v === null || u === undefined || v === undefined) continue;
      const lon = file.lon_min + c * file.step_deg;
      const speed = Math.hypot(u, v);
      if (speed < 0.5) continue;
      const len = Math.min(maxLen, 0.08 * speed * file.step_deg);
      const dLon = (u / speed) * len / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
      const dLat = (v / speed) * len;
      const { speedKn, fromDeg } = windFromUv(u, v);
      features.push({
        type: 'Feature',
        properties: { kn: speedKn, from: fromDeg },
        geometry: {
          type: 'LineString',
          coordinates: [
            [lon, lat],
            [Math.max(-180, Math.min(180, lon + dLon)), Math.max(-85, Math.min(85, lat + dLat))],
          ],
        },
      });
    }
  }
  return { geo: fc(features), validUtc: step.valid_utc };
}

export function cyclonesToGeoJson(pack: CyclonePack): { areas: FC; tracks: FC; points: FC } {
  const areas: GeoJSON.Feature[] = [];
  const tracks: GeoJSON.Feature[] = [];
  const points: GeoJSON.Feature[] = [];
  for (const c of pack.cyclones) {
    const props = { name: c.name, alert: c.alertLevel ?? 'Unknown', kmh: c.maxWindKmh ?? -1 };
    for (const ring of c.geometry?.cone ?? []) {
      areas.push({ type: 'Feature', properties: { ...props, kind: 'cone' }, geometry: { type: 'Polygon', coordinates: [ring] } });
    }
    for (const b of c.geometry?.windBuffers ?? []) {
      areas.push({ type: 'Feature', properties: { ...props, kind: `wind_${b.level}` }, geometry: { type: 'Polygon', coordinates: [b.ring] } });
    }
    if (c.geometry && c.geometry.track.length >= 2) {
      tracks.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: c.geometry.track } });
    }
    if (c.position) points.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: c.position } });
  }
  return { areas: fc(areas), tracks: fc(tracks), points: fc(points) };
}

export function wrecksToGeoJson(page: WrecksPage): FC {
  return fc(
    page.wrecks.map((w) => ({
      type: 'Feature',
      properties: {
        id: w.id,
        dangerous: w.category === 'Dangerous wreck',
        name: w.name ?? '',
        depth: w.depthM ?? -1,
      },
      geometry: { type: 'Point', coordinates: [w.lon, w.lat] },
    }))
  );
}

export function stationsToGeoJson(stations: readonly PublicStationPoint[]): FC {
  return fc(
    stations.map((s) => ({
      type: 'Feature',
      properties: { kind: s.kind },
      geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
    }))
  );
}

/** MapLibre image-source corners (top-left, top-right, bottom-right, bottom-left) for a scene bbox. */
export function sceneCorners(bbox: readonly [number, number, number, number]): [[number, number], [number, number], [number, number], [number, number]] {
  const [w, s, e, n] = bbox;
  return [
    [w, n],
    [e, n],
    [e, s],
    [w, s],
  ];
}
