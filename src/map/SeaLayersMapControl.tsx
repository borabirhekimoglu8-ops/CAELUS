import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { TrustDot } from '../components/ui/TrustDot';
import type { SeaLayerEnvelope, SeaLayerId } from '../domain/seaLayers/layerMeta';
import { SEA_LAYER_IDS, SEA_LAYER_SOURCES } from '../domain/seaLayers/layerMeta';
import type { WaveGridFile, WindGridFile } from '../domain/seaLayers/grid';
import type { CyclonePack } from '../domain/seaLayers/cyclones';
import type { WrecksPage } from '../domain/seaLayers/wrecks';
import type { Sentinel2Scene } from '../domain/seaLayers/sentinel2';
import type { PublicStationPoint } from '../domain/seaLayers/stations';
import {
  cyclonesToGeoJson,
  sceneCorners,
  stationsToGeoJson,
  waveGridToGeoJson,
  windGridToGeoJson,
  wrecksToGeoJson,
} from './seaLayersGeo';

/**
 * Track D (prompt 13 §5) map layers behind `sea_layers`: wave colour, wind flow, tropical
 * cyclones, wrecks, Sentinel-2 true colour and CAELUS Ağı stations. Every row shows its source,
 * observed time and a TrustDot whose freshness window is the source's own cadence, so an old
 * feed is disclosed as stale; a failed feed shows "bilinmiyor" and draws nothing.
 * Draws on the existing MapLibre map (no extra WebGL context).
 */

const WRECKS_MAX_SPAN = 6;
const SENTINEL_MAX_SPAN = 2;
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const SRC = {
  waves: 'caelus-sealayer-waves',
  wind: 'caelus-sealayer-wind',
  cycloneAreas: 'caelus-sealayer-cyclone-areas',
  cycloneTracks: 'caelus-sealayer-cyclone-tracks',
  cyclonePoints: 'caelus-sealayer-cyclone-points',
  wrecks: 'caelus-sealayer-wrecks',
  stations: 'caelus-sealayer-stations',
  sentinel2: 'caelus-sealayer-sentinel2',
} as const;

type Lang = 'tr' | 'en' | 'el' | 'fr';

