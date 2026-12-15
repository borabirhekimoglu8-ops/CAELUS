import { useEffect, useMemo, useState } from 'react';
import maplibregl from 'maplibre-gl';
import type { NavWarningItem } from '../domain/navwarnings/parser';

/**
 * Renders live official navigational safety warnings (NGA MSI + WWNWS NAVAREA feeds)
 * directly on the existing MapLibre map instance (zero extra WebGL contexts).
 *
 * Warnings with parsed coordinates render as Point / LineString / Polygon features.
 * Warnings without coordinates (`geometry: null`) are NEVER guessed on the map — they are
 * listed under their NAVAREA in the drawer with issuer, number, date, and raw official link.
 */

const SRC_POINTS = 'caelus-navwarnings-points';
const SRC_SHAPES = 'caelus-navwarnings-shapes';
const L_POLY = 'navwarnings-poly-fill';
const L_POLY_OUTLINE = 'navwarnings-poly-line';
const L_LINE = 'navwarnings-track-line';
const L_POINT = 'navwarnings-point-circle';
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

interface NavWarningsResp {
  ok: boolean;
  count: number;
  with_geometry_count: number;
  warnings: NavWarningItem[];
}

const COPY = {
  tr: {
    btn: 'Seyir Uyarıları',
    title: 'Aktif Seyir Uyarıları (NAVAREA / NGA MSI)',
    close: 'Kapat',
    loading: 'Seyir uyarıları okunuyor...',
    mapped: 'haritada',
    unmapped: 'yalnızca NAVAREA',
    rawText: 'Resmi metin',
    empty: 'Aktif seyir uyarısı alınamadı.',
  },
  en: {
    btn: 'Nav Warnings',
    title: 'Active Navigational Warnings (NAVAREA / NGA MSI)',
    close: 'Close',
    loading: 'Loading navigational warnings...',
    mapped: 'mapped',
    unmapped: 'NAVAREA-wide only',
    rawText: 'Official text',
    empty: 'No active navigational warnings available.',
  },
  el: {
    btn: 'Προειδ. Ναυσιπλοΐας',
    title: 'Ενεργές Προειδοποιήσεις Ναυσιπλοΐας (NAVAREA / NGA MSI)',
    close: 'Κλείσιμο',
    loading: 'Φόρτωση προειδοποιήσεων ναυσιπλοΐας...',
    mapped: 'στον χάρτη',
    unmapped: 'μόνο NAVAREA',
    rawText: 'Επίσημο κείμενο',
    empty: 'Δεν βρέθηκαν ενεργές προειδοποιήσεις.',
  },
  fr: {
    btn: 'Avis aux navigateurs',
    title: 'Avertissements de navigation actifs (NAVAREA / NGA MSI)',
    close: 'Fermer',
    loading: 'Chargement des avertissements de navigation...',
    mapped: 'sur carte',
    unmapped: 'zone NAVAREA seule',
    rawText: 'Texte officiel',
    empty: 'Aucun avertissement actif disponible.',
  },
} as const;

function pickLang(locale: string): keyof typeof COPY {
  if (locale === 'tr' || locale === 'el' || locale === 'fr') return locale;
  return 'en';
}

export function navWarningsToGeoJson(warnings: NavWarningItem[]): {
  points: GeoJSON.FeatureCollection;
  shapes: GeoJSON.FeatureCollection;
} {
  const pointFeatures: GeoJSON.Feature[] = [];
  const shapeFeatures: GeoJSON.Feature[] = [];

  for (const w of warnings) {
    if (!w.geometry) continue;
    const props = {
      id: w.id,
      navarea: w.navarea,
      number: w.number,
      issuer: w.issuer,
      issuedUtc: w.issuedUtc ?? '',
      title: w.title,
      rawTextUrl: w.rawTextUrl,
    };
    if (w.geometry.type === 'Point') {
      pointFeatures.push({ type: 'Feature', geometry: w.geometry, properties: props });
    } else if (w.geometry.type === 'MultiPoint') {
      for (const coord of w.geometry.coordinates) {
        pointFeatures.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: coord },
          properties: props,
        });
      }
    } else {
      shapeFeatures.push({ type: 'Feature', geometry: w.geometry, properties: props });
    }
  }

  return {
    points: { type: 'FeatureCollection', features: pointFeatures },
    shapes: { type: 'FeatureCollection', features: shapeFeatures },
  };
}

function ensureNavWarningLayers(map: maplibregl.Map) {
  if (!map.getSource(SRC_SHAPES)) map.addSource(SRC_SHAPES, { type: 'geojson', data: EMPTY });
  if (!map.getSource(SRC_POINTS)) map.addSource(SRC_POINTS, { type: 'geojson', data: EMPTY });

  if (!map.getLayer(L_POLY)) {
    map.addLayer({
      id: L_POLY,
      type: 'fill',
      source: SRC_SHAPES,
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': '#F59E0B', 'fill-opacity': 0.16 },
    });
  }
  if (!map.getLayer(L_POLY_OUTLINE)) {
    map.addLayer({
      id: L_POLY_OUTLINE,
      type: 'line',
      source: SRC_SHAPES,
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'line-color': '#F59E0B', 'line-width': 1.5, 'line-dasharray': [3, 2] },
    });
  }
  if (!map.getLayer(L_LINE)) {
    map.addLayer({
      id: L_LINE,
      type: 'line',
      source: SRC_SHAPES,
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': '#F59E0B', 'line-width': 2 },
    });
  }
  if (!map.getLayer(L_POINT)) {
    map.addLayer({
      id: L_POINT,
      type: 'circle',
      source: SRC_POINTS,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 3.5, 8, 6, 12, 8],
        'circle-color': '#F59E0B',
        'circle-stroke-color': '#000000',
        'circle-stroke-width': 1.2,
      },
    });
  }
}

