/**
 * The day's tour: up to four places worth a look, picked by fixed rules from the data on screen,
 * never by a model. A place whose data is missing is left out.
 */
import type { WaveGridFile } from '../../domain/seaLayers/grid';
import type { ProjectionContext } from '../../domain/seaTwin/project';
import { pickLocaleText } from '../../i18n/activeLocale';
import type { WorldStop } from '../camera/stops';
import { portLabel, type Port } from '../data/ports';
import { stepNear, type GridSource } from '../data/seaGrid';
import type { MyShip } from '../data/myShips';
import type { StageShip } from '../data/ships';
import type { Strait } from '../data/straits';
import { highestOn, shipRoute } from '../route/shipRoute';

export interface TourStop {
  readonly id: 'highest-sea' | 'hardest-way' | 'that-hour' | 'strait';
  readonly text: string;
  readonly source: string;
  readonly to: { readonly ship: StageShip } | { readonly place: WorldStop };
  /** The moment to show, `null` for now. */
  readonly atMs: number | null;
}

export interface TourFacts {
  readonly waves: { readonly file: WaveGridFile; readonly source: GridSource } | null;
  readonly ships: readonly StageShip[];
  readonly myShips: readonly MyShip[];
  readonly straits: readonly Strait[] | null;
  readonly ports: readonly Port[];
  readonly sea: ProjectionContext | null;
  readonly nowMs: number;
}

const place = (lon: number, lat: number, zoom: number): { place: WorldStop } => ({
  place: { kind: 'region', id: `${lat.toFixed(2)},${lon.toFixed(2)}`, camera: { lon: ((((lon + 180) % 360) + 360) % 360) - 180, lat, zoom, pitch: 0, bearing: 0 } },
});

function highestSea({ waves, nowMs }: TourFacts): TourStop | null {
  const step = waves && stepNear(waves.file.steps.map((s) => s.valid_utc), nowMs);
  if (!waves || step === null) return null;
  const { file, source } = waves;
  let at = -1;
  let best = 0;
  file.steps[step]!.wave_height_m.forEach((h, i) => {
    if (h !== null && h > best) {
      best = h;
      at = i;
    }
  });
  if (at < 0) return null;
  return {
    id: 'highest-sea',
    text: pickLocaleText({ tr: `Dünyanın en yüksek denizi şu an burada: ${best.toFixed(1)} metre.`, en: `The highest sea in the world is here now: ${best.toFixed(1)} metres.` }),
    source: source.model,
    to: place(file.lon_min + (at % file.nlon) * file.step_deg, file.lat_min + Math.floor(at / file.nlon) * file.step_deg, 3),
    atMs: null,
  };
}

function hardestWay({ waves, ships, myShips, ports, sea }: TourFacts): TourStop[] {
  if (!waves || !sea) return [];
  const mine = ships.filter((s) => myShips.some((m) => m.mmsi === s.mmsi || (s.imo !== null && m.imo === s.imo)));
  let best: { ship: StageShip; at: NonNullable<ReturnType<typeof highestOn>>; port: string } | null = null;
  for (const ship of mine.length ? mine : ships) {
    const route = shipRoute(ship, sea, waves.file);
    const at = typeof route === 'string' ? null : highestOn(route);
    if (typeof route !== 'string' && at && (!best || at.waveM > best.at.waveM)) best = { ship, at, port: route.unlocode };
  }
  if (!best) return [];
  const { ship, at } = best;
  const port = portLabel(ports, best.port);
  const height = at.waveM.toFixed(1);
  const source = `${ship.source} · ${waves.source.model}`;
  return [
    {
      id: 'hardest-way',
      text: mine.length
        ? pickLocaleText({ tr: `Gemileriniz içinde en yüksek dalga ${ship.name} yolunda: ${height} metre, varış ${port}.`, en: `Of your ships, ${ship.name} has the highest waves ahead: ${height} metres on its way to ${port}.` })
        : pickLocaleText({ tr: `Görünen gemiler içinde en yüksek dalga ${ship.name} yolunda: ${height} metre, varış ${port}.`, en: `Of the ships in view, ${ship.name} has the highest waves ahead: ${height} metres on its way to ${port}.` }),
      source,
      to: { ship },
      atMs: null,
    },
    {
      id: 'that-hour',
      text: pickLocaleText({ tr: `Hızını korursa o denize burada giriyor. Işık ve dalga o saatin.`, en: `At a steady speed it meets that sea here. The light and the waves are of that hour.` }),
      source,
      to: place(at.lon, at.lat, 5),
      atMs: at.atMs,
    },
  ];
}

function strait({ straits }: TourFacts): TourStop | null {
  const counted = (straits ?? []).filter((s) => s.daily !== null);
  const pick = counted.find((s) => s.disruption !== null) ?? [...counted].sort((a, b) => b.daily! - a.daily!)[0];
  if (!pick) return null;
  const count = Math.round(pick.daily!);
  return {
    id: 'strait',
    text:
      pick.disruption === 'drop'
        ? pickLocaleText({ tr: `${pick.name} geçişleri olağandan az: günde ${count}.`, en: `Fewer ships than usual pass ${pick.name}: ${count} a day.` })
        : pick.disruption !== null
          ? pickLocaleText({ tr: `${pick.name} geçişleri olağandan çok: günde ${count}.`, en: `More ships than usual pass ${pick.name}: ${count} a day.` })
          : pickLocaleText({ tr: `Sayılan geçitlerin en yoğunu ${pick.name}: günde ${count} gemi.`, en: `The busiest of the counted straits is ${pick.name}: ${count} ships a day.` }),
    source: pickLocaleText({ tr: `IMF PortWatch tahmini, ${pick.date}`, en: `IMF PortWatch estimate, ${pick.date}` }),
    to: place(pick.lon, pick.lat, 5.5),
    atMs: null,
  };
}

export const tourStops = (facts: TourFacts): TourStop[] => [highestSea(facts), ...hardestWay(facts), strait(facts)].filter((s) => s !== null);
