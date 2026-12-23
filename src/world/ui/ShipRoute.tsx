/**
 * The chosen ship's way ahead: the route on the map, and the waves along it as a section that can
 * be read point by point.
 */
import { useEffect, useMemo, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import type { WaveGridFile } from '../../domain/seaLayers/grid';
import { loadClientProjectionContext } from '../../domain/seaTwin/clientRouteContext';
import type { ProjectionContext } from '../../domain/seaTwin/project';
import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';
import { portLabel, type Port } from '../data/ports';
import type { SeaGrid } from '../data/seaGrid';
import type { StageShip } from '../data/ships';
import { drawRoute } from '../layers/route';
import { highestOn, shipRoute, type NoRoute, type RoutePoint } from '../route/shipRoute';
import { WaveProfile } from './WaveProfile';

const hour = (ms: number) => new Date(ms).toLocaleString(getActiveIntlLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const why = (reason: NoRoute, destination: string | null) =>
  ({
    no_destination: pickLocaleText({ tr: 'gemi varış yeri bildirmiyor', en: 'the ship reports no destination' }),
    port_not_read: pickLocaleText({ tr: `“${destination}” yazısından bir liman kodu okunamadı`, en: `no port code could be read from “${destination}”` }),
    not_moving: pickLocaleText({ tr: 'gemi şu an yürümüyor', en: 'the ship is not under way' }),
    speed_unknown: pickLocaleText({ tr: 'geminin hızı bilinmiyor', en: 'the ship’s speed is unknown' }),
    no_sea_way: pickLocaleText({ tr: 'bu limana bir deniz yolu bulunamadı', en: 'no sea way to this port was found' }),
  })[reason];

export function ShipRoute({ map, ship, waves, ports }: { map: maplibregl.Map | null; ship: StageShip; waves: SeaGrid<WaveGridFile> | null; ports: readonly Port[] }) {
  const [sea, setSea] = useState<ProjectionContext | 'failed' | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const wanted = ship.destination !== null;

  useEffect(() => {
    if (!wanted) return;
    let gone = false;
    loadClientProjectionContext().then(
      (next) => !gone && setSea(next),
      () => !gone && setSea('failed')
    );
    return () => {
      gone = true;
    };
  }, [wanted]);

  const file = waves?.status === 'ok' ? waves.file : null;
  const route = useMemo(() => (sea === 'failed' || (wanted && !sea) ? null : shipRoute(ship, sea || {}, file)), [ship, sea, wanted, file]);
  const way = route !== null && typeof route !== 'string' ? route : null;
  const point: RoutePoint | null = way && chosen !== null ? (way.points[Math.min(chosen, way.points.length - 1)] ?? null) : null;

  useEffect(() => {
    if (map) drawRoute(map, way, point, 'wakes');
  }, [map, way, point]);
  useEffect(
    () => () => {
      // Leaving the whole world takes the map down first.
      if (map?.style) drawRoute(map, null, null, 'wakes');
    },
    [map]
  );

  const title = pickLocaleText({ tr: 'Yol', en: 'Way ahead' });
  if (route === null) {
    return (
      <p data-testid="world-stage-route" style={{ margin: 0 }}>
        {title}: {sea === 'failed' ? pickLocaleText({ tr: 'deniz yolları okunamadı, bilinmiyor.', en: 'the sea lanes could not be read, unknown.' }) : pickLocaleText({ tr: 'hesaplanıyor…', en: 'being worked out…' })}
      </p>
    );
  }
  if (typeof route === 'string') {
    return (
      <p data-testid="world-stage-route" style={{ margin: 0 }}>
        {title}: {pickLocaleText({ tr: 'bilinmiyor', en: 'unknown' })}, {why(route, ship.destination)}.
      </p>
    );
  }

  const worst = highestOn(route);
  const forecastEnd = file?.steps.at(-1)?.valid_utc;
  const source = waves?.status === 'ok' ? waves.source : null;
  return (
    <div data-testid="world-stage-route" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <strong style={{ fontSize: 16 }}>
        {worst
          ? pickLocaleText({ tr: `Yolundaki en yüksek dalga ${worst.waveM.toFixed(1)} m, ${hour(worst.atMs)}`, en: `Highest waves on its way: ${worst.waveM.toFixed(1)} m, ${hour(worst.atMs)}` })
          : pickLocaleText({ tr: 'Yolundaki dalga: bilinmiyor', en: 'Waves on its way: unknown' })}
      </strong>
      <span>
        {pickLocaleText({
          tr: `Varış yeri ${portLabel(ports, route.unlocode)}, ${Math.round(route.distanceNm)} deniz mili. ${ship.sogKn!.toFixed(1)} kn ile sürerse varış ${hour(route.arrivalMs)}.`,
          en: `${Math.round(route.distanceNm)} nautical miles to ${portLabel(ports, route.unlocode)}. At a steady ${ship.sogKn!.toFixed(1)} kn it arrives ${hour(route.arrivalMs)}.`,
        })}
      </span>
      <WaveProfile route={route} chosen={chosen} onChoose={setChosen} format={hour} />
      <span style={{ color: 'var(--sea-quiet)' }}>
        {pickLocaleText({ tr: 'Tahmin, seyir için kullanılmaz. Kesik çizgi: dalga bilinmiyor.', en: 'An estimate, not for navigation. Dashed: waves unknown.' })}
        {source && forecastEnd && ` ${source.model} · ${pickLocaleText({ tr: 'son saat', en: 'last hour' })} ${hour(Date.parse(forecastEnd))}${source.stale ? ` · ${pickLocaleText({ tr: 'eski', en: 'old' })}` : ''} · ${source.attribution}`}
      </span>
    </div>
  );
}