const isJsdom = () => typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');

export function NavWarningsMapLayer(props: {
  map: maplibregl.Map | null;
  styleVersion: number;
  locale: string;
}) {
  const { map, styleVersion, locale } = props;
  const c = COPY[pickLang(locale)];
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [warnings, setWarnings] = useState<NavWarningItem[]>([]);

  useEffect(() => {
    if (!open || warnings.length > 0 || isJsdom()) return;
    let alive = true;
    setLoading(true);
    void fetch('/api/v1/navwarnings?limit=80', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? (r.json() as Promise<NavWarningsResp>) : null))
      .then((d) => {
        if (alive && d?.warnings) setWarnings(d.warnings);
      })
      .catch(() => {
        // leave empty on network failure
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, warnings.length]);

  const geo = useMemo(() => navWarningsToGeoJson(warnings), [warnings]);

  useEffect(() => {
    if (!map) return;
    try {
      ensureNavWarningLayers(map);
      const ptsSrc = map.getSource(SRC_POINTS) as maplibregl.GeoJSONSource | undefined;
      const shpSrc = map.getSource(SRC_SHAPES) as maplibregl.GeoJSONSource | undefined;
      if (ptsSrc) ptsSrc.setData(open ? geo.points : EMPTY);
      if (shpSrc) shpSrc.setData(open ? geo.shapes : EMPTY);
    } catch {
      // style may still be reloading
    }
  }, [map, styleVersion, open, geo]);

  const mappedCount = warnings.filter((w) => w.geometry !== null).length;
  const unmappedCount = warnings.length - mappedCount;

  return (
    <div
      data-testid="navwarnings-map-control"
      style={{
        position: 'absolute',
        right: 12,
        bottom: 52,
        zIndex: 12,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
        gap: 6,
      }}
    >
      <button
        type="button"
        data-testid="navwarnings-map-toggle"
        onClick={() => setOpen((v) => !v)}
        style={{
          background: open ? '#F59E0B' : 'rgba(0, 0, 0, 0.86)',
          color: open ? '#000000' : '#FDE68A',
          border: '1px solid #F59E0B',
          borderRadius: '0px',
          padding: '6px 10px',
          fontSize: '12px',
          fontWeight: 700,
          cursor: 'pointer',
        }}
      >
        {`${c.btn}${warnings.length > 0 ? ` (${warnings.length})` : ''}`}
      </button>

      {open && (
        <aside
          data-testid="navwarnings-map-drawer"
          style={{
            width: 320,
            maxHeight: 340,
            overflowY: 'auto',
            background: 'rgba(6, 12, 20, 0.94)',
            border: '1px solid #F59E0B',
            borderRadius: '0px',
            padding: '10px',
            color: '#E9F0F5',
            fontSize: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
            <strong style={{ color: '#FDE68A' }}>{c.title}</strong>
            <button
              type="button"
              onClick={() => setOpen(false)}
              style={{
                background: 'transparent',
                color: '#CBD5E1',
                border: '1px solid #334155',
                borderRadius: '0px',
                padding: '2px 6px',
                fontSize: '11px',
                cursor: 'pointer',
              }}
            >
              {c.close}
            </button>
          </div>
          {loading && <span style={{ color: '#94A3B8' }}>{c.loading}</span>}
          {!loading && warnings.length === 0 && <span style={{ color: '#94A3B8' }}>{c.empty}</span>}
          {!loading && warnings.length > 0 && (
            <>
              <div style={{ color: '#94A3B8', fontSize: '11px' }}>
                {`${mappedCount} ${c.mapped} · ${unmappedCount} ${c.unmapped}`}
              </div>
              {warnings.slice(0, 25).map((w) => (
                <div
                  key={w.id}
                  style={{
                    borderLeft: `2px solid ${w.geometry ? '#F59E0B' : '#64748B'}`,
                    paddingLeft: 8,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ fontWeight: 700, color: '#FDE68A' }}>{`${w.navarea} ${w.number}`}</span>
                    <span style={{ color: '#94A3B8' }}>{w.issuedUtc ? w.issuedUtc.slice(0, 10) : '—'}</span>
                  </div>
                  <span style={{ color: '#CBD5E1' }}>{w.title}</span>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <a href={w.rawTextUrl} target="_blank" rel="noreferrer" style={{ color: '#9CD8F0' }}>
                      {`${w.issuer} · ${c.rawText}`}
                    </a>
                    {w.positions.length > 0 && map && (
                      <button
                        type="button"
                        onClick={() =>
                          map.flyTo({
                            center: [w.positions[0].lon, w.positions[0].lat],
                            zoom: Math.max(map.getZoom(), 6),
                            duration: 700,
                          })
                        }
                        style={{
                          background: 'transparent',
                          color: '#FDE68A',
                          border: '1px solid #F59E0B',
                          borderRadius: '0px',
                          padding: '1px 5px',
                          fontSize: '11px',
                          cursor: 'pointer',
                        }}
                      >
                        ↗
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </>
          )}
        </aside>
      )}
    </div>
  );
}
