import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { fetchPortAgents, type PortAgentsResult } from '../data/portAgentsClient';
import { AGENT_COPY, agentKind, type Lang, type PortAgentRow } from '../views/PortEntry/PortAgentList';

/**
 * Agents at the selected port, on the map and side by side.
 * Markers sit where the source puts the firm (OSM object, register coordinates) or where its
 * registered address geocodes at street level; firms without such a position are listed but not
 * drawn. The panel compares the competing firms on what the sources actually say: kind, distance,
 * founding year, published contacts and how the position was obtained.
 */

const SRC = 'caelus-port-agents';
const RADIUS_SRC = 'caelus-port-agents-radius';
const L_CIRCLE = 'port-agents-circle';
const L_HALO = 'port-agents-halo';
const L_RADIUS = 'port-agents-radius-line';
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

type SortKey = 'distance' | 'founded' | 'contacts';

const COPY: Record<Lang, Record<string, string>> = {
  tr: {
    title: 'Limandaki rakip acenteler',
    loading: 'Kayıtlar aranıyor...',
    none: 'Açık kayıtlarda bu limanda acente bulunamadı.',
    firms: 'firma',
    onMap: 'haritada',
    firm: 'Firma',
    kind: 'Tür',
    dist: 'Mesafe',
    founded: 'Kuruluş',
    contacts: 'İletişim',
    pos: 'Konum',
    posSource: 'kaynak',
    posAddress: 'adres',
    posNone: '—',
    sortBy: 'Sırala',
    sortDistance: 'mesafe',
    sortFounded: 'kuruluş yılı',
    sortContacts: 'iletişim bilgisi',
    fit: 'Haritada göster',
    hide: 'Gizle',
    show: 'Acenteler',
    radius: '30 km liman alanı',
    sources: 'Kaynaklar',
    note: 'Konumu olmayan firmalar listede kalır, haritaya konmaz. Adresler sokak düzeyinde eşlenmezse işaretlenmez.',
  },
  en: {
    title: 'Competing agents at this port',
    loading: 'Searching records...',
    none: 'No agents found at this port in open registries.',
    firms: 'firms',
    onMap: 'on the map',
    firm: 'Firm',
    kind: 'Kind',
    dist: 'Distance',
    founded: 'Founded',
    contacts: 'Contacts',
    pos: 'Position',
    posSource: 'source',
    posAddress: 'address',
    posNone: '—',
    sortBy: 'Sort',
    sortDistance: 'distance',
    sortFounded: 'founding year',
    sortContacts: 'published contacts',
    fit: 'Show on map',
    hide: 'Hide',
    show: 'Agents',
    radius: '30 km port area',
    sources: 'Sources',
    note: 'Firms without a position stay in the list and are not drawn. Addresses are only drawn when they match a street.',
  },
};

const KIND_COLOR = {
  agent: '#4ADE9A',
  office: '#38BDF8',
  chandler: '#FBBF24',
  register: '#C4B5FD',
  other: '#94A3B8',
} as const;

export function agentColorKey(a: PortAgentRow): keyof typeof KIND_COLOR {
  if (a.activity_label === 'office=shipping_agent') return 'agent';
  if (a.activity_label === 'shop=ship_chandler') return 'chandler';
  if (a.activity_label?.startsWith('office=')) return 'office';
  if (a.registry_sources?.some((s) => s.startsWith('FR_SIRENE') || s.startsWith('UK_COMPANIES_HOUSE'))) return 'register';
  return 'other';
}

export function contactCount(a: PortAgentRow): number {
  return [a.ops_phone_24_7, a.ops_email, a.website_url].filter(Boolean).length;
}

