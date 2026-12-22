import { useEffect, useMemo, useState } from 'react';
import { knotsToBeaufort, type SeaStateSample } from '../../domain/seaState/seaState';
import { buildVoyageEtaUrl, fetchVoyageEta, type TwinSeaContext, type VoyageEtaResponse } from '../../data/voyageClient';

/**
 * Arrival estimate for the port chosen in the port-entry step: the ship's live AIS position and speed,
 * the distance along sea lanes, the ETA, the ETA the crew reported on AIS, and the weather forecast at
 * the port for the arrival hour. Where AIS has no position the user can type one; nothing is guessed.
 */

type Lang = 'tr' | 'en';

const COPY: Record<Lang, Record<string, string>> = {
  tr: {
    title: 'Varış tahmini (ETA)',
    loading: 'Geminin son AIS konumu ve deniz durumu alınıyor...',
    failed: 'Varış tahmini alınamadı.',
    position: 'Konum',
    noPosition: 'Açık AIS kaynaklarında bu geminin konumu yok. Konumu girin:',
    lat: 'Enlem',
    lon: 'Boylam',
    speed: 'Hız',
    plannedSpeed: 'Planlanan hız (kn, isteğe bağlı)',
    distance: 'Mesafe',
    seaLanes: 'deniz yolu ağı üzerinden',
    straight: 'düz hat',
    via: 'Geçiş',
    eta: 'Tahmini varış',
    hours: 'sa',
    minutes: 'dk',
    stopped: 'Gemi şu an seyirde değil (hız 0,5 kn altında). Hesap için planlanan hızı girin.',
    noSpeed: 'Hız bilinmiyor. Hesap için planlanan hızı girin.',
    noRoute: 'Rota bulunamadı.',
    aisReported: 'AIS’te bildirilen',
    destination: 'varış yeri',
    arrivalWx: 'Varışta limanda hava (tahmin)',
    portNow: 'Limanda şu an',
    beyond: 'Varış saati 8 günlük tahminin ötesinde; limanda şu anki durum gösteriliyor.',
    wxDown: 'Deniz durumu servisine ulaşılamadı.',
    wave: 'Dalga',
    swell: 'Soluğan',
    wind: 'Rüzgâr',
    gust: 'hamle',
    vis: 'Görüş',
    seaAtShip: 'Gemide şu an',
    srcAis: 'AIS',
    srcManual: 'elle girildi',
    staleTag: 'bayat',
    ago: 'önce',
    note: 'ETA = deniz yolu mesafesi / hız. Akıntı, hava, pilot ve kanal bekleme süreleri dahil değildir.',
    sources: 'Kaynaklar',
    unknown: 'bilinmiyor',
  },
  en: {
    title: 'Arrival estimate (ETA)',
    loading: 'Reading the ship’s last AIS position and the sea state...',
    failed: 'Could not compute the arrival estimate.',
    position: 'Position',
    noPosition: 'Open AIS sources have no position for this ship. Enter it:',
    lat: 'Latitude',
    lon: 'Longitude',
    speed: 'Speed',
    plannedSpeed: 'Planned speed (kn, optional)',
    distance: 'Distance',
    seaLanes: 'along sea lanes',
    straight: 'straight line',
    via: 'Via',
    eta: 'Estimated arrival',
    hours: 'h',
    minutes: 'min',
    stopped: 'The ship is not under way (below 0.5 kn). Enter a planned speed to compute.',
    noSpeed: 'Speed unknown. Enter a planned speed to compute.',
    noRoute: 'No route found.',
    aisReported: 'Reported on AIS',
    destination: 'destination',
    arrivalWx: 'Weather at the port on arrival (forecast)',
    portNow: 'At the port now',
    beyond: 'Arrival is beyond the 8-day forecast; current conditions at the port are shown.',
    wxDown: 'The sea-state service could not be reached.',
    wave: 'Waves',
    swell: 'Swell',
    wind: 'Wind',
    gust: 'gusts',
    vis: 'Visibility',
    seaAtShip: 'At the ship now',
    srcAis: 'AIS',
    srcManual: 'entered by you',
    staleTag: 'stale',
    ago: 'ago',
    note: 'ETA = sea-lane distance / speed. Currents, weather, pilotage and canal waiting times are not included.',
    sources: 'Sources',
    unknown: 'unknown',
  },
};

