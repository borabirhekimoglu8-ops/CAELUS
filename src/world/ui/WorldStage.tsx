/**
 * The world stage (tek dünya Phase 1.6), behind `world_stage`: the planet, the live ships, and
 * one flight down to a ship. Back flies back. It replaces nothing while the flag is off.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { pickLocaleText } from '../../i18n/activeLocale';
import { connectStopHistory } from '../camera/history';
import type { StopCamera, WorldStop } from '../camera/stops';
import { fetchStageShips, type StageShip, type StageShips } from '../data/ships';
import { createFlights, FLIGHT_MS } from '../flight';
import { HULL_LENGTH_M, hullPolygon } from '../layers/hull';
import { mountWorldMap } from '../mapHost';

const PLANET: WorldStop = { kind: 'planet', id: null, camera: { lon: 27, lat: 30, zoom: 1.6, pitch: 0, bearing: 0 } };

const shipStop = (ship: StageShip): WorldStop => ({
  kind: 'ship',
  id: ship.mmsi,
  camera: { lon: ship.lon, lat: ship.lat, zoom: 16.5, pitch: 60, bearing: (ship.headingDeg ?? 0) + 50 },
});

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const COARSE_FADE: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 8, 1, 11, 0];

function stageStyle(origin: string): maplibregl.StyleSpecification {
  return {
    version: 8,
    projection: { type: 'globe' },
    sources: {
      // The shipped archive has zoom 6 tiles for Europe only; stopping at 5 keeps every coast.
      // The API route answers Range requests; the static file does not in production.
      base: { type: 'vector', tiles: [`pmtiles://${origin}/api/tiles/basemap.pmtiles/{z}/{x}/{y}`], maxzoom: 5 },
      ships: { type: 'geojson', data: EMPTY },
      hull: { type: 'geojson', data: EMPTY },
    },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': '#071729' } },
      // The coast is too coarse to hold up close (it would put ships on land), so it fades out; port
      // geometry is Phase 4.
      { id: 'land', type: 'fill', source: 'base', 'source-layer': 'land', paint: { 'fill-color': '#0c2033', 'fill-opacity': COARSE_FADE } },
      { id: 'coast', type: 'line', source: 'base', 'source-layer': 'coastline', paint: { 'line-color': '#2b5873', 'line-width': 1, 'line-opacity': COARSE_FADE } },
      { id: 'ships', type: 'circle', source: 'ships', paint: { 'circle-color': '#57e0d2', 'circle-radius': 3, 'circle-opacity': ['interpolate', ['linear'], ['zoom'], 14, 1, 15, 0] } },
      { id: 'hull', type: 'fill-extrusion', source: 'hull', minzoom: 12, paint: { 'fill-extrusion-color': '#9fe8df', 'fill-extrusion-height': 12, 'fill-extrusion-opacity': 0.92 } },
    ],
  };
}

const setData = (map: maplibregl.Map, id: string, data: GeoJSON.GeoJSON) =>
  (map.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(data);

const time = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleTimeString() : null;
};

export function WorldStage() {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const goRef = useRef<(stop: WorldStop) => void>(() => {});
  const shipsRef = useRef<readonly StageShip[]>([]);
  const [ships, setShips] = useState<StageShips | null>(null);
  const [stop, setStop] = useState<WorldStop>(PLANET);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const host = mountWorldMap(
      el,
      () => ({ style: stageStyle(window.location.origin), center: [PLANET.camera.lon, PLANET.camera.lat], zoom: PLANET.camera.zoom, maxZoom: 19, maxPitch: 70, attributionControl: false }),
      { releaseScene: () => {}, onPixelRatio: () => {}, onContextRestored: () => {} }
    );
    const map = host.map;
    mapRef.current = map;
    const flights = createFlights(
      {
        read: (): StopCamera => {
          const c = map?.getCenter();
          return map && c ? { lon: c.lng, lat: c.lat, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() } : PLANET.camera;
        },
        write: (c) => map?.jumpTo({ center: [c.lon, c.lat], zoom: c.zoom, pitch: c.pitch, bearing: c.bearing }),
      },
      (step) => requestAnimationFrame(step),
      (id) => cancelAnimationFrame(id)
    );
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const show = (next: WorldStop, durationMs: number) => {
      setStop(next);
      flights.fly(next.camera, still ? 0 : durationMs);
    };
    const history = connectStopHistory(window, PLANET, (next) => show(next, FLIGHT_MS));
    goRef.current = history.go;
    // A linked stop opens where it points.
    show(history.current(), 0);

    map?.on('load', () => setMapReady(true));
    map?.on('click', 'ships', (e) => {
      const mmsi = e.features?.[0]?.properties?.mmsi;
      const ship = shipsRef.current.find((s) => s.mmsi === mmsi);
      if (ship) history.go(shipStop(ship));
    });
    map?.on('mouseenter', 'ships', () => (map.getCanvas().style.cursor = 'pointer'));
    map?.on('mouseleave', 'ships', () => (map.getCanvas().style.cursor = ''));

    return () => {
      flights.stop();
      history.dispose();
      mapRef.current = null;
      host.release();
    };
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    const load = () => void fetchStageShips(abort.signal).then((next) => {
      // A failed refresh keeps the last real positions, with their own times.
      if (!abort.signal.aborted) setShips((previous) => (next.status === 'unknown' && previous?.status === 'ok' ? previous : next));
    });
    load();
    const every = setInterval(load, 60_000);
    return () => {
      abort.abort();
      clearInterval(every);
    };
  }, []);

  const list = useMemo(() => (ships?.status === 'ok' ? ships.ships : []), [ships]);
  const selected = stop.kind === 'ship' ? (list.find((s) => s.mmsi === stop.id) ?? null) : null;
  const newest = useMemo(
    () => list.reduce<StageShip | null>((best, s) => (!best || s.reportedAt > best.reportedAt ? s : best), null),
    [list]
  );

  useEffect(() => {
    shipsRef.current = list;
    const map = mapRef.current;
    if (!map || !mapReady) return;
    setData(map, 'ships', {
      type: 'FeatureCollection',
      features: list.map((s) => ({ type: 'Feature', properties: { mmsi: s.mmsi }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })),
    });
  }, [list, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    setData(map, 'hull', selected ? { type: 'Feature', properties: {}, geometry: hullPolygon(selected) } : EMPTY);
  }, [selected, mapReady]);

  const unknown = pickLocaleText({ tr: 'bilinmiyor', en: 'unknown' });

  return (
    <main data-testid="world-stage" data-stop={stop.kind} style={{ position: 'fixed', inset: 0, background: '#02070d', color: '#e8f4f8' }}>
      <div ref={container} style={{ position: 'absolute', inset: 0 }} />
      <section style={{ position: 'absolute', left: 16, top: 16, maxWidth: 'min(360px, calc(100vw - 32px))', background: 'rgba(3, 12, 22, 0.86)', border: '1px solid #2b5873', borderRadius: 0, padding: 12, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
        <h1 data-testid="world-stage-headline" style={{ margin: 0, fontSize: 16 }}>
          {ships === null
            ? pickLocaleText({ tr: 'Gemi konumları alınıyor…', en: 'Loading ship positions…' })
            : ships.status === 'unknown'
              ? pickLocaleText({ tr: 'Gemi konumları alınamadı.', en: 'Ship positions could not be read.' })
              : pickLocaleText({ tr: `Ege ve Marmara’da ${list.length} gemi konum bildiriyor.`, en: `${list.length} ${list.length === 1 ? 'ship reports' : 'ships report'} a position in the Aegean and Marmara.` })}
        </h1>
        {stop.kind === 'ship' && (
          <div data-testid="world-stage-ship" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <strong>{selected?.name ?? `MMSI ${stop.id}`}</strong>
            {selected ? (
              <>
                <span>MMSI {selected.mmsi}</span>
                <span>{pickLocaleText({ tr: 'Hız', en: 'Speed' })}: {selected.sogKn === null ? unknown : `${selected.sogKn.toFixed(1)} kn`}</span>
                <span>{pickLocaleText({ tr: 'Konum saati', en: 'Position time' })}: {time(selected.reportedAt) ?? unknown}</span>
                <span>{pickLocaleText({ tr: 'Kaynak', en: 'Source' })}: {selected.source || unknown}</span>
                <span style={{ color: '#9fb9c6' }}>
                  {pickLocaleText({ tr: `Gövde temsilidir (${HULL_LENGTH_M} m); geminin tipi ve ölçüsü bu veride yok.`, en: `The hull is representative (${HULL_LENGTH_M} m); this data has no ship type or size.` })}
                </span>
              </>
            ) : (
              <span>{pickLocaleText({ tr: 'Bu geminin güncel konumu listede yok.', en: 'This ship has no current position in the list.' })}</span>
            )}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {stop.kind === 'planet' ? (
            <button type="button" data-testid="world-stage-fly" disabled={!newest} onClick={() => newest && goRef.current(shipStop(newest))} style={button}>
              {pickLocaleText({ tr: 'En yeni bildiren gemiye uç', en: 'Fly to the latest report' })}
            </button>
          ) : (
            <button type="button" data-testid="world-stage-planet" onClick={() => goRef.current(PLANET)} style={button}>
              {pickLocaleText({ tr: 'Gezegene dön', en: 'Back to the planet' })}
            </button>
          )}
          <a href="#/" style={{ ...button, textDecoration: 'none' }}>
            {pickLocaleText({ tr: 'Uygulamaya dön', en: 'Return to the app' })}
          </a>
        </div>
      </section>
      <span style={{ position: 'absolute', right: 8, bottom: 6, fontSize: 11, color: '#9fb9c6' }}>Natural Earth · UNECE UN/LOCODE</span>
    </main>
  );
}

const button: React.CSSProperties = { background: 'transparent', color: '#e8f4f8', border: '1px solid #57e0d2', borderRadius: 0, padding: '6px 10px', fontSize: 13, cursor: 'pointer' };