export function sortAgents(rows: PortAgentRow[], key: SortKey): PortAgentRow[] {
  const out = [...rows];
  out.sort((a, b) => {
    if (key === 'founded') {
      const fa = a.founded_year ?? Number.POSITIVE_INFINITY;
      const fb = b.founded_year ?? Number.POSITIVE_INFINITY;
      if (fa !== fb) return fa - fb;
    } else if (key === 'contacts') {
      const d = contactCount(b) - contactCount(a);
      if (d) return d;
    }
    const da = a.distance_km ?? Number.POSITIVE_INFINITY;
    const db = b.distance_km ?? Number.POSITIVE_INFINITY;
    if (da !== db) return da - db;
    return a.legal_name.localeCompare(b.legal_name);
  });
  return out;
}

export function agentsToGeoJson(rows: PortAgentRow[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: rows
      .filter((a) => typeof a.lat === 'number' && typeof a.lon === 'number')
      .map((a) => ({
        type: 'Feature',
        id: a.agency_id,
        geometry: { type: 'Point', coordinates: [a.lon as number, a.lat as number] },
        properties: {
          agency_id: a.agency_id,
          name: a.legal_name,
          color: KIND_COLOR[agentColorKey(a)],
          geocoded: a.geo_source === 'address_geocoded' ? 1 : 0,
        },
      })),
  };
}

function radiusRing(lat: number, lon: number, km: number): GeoJSON.FeatureCollection {
  const pts: number[][] = [];
  for (let i = 0; i <= 96; i++) {
    const t = (i / 96) * 2 * Math.PI;
    const dLat = (km / 111.32) * Math.cos(t);
    const dLon = (km / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.sin(t);
    pts.push([lon + dLon, lat + dLat]);
  }
  return { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: pts }, properties: {} }] };
}

function ensureLayers(map: maplibregl.Map) {
  if (!map.getSource(SRC)) map.addSource(SRC, { type: 'geojson', data: EMPTY });
  if (!map.getSource(RADIUS_SRC)) map.addSource(RADIUS_SRC, { type: 'geojson', data: EMPTY });
  if (!map.getLayer(L_RADIUS)) {
    map.addLayer({
      id: L_RADIUS,
      type: 'line',
      source: RADIUS_SRC,
      paint: { 'line-color': '#38BDF8', 'line-opacity': 0.45, 'line-width': 1, 'line-dasharray': [3, 3] },
    });
  }
  if (!map.getLayer(L_HALO)) {
    map.addLayer({
      id: L_HALO,
      type: 'circle',
      source: SRC,
      filter: ['==', ['get', 'agency_id'], ''],
      paint: { 'circle-radius': 11, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2 },
    });
  }
  if (!map.getLayer(L_CIRCLE)) {
    map.addLayer({
      id: L_CIRCLE,
      type: 'circle',
      source: SRC,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 3, 10, 5.5, 14, 8],
        'circle-color': ['get', 'color'],
        'circle-opacity': ['case', ['==', ['get', 'geocoded'], 1], 0.7, 0.95],
        'circle-stroke-color': ['case', ['==', ['get', 'geocoded'], 1], '#0B1620', '#FFFFFF'],
        'circle-stroke-width': 1.2,
      },
    });
  }
}

function setData(map: maplibregl.Map, id: string, data: GeoJSON.FeatureCollection) {
  const src = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
  src?.setData(data);
}

function popupNode(a: PortAgentRow, lang: Lang): HTMLElement {
  const c = AGENT_COPY[lang];
  const root = document.createElement('div');
  root.style.cssText = 'font: 12px/1.4 system-ui, sans-serif; color: #0B1620; max-width: 240px;';
  const add = (text: string, css: string) => {
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = css;
    root.appendChild(el);
  };
  add(a.legal_name, 'font-weight: 700;');
  add(agentKind(a, c).label, 'color: #335;');
  if (a.distance_km != null) add(`${a.distance_km.toFixed(1)} km`, 'color: #335;');
  if (a.physical_address) add(a.physical_address, 'color: #445;');
  if (a.ops_phone_24_7) add(a.ops_phone_24_7, '');
  add(a.geo_source === 'address_geocoded' ? `${c.geoAddress} (${a.geo_provider ?? ''})` : c.geoSource, 'color: #667; font-size: 11px;');
  const link = document.createElement('a');
  link.href = a.source_url;
  link.target = '_blank';
  link.rel = 'noreferrer';
  link.textContent = c.source;
  link.style.cssText = 'color: #0369A1;';
  root.appendChild(link);
  return root;
}