const PASSAGE: Record<string, { tr: string; en: string }> = {
  suez: { tr: 'Süveyş Kanalı', en: 'Suez Canal' },
  panama: { tr: 'Panama Kanalı', en: 'Panama Canal' },
  gibraltar: { tr: 'Cebelitarık', en: 'Gibraltar' },
  dover: { tr: 'Dover Boğazı', en: 'Dover Strait' },
  malacca: { tr: 'Malakka Boğazı', en: 'Malacca Strait' },
  babelmandeb: { tr: 'Babülmendep', en: 'Bab-el-Mandeb' },
  kiel: { tr: 'Kiel Kanalı', en: 'Kiel Canal' },
  bering: { tr: 'Bering Boğazı', en: 'Bering Strait' },
  magellan: { tr: 'Macellan Boğazı', en: 'Strait of Magellan' },
  corinth: { tr: 'Korint Kanalı', en: 'Corinth Canal' },
};

const COMPASS_TR = ['K', 'KD', 'D', 'GD', 'G', 'GB', 'B', 'KB'];
const COMPASS_EN = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compass = (deg: number, lang: Lang) => (lang === 'tr' ? COMPASS_TR : COMPASS_EN)[Math.round(deg / 45) % 8];

const isJsdom = () => typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');

export function formatSeaSample(s: SeaStateSample, lang: Lang): string[] {
  const c = COPY[lang];
  const nf = (v: number, d = 1) => v.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', { maximumFractionDigits: d });
  const parts: string[] = [];
  if (s.waveHeightM != null)
    parts.push(
      `${c.wave} ${nf(s.waveHeightM)} m${s.wavePeriodS != null ? ` · ${nf(s.wavePeriodS)} s` : ''}${s.waveFromDeg != null ? ` · ${compass(s.waveFromDeg, lang)} (${s.waveFromDeg}°)` : ''}`
    );
  if (s.swellHeightM != null && s.swellHeightM > 0) parts.push(`${c.swell} ${nf(s.swellHeightM)} m${s.swellPeriodS != null ? ` · ${nf(s.swellPeriodS)} s` : ''}`);
  if (s.windKn != null)
    parts.push(
      `${c.wind} ${nf(s.windKn, 0)} kn (Bft ${knotsToBeaufort(s.windKn)})${s.windFromDeg != null ? ` · ${compass(s.windFromDeg, lang)}` : ''}${s.gustKn != null ? ` · ${c.gust} ${nf(s.gustKn, 0)} kn` : ''}`
    );
  if (s.visibilityNm != null) parts.push(`${c.vis} ${nf(Math.min(s.visibilityNm, 30))} nm`);
  return parts;
}

/** Local time, plus UTC when the browser is not on UTC. */
function fmtUtc(iso: string, lang: Lang): string {
  const d = new Date(iso);
  const opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' };
  const locale = lang === 'tr' ? 'tr-TR' : 'en-GB';
  const local = d.toLocaleString(locale, opts);
  if (d.getTimezoneOffset() === 0) return `${local} UTC`;
  return `${local} (${d.toLocaleString(locale, { ...opts, timeZone: 'UTC' })} UTC)`;
}

function fmtDuration(h: number, lang: Lang): string {
  const c = COPY[lang];
  const total = Math.round(h * 60);
  const days = Math.floor(total / 1440);
  const hh = Math.floor((total % 1440) / 60);
  const mm = total % 60;
  return `${days > 0 ? `${days} ${lang === 'tr' ? 'gün' : 'd'} ` : ''}${hh} ${c.hours} ${mm} ${c.minutes}`;
}

function fmtAge(min: number, lang: Lang): string {
  const c = COPY[lang];
  if (min < 60) return `${min} ${c.minutes}`;
  if (min < 48 * 60) return `${Math.round(min / 60)} ${c.hours}`;
  return `${Math.round(min / 1440)} ${lang === 'tr' ? 'gün' : 'd'}`;
}