const COPY: Record<Lang, {
  btn: string;
  title: string;
  close: string;
  unknown: string;
  loading: string;
  zoomIn: string;
  none: string;
  validFor: string;
  source: string;
  names: Record<SeaLayerId, string>;
  cyclonesNone: string;
  wrecksCount: (n: number, more: boolean) => string;
  stationsCount: (n: number) => string;
  sceneLine: (date: string, cloud: string) => string;
  serverError: (status: number) => string;
  unreachable: string;
}> = {
  tr: {
    btn: 'Deniz Katmanları',
    title: 'Deniz katmanları (anahtarsız kaynaklar)',
    close: 'Kapat',
    unknown: 'bilinmiyor',
    loading: 'okunuyor…',
    zoomIn: 'Bu katman için haritayı yakınlaştırın.',
    none: 'yok',
    validFor: 'geçerli',
    source: 'Kaynak',
    names: { waves: 'Dalga yüksekliği', wind: 'Rüzgâr akışı', cyclones: 'Tropik fırtınalar', wrecks: 'Batıklar', sentinel2: 'Sentinel-2 uydu görüntüsü', stations: 'CAELUS Ağı istasyonları' },
    cyclonesNone: 'Şu an etkin tropik fırtına yok.',
    wrecksCount: (n, more) => `${n} batık${more ? ' (ilk 500)' : ''}`,
    stationsCount: (n) => `${n} istasyon (konumlar 0,1° yuvarlanmış)`,
    sceneLine: (d, c) => `Sahne ${d}, bulut %${c}`,
    serverError: (status) => `Sunucu ${status} döndü.`,
    unreachable: 'Sunucuya ulaşılamadı.',
  },
  en: {
    btn: 'Sea Layers',
    title: 'Sea layers (keyless sources)',
    close: 'Close',
    unknown: 'unknown',
    loading: 'loading…',
    zoomIn: 'Zoom in to see this layer.',
    none: 'none',
    validFor: 'valid',
    source: 'Source',
    names: { waves: 'Wave height', wind: 'Wind flow', cyclones: 'Tropical cyclones', wrecks: 'Wrecks', sentinel2: 'Sentinel-2 true colour', stations: 'CAELUS Network stations' },
    cyclonesNone: 'No active tropical cyclone right now.',
    wrecksCount: (n, more) => `${n} wrecks${more ? ' (first 500)' : ''}`,
    stationsCount: (n) => `${n} stations (positions rounded to 0.1°)`,
    sceneLine: (d, c) => `Scene ${d}, cloud ${c}%`,
    serverError: (status) => `Server returned ${status}.`,
    unreachable: 'Server unreachable.',
  },
  el: {
    btn: 'Θαλάσσια επίπεδα',
    title: 'Θαλάσσια επίπεδα (ανοιχτές πηγές)',
    close: 'Κλείσιμο',
    unknown: 'άγνωστο',
    loading: 'φόρτωση…',
    zoomIn: 'Μεγεθύνετε για αυτό το επίπεδο.',
    none: 'κανένα',
    validFor: 'ισχύει',
    source: 'Πηγή',
    names: { waves: 'Ύψος κύματος', wind: 'Ροή ανέμου', cyclones: 'Τροπικοί κυκλώνες', wrecks: 'Ναυάγια', sentinel2: 'Sentinel-2 φυσικό χρώμα', stations: 'Σταθμοί δικτύου CAELUS' },
    cyclonesNone: 'Κανένας ενεργός τροπικός κυκλώνας τώρα.',
    wrecksCount: (n, more) => `${n} ναυάγια${more ? ' (πρώτα 500)' : ''}`,
    stationsCount: (n) => `${n} σταθμοί (θέσεις στρογγυλεμένες στις 0,1°)`,
    sceneLine: (d, c) => `Σκηνή ${d}, νέφωση ${c}%`,
    serverError: (status) => `Ο διακομιστής επέστρεψε ${status}.`,
    unreachable: 'Ο διακομιστής δεν είναι προσβάσιμος.',
  },
  fr: {
    btn: 'Couches marines',
    title: 'Couches marines (sources sans clé)',
    close: 'Fermer',
    unknown: 'inconnu',
    loading: 'chargement…',
    zoomIn: 'Zoomez pour afficher cette couche.',
    none: 'aucun',
    validFor: 'valable',
    source: 'Source',
    names: { waves: 'Hauteur des vagues', wind: 'Flux du vent', cyclones: 'Cyclones tropicaux', wrecks: 'Épaves', sentinel2: 'Sentinel-2 couleurs naturelles', stations: 'Stations du réseau CAELUS' },
    cyclonesNone: 'Aucun cyclone tropical actif actuellement.',
    wrecksCount: (n, more) => `${n} épaves${more ? ' (500 premières)' : ''}`,
    stationsCount: (n) => `${n} stations (positions arrondies à 0,1°)`,
    sceneLine: (d, c) => `Scène ${d}, nuages ${c} %`,
    serverError: (status) => `Le serveur a répondu ${status}.`,
    unreachable: 'Serveur inaccessible.',
  },
};

function pickLang(locale: string): Lang {
  return locale === 'tr' || locale === 'el' || locale === 'fr' ? locale : 'en';
}

type LayerState = { loading: boolean; env: SeaLayerEnvelope<unknown> | null; needsZoom: boolean };
const INITIAL: LayerState = { loading: false, env: null, needsZoom: false };

const isJsdom = () => typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');

function clientUnknown(layer: SeaLayerId, reason: string): SeaLayerEnvelope<never> {
  const s = SEA_LAYER_SOURCES[layer];
  return {
    layer,
    status: 'bilinmiyor',
    source_label: s.sourceLabel,
    source_url: s.sourceUrl,
    licence: s.licence,
    attribution: s.attribution,
    fetched_at_utc: new Date().toISOString(),
    observed_utc: null,
    expected_cadence_s: s.expectedCadenceS,
    stale: true,
    reason,
    data: null,
  };
}

function viewBbox(map: maplibregl.Map, maxSpan: number): string | null {
  const b = map.getBounds();
  const south = Math.max(-85, b.getSouth());
  const north = Math.min(85, b.getNorth());
  const west = Math.max(-180, b.getWest());
  const east = Math.min(180, b.getEast());
  if (north - south > maxSpan || east - west > maxSpan || east <= west) return null;
  const f = (x: number) => x.toFixed(3);
  return `${f(south)},${f(west)},${f(north)},${f(east)}`;
}