export function PortAgentsMapLayer(props: {
  map: maplibregl.Map | null;
  styleVersion: number;
  port: { unlocode: string; name: string; lat: number; lon: number } | null;
  locale: string;
}) {
  const { map, styleVersion, port, locale } = props;
  const lang: Lang = locale === 'tr' ? 'tr' : 'en';
  const t = COPY[lang];
  const c = AGENT_COPY[lang];
  const [result, setResult] = useState<PortAgentsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const firstPortRef = useRef<string | null>(null);
  const autoFitRef = useRef<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('distance');
  const [selected, setSelected] = useState<string | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);

  const portKey = port ? `${port.unlocode}|${port.lat}|${port.lon}` : '';

  useEffect(() => {
    if (!port) {
      setResult(null);
      return;
    }
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) return;
    if (firstPortRef.current === null) firstPortRef.current = port.unlocode;
    else {
      setOpen(true);
      autoFitRef.current = port.unlocode;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setResult(null);
    setSelected(null);
    fetchPortAgents(port, ctrl.signal)
      .then((r) => setResult(r))
      .catch(() => !ctrl.signal.aborted && setResult({ items: [], inPortAreaCount: 0, placedCount: 0, sources: [], fetchedAt: null }))
      .finally(() => !ctrl.signal.aborted && setLoading(false));
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portKey]);

  const atPort = useMemo(() => (result?.items ?? []).filter((a) => a.in_port_area), [result]);
  const rows = useMemo(() => sortAgents(atPort, sortKey), [atPort, sortKey]);
  const byId = useMemo(() => new Map(atPort.map((a) => [a.agency_id, a])), [atPort]);

  // Draw markers and the port-area ring.
  useEffect(() => {
    if (!map || styleVersion === 0) return;
    try {
      ensureLayers(map);
      setData(map, SRC, agentsToGeoJson(atPort));
      setData(map, RADIUS_SRC, port && atPort.length ? radiusRing(port.lat, port.lon, 30) : EMPTY);
    } catch {
      /* style not ready yet; next styleVersion retries */
    }
  }, [map, styleVersion, atPort, port]);

  // Highlight the selected firm.
  useEffect(() => {
    if (!map || styleVersion === 0 || !map.getLayer(L_HALO)) return;
    map.setFilter(L_HALO, ['==', ['get', 'agency_id'], selected ?? '']);
  }, [map, styleVersion, selected]);

  // Marker click → popup + row highlight.
  useEffect(() => {
    if (!map || styleVersion === 0) return;
    const onClick = (ev: maplibregl.MapLayerMouseEvent) => {
      const id = ev.features?.[0]?.properties?.agency_id as string | undefined;
      const a = id ? byId.get(id) : undefined;
      if (!a) return;
      setSelected(a.agency_id);
      setOpen(true);
      popupRef.current?.remove();
      popupRef.current = new maplibregl.Popup({ closeButton: true, offset: 10 }).setLngLat(ev.lngLat).setDOMContent(popupNode(a, lang)).addTo(map);
    };
    const enter = () => (map.getCanvas().style.cursor = 'pointer');
    const leave = () => (map.getCanvas().style.cursor = '');
    map.on('click', L_CIRCLE, onClick);
    map.on('mouseenter', L_CIRCLE, enter);
    map.on('mouseleave', L_CIRCLE, leave);
    return () => {
      map.off('click', L_CIRCLE, onClick);
      map.off('mouseenter', L_CIRCLE, enter);
      map.off('mouseleave', L_CIRCLE, leave);
    };
  }, [map, styleVersion, byId, lang]);

  useEffect(
    () => () => {
      popupRef.current?.remove();
    },
    []
  );

  const fit = () => {
    if (!map || !port) return;
    const placed = atPort.filter((a) => typeof a.lat === 'number' && typeof a.lon === 'number');
    const b = new maplibregl.LngLatBounds([port.lon, port.lat], [port.lon, port.lat]);
    for (const a of placed) b.extend([a.lon as number, a.lat as number]);
    map.fitBounds(b, { padding: { top: 140, bottom: 160, left: open ? 600 : 80, right: 80 }, maxZoom: 12.5, duration: 900 });
  };

  // When the user picks a port, frame its agents once the records arrive.
  useEffect(() => {
    if (!port || !result || autoFitRef.current !== port.unlocode) return;
    autoFitRef.current = null;
    if (atPort.some((a) => typeof a.lat === 'number')) fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const focus = (a: PortAgentRow) => {
    setSelected(a.agency_id);
    if (!map || typeof a.lat !== 'number' || typeof a.lon !== 'number') return;
    map.flyTo({ center: [a.lon, a.lat], zoom: Math.max(map.getZoom(), 13), duration: 800 });
    popupRef.current?.remove();
    popupRef.current = new maplibregl.Popup({ closeButton: true, offset: 10 }).setLngLat([a.lon, a.lat]).setDOMContent(popupNode(a, lang)).addTo(map);
  };

  if (!port) return null;

  const cell = { padding: '4px 6px', borderBottom: '1px solid #16283A', verticalAlign: 'top' } as const;
  const head = { ...cell, color: '#7F98AB', fontWeight: 600, fontSize: 10.5, textAlign: 'left' as const, position: 'sticky' as const, top: 0, background: '#08121C' };

  if (!open) {
    return (
      <button
        type="button"
        data-testid="port-agents-map-toggle"
        onClick={() => setOpen(true)}
        style={{ position: 'absolute', left: 14, bottom: 128, zIndex: 21, background: '#00205B', color: '#E9F0F5', border: '1px solid #2A4358', borderRadius: 0, padding: '6px 10px', fontSize: 12, cursor: 'pointer' }}
      >
        {`${t.show} · ${port.name} · ${atPort.length}`}
      </button>
    );
  }

  return (
    <section
      data-testid="port-agents-map-panel"
      data-port={port.unlocode}
      style={{
        position: 'absolute',
        left: 14,
        bottom: 128,
        zIndex: 21,
        width: 'min(560px, calc(100% - 470px))',
        minWidth: 360,
        maxHeight: 'calc(100% - 420px)',
        display: 'flex',
        flexDirection: 'column',
        background: 'rgba(5, 12, 20, 0.94)',
        border: '1px solid #22384C',
        borderRadius: 0,
        color: '#E9F0F5',
        pointerEvents: 'auto',
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderBottom: '1px solid #16283A' }}>
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: 12.5, fontWeight: 700 }}>{`${t.title} · ${port.name} (${port.unlocode})`}</span>
          <span style={{ fontSize: 11, color: '#8CA2B3' }}>
            {loading ? t.loading : `${atPort.length} ${t.firms} · ${atPort.filter((a) => typeof a.lat === 'number').length} ${t.onMap} · ${t.radius}`}
          </span>
        </div>
        <label style={{ fontSize: 11, color: '#8CA2B3', display: 'flex', gap: 4, alignItems: 'center' }}>
          {t.sortBy}
          <select
            data-testid="port-agents-sort"
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            style={{ background: '#0B1620', color: '#E9F0F5', border: '1px solid #2A4358', borderRadius: 0, fontSize: 11 }}
          >
            <option value="distance">{t.sortDistance}</option>
            <option value="founded">{t.sortFounded}</option>
            <option value="contacts">{t.sortContacts}</option>
          </select>
        </label>
        <button type="button" onClick={fit} disabled={!atPort.length} style={{ background: '#00205B', color: '#E9F0F5', border: '1px solid #2A4358', borderRadius: 0, fontSize: 11, padding: '3px 8px', cursor: 'pointer' }}>
          {t.fit}
        </button>
        <button type="button" onClick={() => setOpen(false)} style={{ background: 'transparent', color: '#8CA2B3', border: '1px solid #2A4358', borderRadius: 0, fontSize: 11, padding: '3px 8px', cursor: 'pointer' }}>
          {t.hide}
        </button>
      </header>

      {!loading && result && atPort.length === 0 && <div style={{ padding: 10, fontSize: 12, color: '#8CA2B3' }}>{t.none}</div>}

      {atPort.length > 0 && (
        <div style={{ overflow: 'auto', flex: 1 }}>
          <table data-testid="port-agents-compare" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
            <thead>
              <tr>
                <th style={head}>{t.firm}</th>
                <th style={head}>{t.kind}</th>
                <th style={{ ...head, textAlign: 'right' }}>{t.dist}</th>
                <th style={{ ...head, textAlign: 'right' }}>{t.founded}</th>
                <th style={head}>{t.contacts}</th>
                <th style={head}>{t.pos}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const k = agentColorKey(a);
                const sel = a.agency_id === selected;
                return (
                  <tr
                    key={a.agency_id}
                    data-testid="port-agents-row"
                    onClick={() => focus(a)}
                    style={{ cursor: 'pointer', background: sel ? 'rgba(56,189,248,0.12)' : 'transparent' }}
                  >
                    <td style={cell}>
                      <span style={{ display: 'inline-block', width: 8, height: 8, background: KIND_COLOR[k], marginRight: 6 }} />
                      <a href={a.source_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ color: '#E9F0F5', fontWeight: 600, textDecoration: 'none' }}>
                        {a.legal_name}
                      </a>
                      {a.physical_address && <div style={{ fontSize: 10.5, color: '#6F8698' }}>{a.physical_address}</div>}
                    </td>
                    <td style={{ ...cell, color: '#9FB3C3', fontSize: 10.5 }}>{agentKind(a, c).label}</td>
                    <td style={{ ...cell, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{a.distance_km != null ? `${a.distance_km.toFixed(1)} km` : '—'}</td>
                    <td style={{ ...cell, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{a.founded_year ?? '—'}</td>
                    <td style={{ ...cell, whiteSpace: 'nowrap' }}>
                      {a.ops_phone_24_7 && (
                        <a href={`tel:${a.ops_phone_24_7.replace(/[^\d+]/g, '')}`} onClick={(e) => e.stopPropagation()} style={{ color: '#9CD8F0', marginRight: 6 }}>
                          {c.call}
                        </a>
                      )}
                      {a.ops_email && (
                        <a href={`mailto:${a.ops_email}`} onClick={(e) => e.stopPropagation()} style={{ color: '#9CD8F0', marginRight: 6 }}>
                          {c.mail}
                        </a>
                      )}
                      {a.website_url && (
                        <a href={a.website_url.startsWith('http') ? a.website_url : `https://${a.website_url}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ color: '#9CD8F0' }}>
                          {c.web}
                        </a>
                      )}
                      {contactCount(a) === 0 && <span style={{ color: '#5E7587' }}>—</span>}
                    </td>
                    <td style={{ ...cell, color: '#8CA2B3', fontSize: 10.5 }}>
                      {a.geo_source === 'source_position' ? t.posSource : a.geo_source === 'address_geocoded' ? t.posAddress : t.posNone}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <footer style={{ padding: '6px 10px', borderTop: '1px solid #16283A', fontSize: 10.5, color: '#6F8698', display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <span>{t.note}</span>
        {result?.sources.map((s) =>
          s.url ? (
            <a key={s.id} href={s.url} target="_blank" rel="noreferrer" style={{ color: '#5FA9C9' }}>{`${s.id} (${s.records})`}</a>
          ) : (
            <span key={s.id}>{`${s.id} (${s.records})`}</span>
          )
        )}
      </footer>
    </section>
  );
}
