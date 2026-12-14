import React, { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { webglBudgetGuard } from '../../webgl/webglBudgetGuard';
import { clampDpr } from '../../three/neonGlbManager';
import { createFrameGovernor, subscribeQuality } from '../../webgl/renderQuality';
import type { StraitWatchPayload, StraitWatchSummary, StraitWatchVessel } from '../../services/marketIntel';
import {
  LIGHTING_CHANGE_EVENT,
  LIGHTING_THEMES,
  readResolvedLightingThemeFromDom,
  STRAIT_RISK_VISUALS,
  type LightingChangeDetail,
  type ResolvedLightingTheme,
  type StraitRiskLevel,
} from '../../theme/caelusPalette';
import { ROLE_COLORS, type StraitsCopy } from './straitsCopy';

interface StraitsMapProps {
  payload: StraitWatchPayload | null;
  strait: StraitWatchSummary | null;
  selectedMmsi: string | null;
  labelOf: (text: string) => string;
  viewRequest: { kind: 'all' | 'anchorage' | 'strait'; n: number } | null;
  onSelectVessel: (mmsi: string | null) => void;
  c: StraitsCopy;
}

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const ROLE_MATCH: maplibregl.ExpressionSpecification = [
  'match',
  ['get', 'role'],
  'transit_forward', ROLE_COLORS.transit_forward,
  'transit_backward', ROLE_COLORS.transit_backward,
  'anchored_queue', ROLE_COLORS.anchored_queue,
  ROLE_COLORS.moored_or_other,
];

/** Dairesel demirleme bölgesini 64 kenarlı poligona çevirir (deniz mili → derece, yerel düzlem). */
function circlePolygon(center: [number, number], radiusNm: number): GeoJSON.Polygon {
  const [lat, lon] = center;
  const ring: GeoJSON.Position[] = [];
  const dLat = radiusNm / 60;
  const dLon = radiusNm / (60 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    ring.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return { type: 'Polygon', coordinates: [ring] };
}

function vesselsToGeoJson(vessels: StraitWatchVessel[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: vessels.map((v) => ({
      type: 'Feature',
      properties: {
        mmsi: v.mmsi,
        role: v.role,
        hdg: v.sog_knots >= 0.8 ? v.heading_deg : 0,
        moving: v.sog_knots >= 0.8 ? 1 : 0,
        name: v.name,
      },
      geometry: { type: 'Point', coordinates: [v.lon, v.lat] },
    })),
  };
}

function makeArrow(): ImageData {
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new ImageData(size, size);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(size / 2, 3);
  ctx.lineTo(size - 9, size - 5);
  ctx.lineTo(size / 2, size - 14);
  ctx.lineTo(9, size - 5);
  ctx.closePath();
  ctx.fill();
  return ctx.getImageData(0, 0, size, size);
}

function popupContent(v: StraitWatchVessel, c: StraitsCopy, riskLevel: StraitRiskLevel | null): HTMLElement {
  const root = document.createElement('div');
  root.className = 'st-popup';
  const row = (label: string, value: string) => {
    const r = document.createElement('div');
    const l = document.createElement('span');
    l.textContent = label;
    const val = document.createElement('b');
    val.textContent = value;
    r.append(l, val);
    return r;
  };
  const h = document.createElement('strong');
  h.textContent = v.name;
  root.append(h);
  if (riskLevel) root.append(row(c.risk, c.riskLabels[riskLevel]));
  root.append(row(c.colType, v.category));
  root.append(row(c.colSpeed, `${v.sog_knots} ${c.units.kn}`));
  root.append(row(c.colCourse, `${Math.round(v.cog_deg)}°`));
  if (v.length_m) root.append(row(c.popupLength, `${v.length_m} ${c.units.m}`));
  if (v.draught_m) root.append(row(c.popupDraught, `${v.draught_m} ${c.units.m}`));
  if (v.destination) root.append(row(c.colDest, v.destination));
  if (v.eta) root.append(row(c.colEta, v.eta));
  if (v.flag) root.append(row(c.popupFlag, v.flag));
  root.append(row(c.popupMmsi, v.mmsi));
  return root;
}

export const StraitsMap: React.FC<StraitsMapProps> = ({ payload, strait, selectedMmsi, viewRequest, labelOf, onSelectVessel, c }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const readyRef = useRef(false);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const lastFocusedRef = useRef<string | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const lightingRef = useRef<ResolvedLightingTheme>(readResolvedLightingThemeFromDom());
  const latest = useRef({ payload, strait, selectedMmsi, onSelectVessel, c, labelOf });
  latest.current = { payload, strait, selectedMmsi, onSelectVessel, c, labelOf };

  const applyThemeAndRiskPaint = () => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    const lighting = lightingRef.current;
    const theme = LIGHTING_THEMES[lighting];
    const rv = STRAIT_RISK_VISUALS[lighting];
    const activeRisk: StraitRiskLevel = latest.current.strait?.risk_level ?? 'normal';
    const setPaint = (layerId: string, prop: string, val: unknown) => {
      if (map.getLayer(layerId)) {
        map.setPaintProperty(layerId, prop, val as never);
      }
    };
    setPaint('sea', 'background-color', theme.mapSea);
    setPaint('land', 'fill-color', theme.mapLand);
    setPaint('coast-line', 'line-color', theme.mapCoast);
    setPaint('anchorage-fill', 'fill-color', theme.mapAnchorageFill);
    setPaint('anchorage-line', 'line-color', theme.mapAnchorageLine);
    setPaint('vessel-static', 'circle-stroke-color', theme.mapVesselStroke);
    setPaint('vessel-moving', 'icon-halo-color', theme.mapVesselStroke);
    setPaint('centerline', 'line-color', [
      'case',
      ['==', ['get', 'active'], 1],
      ['match', ['get', 'risk'], 'high', rv.high.mapLine, 'elevated', rv.elevated.mapLine, rv.normal.mapLine],
      theme.mapCenterline,
    ]);
    setPaint('centerline', 'line-width', ['case', ['==', ['get', 'active'], 1], 2.2, 1]);
    setPaint('centerline', 'line-opacity', ['case', ['==', ['get', 'active'], 1], 0.9, 0.4]);
    setPaint('vessel-selected', 'circle-stroke-color', rv[activeRisk].mapRing);
    setPaint('vessel-selected', 'circle-stroke-width', 2.5);
  };

  const applyData = () => {
    const map = mapRef.current;
    const { payload: pl, strait: st, selectedMmsi: sel } = latest.current;
    if (!map || !readyRef.current) return;
    const vessels = (pl?.vessels ?? []).filter((v) => !st || v.strait_id === st.id);
    (map.getSource('vessels') as maplibregl.GeoJSONSource | undefined)?.setData(vesselsToGeoJson(vessels));
    (map.getSource('anchorages') as maplibregl.GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: (pl?.straits ?? []).flatMap((s) =>
        s.anchorages.map((a) => ({
          type: 'Feature' as const,
          properties: { id: a.id },
          geometry: circlePolygon(a.center, a.radius_nm),
        }))
      ),
    });
    (map.getSource('centerline') as maplibregl.GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: (pl?.straits ?? []).map((s) => ({
        type: 'Feature' as const,
        properties: { id: s.id, risk: s.risk_level, active: st && s.id === st.id ? 1 : 0 },
        geometry: { type: 'LineString' as const, coordinates: s.centerline.map(([la, lo]) => [lo, la]) },
      })),
    });
    map.setFilter('vessel-selected', ['==', ['get', 'mmsi'], sel ?? '']);
    applyThemeAndRiskPaint();

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    for (const s of pl?.straits ?? []) {
      for (const a of s.anchorages) {
        const el = document.createElement('div');
        el.className = 'st-anchor-label';
        el.textContent = `${latest.current.labelOf(a.label.split(' (')[0])} · ${a.waiting}`;
        markersRef.current.push(new maplibregl.Marker({ element: el }).setLngLat([a.center[1], a.center[0]]).addTo(map));
      }
    }
  };

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return undefined;
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) return undefined;

    let disposed = false;
    const release = webglBudgetGuard.acquire('maplibre-straits', () => {
      disposed = true;
    });

    const initialTheme = LIGHTING_THEMES[lightingRef.current];
    const map = new maplibregl.Map({
      container: el,
      style: { version: 8, sources: {}, layers: [{ id: 'sea', type: 'background', paint: { 'background-color': initialTheme.mapSea } }] },
      center: [29.07, 41.1],
      zoom: 10.2,
      minZoom: 8.6,
      attributionControl: false,
      maxPitch: 0,
      dragRotate: false,
      pixelRatio: clampDpr(),
    });
    mapRef.current = map;
    const frameGovernor = createFrameGovernor();
    map.on('render', () => frameGovernor.frame(performance.now()));
    const unsubQuality = subscribeQuality(() => {
      try {
        map.setPixelRatio(clampDpr());
      } catch {
        // map may be tearing down
      }
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
    map.addControl(new maplibregl.ScaleControl({ unit: 'nautical' }), 'bottom-left');

    map.on('load', () => {
      if (disposed) return;
      map.addImage('ship-arrow', makeArrow(), { sdf: true });
      map.addSource('coast', { type: 'geojson', data: '/geo/straits-coast.geojson' });
      map.addSource('anchorages', { type: 'geojson', data: EMPTY });
      map.addSource('centerline', { type: 'geojson', data: EMPTY });
      map.addSource('vessels', { type: 'geojson', data: EMPTY });

      map.addLayer({ id: 'land', type: 'fill', source: 'coast', filter: ['==', ['get', 'kind'], 'land'], paint: { 'fill-color': initialTheme.mapLand } });
      map.addLayer({
        id: 'coast-line',
        type: 'line',
        source: 'coast',
        filter: ['==', ['get', 'kind'], 'coast'],
        paint: { 'line-color': initialTheme.mapCoast, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.6, 12, 1.4] },
      });
      map.addLayer({ id: 'anchorage-fill', type: 'fill', source: 'anchorages', paint: { 'fill-color': '#f87171', 'fill-opacity': 0.08 } });
      map.addLayer({
        id: 'anchorage-line',
        type: 'line',
        source: 'anchorages',
        paint: { 'line-color': '#f87171', 'line-width': 1, 'line-dasharray': [2, 2], 'line-opacity': 0.7 },
      });
      map.addLayer({
        id: 'centerline',
        type: 'line',
        source: 'centerline',
        paint: { 'line-color': '#9bb8d6', 'line-width': 1, 'line-dasharray': [4, 3], 'line-opacity': 0.45 },
      });
      map.addLayer({
        id: 'vessel-static',
        type: 'circle',
        source: 'vessels',
        filter: ['==', ['get', 'moving'], 0],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 2.5, 12, 5],
          'circle-color': ROLE_MATCH,
          'circle-stroke-color': '#020a12',
          'circle-stroke-width': 1,
        },
      });
      map.addLayer({
        id: 'vessel-moving',
        type: 'symbol',
        source: 'vessels',
        filter: ['==', ['get', 'moving'], 1],
        layout: {
          'icon-image': 'ship-arrow',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.3, 12, 0.55],
          'icon-rotate': ['get', 'hdg'],
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
        paint: { 'icon-color': ROLE_MATCH, 'icon-halo-color': '#020a12', 'icon-halo-width': 1 },
      });
      map.addLayer({
        id: 'vessel-selected',
        type: 'circle',
        source: 'vessels',
        filter: ['==', ['get', 'mmsi'], ''],
        paint: { 'circle-radius': 13, 'circle-color': 'rgba(255,255,255,0)', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 },
      });

      const pick = (e: maplibregl.MapLayerMouseEvent) => {
        const f = e.features?.[0];
        const mmsi = f?.properties?.mmsi ? String(f.properties.mmsi) : null;
        latest.current.onSelectVessel(mmsi);
      };
      for (const layer of ['vessel-static', 'vessel-moving']) {
        map.on('click', layer, pick);
        map.on('mouseenter', layer, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', layer, () => {
          map.getCanvas().style.cursor = '';
        });
      }
      readyRef.current = true;
      applyData();
    });

    const onLightingChange = (ev: Event) => {
      const detail = (ev as CustomEvent<LightingChangeDetail>).detail;
      lightingRef.current = detail?.resolved ?? readResolvedLightingThemeFromDom();
      applyThemeAndRiskPaint();
    };
    window.addEventListener(LIGHTING_CHANGE_EVENT, onLightingChange);

    return () => {
      disposed = true;
      readyRef.current = false;
      window.removeEventListener(LIGHTING_CHANGE_EVENT, onLightingChange);
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      popupRef.current?.remove();
      unsubQuality();
      release();
      map.remove();
      mapRef.current = null;
    };
    // Harita bir kez kurulur; veri güncellemeleri aşağıdaki efektlerle gelir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    applyData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, strait?.id, labelOf]);

  // Picking a ship only moves the highlight ring; the sources and the anchorage labels stay untouched.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    map.setFilter('vessel-selected', ['==', ['get', 'mmsi'], selectedMmsi ?? '']);
  }, [selectedMmsi]);

  const fitTo = (kind: 'all' | 'anchorage', animate: boolean): boolean => {
    const map = mapRef.current;
    const { payload: pl, strait: st } = latest.current;
    if (!map || !pl || !st) return false;
    const vs = pl.vessels.filter((v) => v.strait_id === st.id && (kind === 'all' || v.role === 'anchored_queue'));
    if (vs.length === 0) return false;
    const b = new maplibregl.LngLatBounds([vs[0].lon, vs[0].lat], [vs[0].lon, vs[0].lat]);
    for (const v of vs) b.extend([v.lon, v.lat]);
    map.fitBounds(b, { padding: { top: 70, bottom: 50, left: 60, right: 150 }, maxZoom: 12.2, duration: animate ? 900 : 0, essential: false });
    return true;
  };

  useEffect(() => {
    if (!viewRequest) return;
    const map = mapRef.current;
    const st = latest.current.strait;
    if (!map || !st) return;
    if (viewRequest.kind === 'strait') {
      const mid = st.centerline[Math.floor(st.centerline.length / 2)];
      map.flyTo({ center: [mid[1], mid[0]], zoom: st.id === 'istanbul' ? 10.6 : 10.2, duration: 900, essential: false });
      return;
    }
    fitTo(viewRequest.kind, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewRequest?.n]);

  useEffect(() => {
    const map = mapRef.current;
    const st = latest.current.strait;
    if (!map || !st) return;
    const mid = st.centerline[Math.floor(st.centerline.length / 2)];
    if (Array.isArray(st.region_bbox) && st.region_bbox.length === 4) {
      const [la0, lo0, la1, lo1] = st.region_bbox;
      map.setMaxBounds([[lo0 - 0.02, la0 - 0.02], [lo1 + 0.02, la1 + 0.02]]);
    }
    // Open on every ship of the strait (channel and anchorages) so the map is never an empty sea; the
    // "Strait" button returns to the channel view.
    if (st.queue_total > 0 && fitTo('all', true)) return;
    map.flyTo({ center: [mid[1], mid[0]], zoom: st.id === 'istanbul' ? 10.6 : 10.2, duration: 1100, essential: false });
  }, [strait?.id]);

  useEffect(() => {
    const map = mapRef.current;
    popupRef.current?.remove();
    popupRef.current = null;
    if (!selectedMmsi) lastFocusedRef.current = null;
    if (!map || !selectedMmsi || !payload) return;
    const v = payload.vessels.find((x) => x.mmsi === selectedMmsi);
    if (!v) return;
    const riskLevel = latest.current.strait?.risk_level ?? null;
    const popup = new maplibregl.Popup({ closeButton: false, offset: 14, className: 'st-popup-wrap' })
      .setLngLat([v.lon, v.lat])
      .setDOMContent(popupContent(v, latest.current.c, riskLevel))
      .addTo(map);
    if (riskLevel) popup.getElement()?.setAttribute('data-risk', riskLevel);
    popupRef.current = popup;
    if (lastFocusedRef.current !== selectedMmsi) {
      lastFocusedRef.current = selectedMmsi;
      map.easeTo({ center: [v.lon, v.lat], duration: 600 });
    }
  }, [selectedMmsi, payload]);

  return <div ref={hostRef} className="st-map" data-testid="straits-map" />;
};