function setData(map: maplibregl.Map, id: string, data: GeoJSON.FeatureCollection) {
  (map.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(data);
}

function ensureLayers(map: maplibregl.Map) {
  for (const id of [SRC.waves, SRC.wind, SRC.cycloneAreas, SRC.cycloneTracks, SRC.cyclonePoints, SRC.wrecks, SRC.stations]) {
    if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: EMPTY });
  }
  const add = (spec: maplibregl.LayerSpecification) => {
    if (!map.getLayer(spec.id)) map.addLayer(spec);
  };
  add({
    id: 'sealayer-waves-fill',
    type: 'fill',
    source: SRC.waves,
    paint: {
      'fill-color': ['interpolate', ['linear'], ['get', 'h'], 0, '#0B3D91', 1, '#1E88E5', 2, '#26C6DA', 3, '#9CCC65', 4, '#FFEE58', 6, '#FFA726', 8, '#EF5350', 12, '#8E24AA'],
      'fill-opacity': 0.42,
      'fill-antialias': false,
    },
  });
  add({
    id: 'sealayer-wind-line',
    type: 'line',
    source: SRC.wind,
    paint: {
      'line-color': ['interpolate', ['linear'], ['get', 'kn'], 0, '#B3E5FC', 15, '#E1F5FE', 25, '#FFF59D', 35, '#FFAB40', 50, '#FF5252'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1, 5, 1.8],
      'line-opacity': 0.85,
    },
  });
  add({
    id: 'sealayer-cyclone-area',
    type: 'fill',
    source: SRC.cycloneAreas,
    paint: {
      'fill-color': ['match', ['get', 'kind'], 'cone', '#FFFFFF', 'wind_Red', '#EF4444', 'wind_Orange', '#F97316', '#22C55E'],
      'fill-opacity': ['match', ['get', 'kind'], 'cone', 0.14, 0.22],
    },
  });
  add({ id: 'sealayer-cyclone-track', type: 'line', source: SRC.cycloneTracks, paint: { 'line-color': '#FDE68A', 'line-width': 2, 'line-dasharray': [2, 1] } });
  add({
    id: 'sealayer-cyclone-point',
    type: 'circle',
    source: SRC.cyclonePoints,
    paint: { 'circle-radius': 7, 'circle-color': '#EF4444', 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2 },
  });
  add({
    id: 'sealayer-wrecks',
    type: 'circle',
    source: SRC.wrecks,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2.5, 10, 5],
      'circle-color': ['case', ['get', 'dangerous'], '#F87171', '#CBD5E1'],
      'circle-stroke-color': '#0F172A',
      'circle-stroke-width': 1,
    },
  });
  add({
    id: 'sealayer-stations',
    type: 'circle',
    source: SRC.stations,
    paint: { 'circle-radius': 5, 'circle-color': '#34D399', 'circle-stroke-color': '#064E3B', 'circle-stroke-width': 1.5 },
  });
}

function removeSentinel(map: maplibregl.Map) {
  if (map.getLayer('sealayer-sentinel2')) map.removeLayer('sealayer-sentinel2');
  if (map.getSource(SRC.sentinel2)) map.removeSource(SRC.sentinel2);
}