export function PortEtaCard(props: {
  imo: string;
  port: { unlocode: string; name: string | null; lat: number | null; lon: number | null };
  lang: Lang;
  onSeaContext?: (ctx: TwinSeaContext | null) => void;
  /** Receives each finished estimate, and null while there is none. */
  onEstimate?: (estimate: VoyageEtaResponse | null) => void;
}) {
  const { imo, port, lang, onSeaContext, onEstimate } = props;
  const c = COPY[lang];
  const [manual, setManual] = useState({ fromLat: '', fromLon: '', sog: '' });
  const [data, setData] = useState<VoyageEtaResponse | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');

  const url = useMemo(
    () =>
      port.lat != null && port.lon != null
        ? buildVoyageEtaUrl({ imo, toLat: port.lat, toLon: port.lon, unlocode: port.unlocode, ...manual })
        : null,
    [imo, port.lat, port.lon, port.unlocode, manual]
  );

  useEffect(() => {
    if (!url || isJsdom()) return;
    const ctrl = new AbortController();
    setState('loading');
    const t = setTimeout(() => {
      void fetchVoyageEta(url, ctrl.signal).then((j) => {
        if (ctrl.signal.aborted) return;
        setData(j);
        setState(j ? 'ready' : 'error');
      });
    }, 400);
    return () => {
      ctrl.abort();
      clearTimeout(t);
    };
  }, [url]);

  useEffect(() => {
    onEstimate?.(state === 'ready' ? data : null);
  }, [data, state, onEstimate]);

  // Hand the sea state to the 3D twin: at the ship when its position is known, else at the port.
  useEffect(() => {
    if (!onSeaContext) return;
    if (!data) return;
    if (data.seaAtShip && data.position) {
      onSeaContext({
        sample: data.seaAtShip,
        where: 'ship',
        placeLabel: `${data.position.lat.toFixed(2)}°, ${data.position.lon.toFixed(2)}°`,
        headingDeg: data.position.headingDeg ?? data.position.cogDeg,
        speedKn: data.speed.kn,
      });
    } else if (data.arrival.portNow) {
      onSeaContext({ sample: data.arrival.portNow, where: 'port', placeLabel: port.name ?? port.unlocode, headingDeg: null, speedKn: null });
    }
  }, [data, onSeaContext, port.name, port.unlocode]);

  if (port.lat == null || port.lon == null) return null;

  const pos = data?.position ?? null;
  const showManualPos = state === 'ready' && (!pos || pos.source === 'manual');
  const needSpeed = data && (data.eta.reason === 'stopped' || data.eta.reason === 'no_speed');
  const row = (label: string, value: string, tone = '#E9F0F5') => (
    <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12.5 }}>
      <span style={{ color: '#8CA2B3' }}>{label}</span>
      <span style={{ color: tone, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{value}</span>
    </div>
  );

  return (
    <section data-testid="port-entry-eta" style={{ display: 'flex', flexDirection: 'column', gap: 6, borderLeft: '2px solid #4DD0E1', paddingLeft: 10 }}>
      <h4 style={{ margin: 0, fontSize: 12, fontWeight: 650, color: '#B6C6D2' }}>{c.title}</h4>
      {state === 'loading' && !data && <span style={{ fontSize: 12, color: '#8CA2B3' }}>{c.loading}</span>}
      {state === 'error' && <span style={{ fontSize: 12, color: '#F2A3A3' }}>{c.failed}</span>}

      {data && (
        <>
          {pos && (() => {
            const isStale = pos.source !== 'manual' && data.positionAgeMinutes != null && data.positionAgeMinutes > 15;
            const srcLabel =
              pos.source === 'manual'
                ? c.srcManual
                : `${pos.source === 'digitraffic-ais' ? 'Digitraffic AIS' : pos.source === 'openwaters-ais' ? 'OpenWaters AIS' : c.srcAis}${
                    data.positionAgeMinutes != null ? `, ${fmtAge(data.positionAgeMinutes, lang)} ${c.ago}` : ''
                  }${isStale ? ` (${c.staleTag})` : ''}`;
            return (
              <div
                key={c.position}
                data-stale={isStale ? 'true' : 'false'}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 10,
                  fontSize: 12.5,
                  opacity: isStale ? 0.68 : 1,
                }}
              >
                <span style={{ color: '#8CA2B3' }}>{c.position}</span>
                <span style={{ color: isStale ? '#F5D58A' : '#E9F0F5', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  {`${pos.lat.toFixed(3)}°, ${pos.lon.toFixed(3)}° · ${srcLabel}`}
                </span>
              </div>
            );
          })()}
          {data.speed.kn != null && row(c.speed, `${data.speed.kn.toFixed(1)} kn · ${data.speed.source === 'manual' ? c.srcManual : 'AIS SOG'}`)}
          {data.route &&
            row(
              c.distance,
              `${Math.round(data.route.distanceNm).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB')} nm · ${data.route.method === 'sea-network' ? c.seaLanes : c.straight}`
            )}
          {data.route && data.route.passages.length > 0 && row(c.via, data.route.passages.map((p) => PASSAGE[p]?.[lang] ?? p).join(' → '))}
          {data.eta.etaUtc && data.eta.hours != null && (
            <div data-testid="port-entry-eta-value" style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '6px 0' }}>
              <span style={{ fontSize: 12, color: '#9CD8F0', fontWeight: 650 }}>{c.eta}</span>
              <span style={{ fontSize: 15, color: '#E9F0F5', fontWeight: 650, fontVariantNumeric: 'tabular-nums' }}>{fmtUtc(data.eta.etaUtc, lang)}</span>
              <span style={{ fontSize: 12, color: '#8CA2B3' }}>{fmtDuration(data.eta.hours, lang)}</span>
            </div>
          )}
          {data.eta.reason === 'stopped' && <span style={{ fontSize: 12, color: '#F5D58A' }}>{c.stopped}</span>}
          {data.eta.reason === 'no_speed' && <span style={{ fontSize: 12, color: '#F5D58A' }}>{c.noSpeed}</span>}
          {data.eta.reason === 'no_route' && pos && <span style={{ fontSize: 12, color: '#F2A3A3' }}>{c.noRoute}</span>}
          {(data.voyage.destination || data.voyage.reportedEtaUtc) &&
            row(
              c.aisReported,
              [data.voyage.destination ? `${c.destination}: ${data.voyage.destination}` : null, data.voyage.reportedEtaUtc ? `ETA ${fmtUtc(data.voyage.reportedEtaUtc, lang)}` : null]
                .filter(Boolean)
                .join(' · '),
              '#B6C6D2'
            )}
        </>
      )}

      {(showManualPos || needSpeed) && (
        <div data-testid="port-entry-eta-manual" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {showManualPos && <span style={{ fontSize: 12, color: '#B6C6D2' }}>{c.noPosition}</span>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
            {showManualPos && (
              <>
                <input aria-label={c.lat} placeholder={`${c.lat} (°)`} inputMode="decimal" value={manual.fromLat}
                  onChange={(e) => setManual((m) => ({ ...m, fromLat: e.target.value.replace(/[^\d.-]/g, '') }))} style={{ padding: '6px 8px' }} />
                <input aria-label={c.lon} placeholder={`${c.lon} (°)`} inputMode="decimal" value={manual.fromLon}
                  onChange={(e) => setManual((m) => ({ ...m, fromLon: e.target.value.replace(/[^\d.-]/g, '') }))} style={{ padding: '6px 8px' }} />
              </>
            )}
            <input aria-label={c.plannedSpeed} placeholder={c.plannedSpeed} inputMode="decimal" value={manual.sog}
              onChange={(e) => setManual((m) => ({ ...m, sog: e.target.value.replace(/[^\d.]/g, '') }))} style={{ padding: '6px 8px', gridColumn: showManualPos ? 'auto' : '1 / -1' }} />
          </div>
        </div>
      )}

      {data && (
        <>
          {data.seaAtShip && (
            <div style={{ fontSize: 12, color: '#B6C6D2' }}>
              <span style={{ color: '#8CA2B3' }}>{`${c.seaAtShip}: `}</span>
              {formatSeaSample(data.seaAtShip, lang).join(' · ') || c.unknown}
            </div>
          )}
          {data.arrival.reason === 'ok' && data.arrival.forecast && (
            <div data-testid="port-entry-eta-weather" style={{ fontSize: 12, color: '#E9F0F5' }}>
              <span style={{ color: '#8CA2B3' }}>{`${c.arrivalWx}: `}</span>
              {formatSeaSample(data.arrival.forecast, lang).join(' · ') || c.unknown}
            </div>
          )}
          {data.arrival.reason === 'beyond_forecast' && <span style={{ fontSize: 12, color: '#8CA2B3' }}>{c.beyond}</span>}
          {data.arrival.reason === 'upstream_unavailable' && <span style={{ fontSize: 12, color: '#F2A3A3' }}>{c.wxDown}</span>}
          {data.arrival.portNow && data.arrival.reason !== 'ok' && (
            <div style={{ fontSize: 12, color: '#B6C6D2' }}>
              <span style={{ color: '#8CA2B3' }}>{`${c.portNow}: `}</span>
              {formatSeaSample(data.arrival.portNow, lang).join(' · ') || c.unknown}
            </div>
          )}
          <span style={{ fontSize: 12, color: '#5E7587' }}>{c.note}</span>
          <span style={{ fontSize: 12, color: '#5E7587' }}>
            {`${c.sources}: `}
            {[...new Set(data.sources.map((s) => s.id))]
              .map((id) => (id === 'open-meteo' ? 'Weather data by Open-Meteo.com (CC BY 4.0) · ECMWF / NOAA' : id === 'eurostat-marnet' ? 'Eurostat SeaRoute' : id.startsWith('digitraffic') ? 'Fintraffic Digitraffic AIS' : id === 'openwaters-ais' ? 'OpenWaters AIS' : id))
              .filter((v, i, a) => a.indexOf(v) === i)
              .join(', ')}
          </span>
        </>
      )}
    </section>
  );
}