export function SeaLayersMapControl(props: { map: maplibregl.Map | null; styleVersion: number; locale: string; enabled: boolean }) {
  const { map, styleVersion, locale, enabled } = props;
  const c = COPY[pickLang(locale)];
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState<Record<SeaLayerId, boolean>>({ waves: false, wind: false, cyclones: false, wrecks: false, sentinel2: false, stations: false });
  const [state, setState] = useState<Record<SeaLayerId, LayerState>>({
    waves: INITIAL, wind: INITIAL, cyclones: INITIAL, wrecks: INITIAL, sentinel2: INITIAL, stations: INITIAL,
  });
  const reqSeq = useRef<Record<string, number>>({});

  const load = useCallback(
    async (layer: SeaLayerId) => {
      if (!map || isJsdom()) return;
      let query = '';
      if (layer === 'wrecks' || layer === 'sentinel2') {
        const bbox = viewBbox(map, layer === 'wrecks' ? WRECKS_MAX_SPAN : SENTINEL_MAX_SPAN);
        if (!bbox) {
          setState((s) => ({ ...s, [layer]: { loading: false, env: null, needsZoom: true } }));
          return;
        }
        query = `?bbox=${bbox}`;
      }
      const seq = (reqSeq.current[layer] ?? 0) + 1;
      reqSeq.current[layer] = seq;
      setState((s) => ({ ...s, [layer]: { ...s[layer], loading: true, needsZoom: false } }));
      let env: SeaLayerEnvelope<unknown>;
      try {
        const r = await fetch(`/api/v1/sea-layers/${layer}${query}`, { headers: { Accept: 'application/json' } });
        env = r.ok ? ((await r.json()) as SeaLayerEnvelope<unknown>) : clientUnknown(layer, c.serverError(r.status));
      } catch {
        env = clientUnknown(layer, c.unreachable);
      }
      if (reqSeq.current[layer] !== seq) return;
      setState((s) => ({ ...s, [layer]: { loading: false, env, needsZoom: false } }));
    },
    [map, c]
  );

  // Fetch a layer when it is switched on.
  useEffect(() => {
    for (const id of SEA_LAYER_IDS) if (on[id] && !state[id].env && !state[id].loading && !state[id].needsZoom) void load(id);
  }, [on, state, load]);

  // Viewport layers follow the map.
  useEffect(() => {
    if (!map) return;
    const onMove = () => {
      if (on.wrecks) void load('wrecks');
      if (on.sentinel2) void load('sentinel2');
    };
    map.on('moveend', onMove);
    return () => {
      map.off('moveend', onMove);
    };
  }, [map, on.wrecks, on.sentinel2, load]);

  // Draw.
  useEffect(() => {
    if (!map) return;
    try {
      ensureLayers(map);
      const now = Date.now();
      const ok = (id: SeaLayerId) => on[id] && state[id].env?.status === 'ok' && state[id].env?.data;
      setData(map, SRC.waves, ok('waves') ? waveGridToGeoJson(state.waves.env!.data as WaveGridFile, now).geo : EMPTY);
      setData(map, SRC.wind, ok('wind') ? windGridToGeoJson(state.wind.env!.data as WindGridFile, now, map.getZoom() < 2.5 ? 2 : 1).geo : EMPTY);
      const cy = ok('cyclones') ? cyclonesToGeoJson(state.cyclones.env!.data as CyclonePack) : null;
      setData(map, SRC.cycloneAreas, cy?.areas ?? EMPTY);
      setData(map, SRC.cycloneTracks, cy?.tracks ?? EMPTY);
      setData(map, SRC.cyclonePoints, cy?.points ?? EMPTY);
      setData(map, SRC.wrecks, ok('wrecks') ? wrecksToGeoJson(state.wrecks.env!.data as WrecksPage) : EMPTY);
      setData(map, SRC.stations, ok('stations') ? stationsToGeoJson(state.stations.env!.data as PublicStationPoint[]) : EMPTY);
      removeSentinel(map);
      if (ok('sentinel2')) {
        const scene = state.sentinel2.env!.data as Sentinel2Scene;
        map.addSource(SRC.sentinel2, {
          type: 'image',
          url: `/api/v1/sea-layers/sentinel2/preview?u=${encodeURIComponent(scene.previewUrl)}`,
          coordinates: sceneCorners(scene.bbox),
        });
        const before = map.getLayer('sealayer-waves-fill') ? 'sealayer-waves-fill' : undefined;
        map.addLayer({ id: 'sealayer-sentinel2', type: 'raster', source: SRC.sentinel2, paint: { 'raster-opacity': 0.9 } }, before);
      }
    } catch {
      // style may be reloading; the next styleVersion redraws
    }
  }, [map, styleVersion, on, state]);

  if (!enabled) return null;

  const fmtTime = (iso: string | null) => (iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : c.unknown);

  const detail = (id: SeaLayerId): string | null => {
    const env = state[id].env;
    if (!env || env.status !== 'ok') return null;
    if (id === 'cyclones') {
      const pack = env.data as CyclonePack;
      return pack.cyclones.length ? pack.cyclones.map((x) => `${x.name}${x.maxWindKmh ? ` ${x.maxWindKmh} km/h` : ''}`).join(', ') : c.cyclonesNone;
    }
    if (id === 'wrecks') {
      const p = env.data as WrecksPage;
      return c.wrecksCount(p.wrecks.length, p.truncated);
    }
    if (id === 'stations') return c.stationsCount((env.data as PublicStationPoint[]).length);
    if (id === 'sentinel2') {
      const s = env.data as Sentinel2Scene;
      return c.sceneLine(fmtTime(s.datetimeUtc), s.cloudPct === null ? '?' : String(s.cloudPct));
    }
    if (id === 'waves' || id === 'wind') {
      const steps = (env.data as WaveGridFile).steps ?? [];
      const valid = steps.length ? (id === 'waves' ? waveGridToGeoJson(env.data as WaveGridFile, Date.now()) : windGridToGeoJson(env.data as WindGridFile, Date.now())).validUtc : null;
      return valid ? `${c.validFor} ${fmtTime(valid)} · ${(env.data as WaveGridFile).model}` : null;
    }
    return null;
  };

  return (
    <div
      data-testid="sea-layers-control"
      style={{ position: 'absolute', right: 12, bottom: 92, zIndex: open ? 18 : 12, display: 'flex', flexDirection: 'column-reverse', alignItems: 'flex-end', gap: 6 }}
    >
      <button
        type="button"
        data-testid="sea-layers-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{
          background: open ? '#38BDF8' : 'rgba(0, 0, 0, 0.90)',
          color: open ? '#00131F' : '#BAE6FD',
          border: '1px solid #38BDF8',
          borderRadius: '0px',
          padding: '6px 10px',
          fontSize: '14px',
          lineHeight: 1.2,
          fontWeight: 700,
          cursor: 'pointer',
        }}
      >
        {c.btn}
      </button>
      {open && (
        <aside
          data-testid="sea-layers-drawer"
          aria-label={c.title}
          style={{
            width: 360,
            maxWidth: 'calc(100vw - 24px)',
            maxHeight: 'min(480px, 60vh)',
            overflowY: 'auto',
            background: '#060C14',
            border: '1px solid #38BDF8',
            borderRadius: '0px',
            padding: '12px',
            color: '#F1F5F9',
            fontSize: '14px',
            lineHeight: 1.35,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <strong style={{ color: '#BAE6FD', fontSize: '14px' }}>{c.title}</strong>
            <button
              type="button"
              onClick={() => setOpen(false)}
              style={{ background: '#0F172A', color: '#F1F5F9', border: '1px solid #475569', borderRadius: '0px', padding: '3px 8px', fontSize: '14px', lineHeight: 1.2, cursor: 'pointer', flexShrink: 0 }}
            >
              {c.close}
            </button>
          </div>
          {SEA_LAYER_IDS.map((id) => {
            const st = state[id];
            const env = st.env;
            const src = SEA_LAYER_SOURCES[id];
            const unknown = env?.status === 'bilinmiyor';
            return (
              <div key={id} data-testid={`sea-layer-row-${id}`} data-layer-status={env?.status ?? (st.needsZoom ? 'zoom' : 'off')} style={{ borderLeft: `2px solid ${on[id] ? '#38BDF8' : '#475569'}`, paddingLeft: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 700, fontSize: '14px', color: '#F1F5F9' }}>
                    <input
                      type="checkbox"
                      data-testid={`sea-layer-toggle-${id}`}
                      checked={on[id]}
                      style={{ width: 16, height: 16, accentColor: '#38BDF8', borderRadius: '0px', flexShrink: 0 }}
                      onChange={(e) => {
                        const v = e.target.checked;
                        setOn((o) => ({ ...o, [id]: v }));
                        if (v) setState((s) => ({ ...s, [id]: INITIAL }));
                      }}
                    />
                    <span>{c.names[id]}</span>
                  </label>
                  {on[id] && env && (
                    <TrustDot
                      evidence={{
                        sourceLabel: env.source_label,
                        sourceUrl: env.source_url,
                        observedUtc: env.observed_utc,
                        method: env.licence,
                        sourceCount: 1,
                        officialSource: src.officialSource,
                        ttlSeconds: env.expected_cadence_s,
                        isUnknown: unknown,
                      }}
                    />
                  )}
                </div>
                {on[id] && st.loading && <span style={{ color: '#CBD5E1', fontSize: '14px' }}>{c.loading}</span>}
                {on[id] && st.needsZoom && <span style={{ color: '#CBD5E1', fontSize: '14px' }}>{c.zoomIn}</span>}
                {on[id] && unknown && (
                  <span data-testid={`sea-layer-unknown-${id}`} style={{ color: '#FCD34D', fontWeight: 600, fontSize: '14px' }}>
                    {`${c.unknown}${env?.reason ? ` · ${env.reason}` : ''}`}
                  </span>
                )}
                {on[id] && env?.status === 'ok' && (
                  <>
                    {detail(id) && <span style={{ color: '#E2E8F0', fontSize: '14px' }}>{detail(id)}</span>}
                    <span data-testid={`sea-layer-source-${id}`} style={{ color: '#CBD5E1', fontSize: '14px' }}>
                      {`${c.source}: ${env.attribution} · ${fmtTime(env.observed_utc)}`}
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </aside>
      )}
    </div>
  );
}
