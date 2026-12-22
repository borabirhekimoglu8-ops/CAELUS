/**
 * The opening sentence (tek dünya Phase 2.8): fixed rules over the data on screen, never a model.
 * The user's own ships come first; otherwise the most notable real state of the sea. Every
 * sentence carries its number's source.
 */
import { pickLocaleText } from '../i18n/activeLocale';
import type { WaveGridFile } from '../domain/seaLayers/grid';
import type { Cyclones } from './data/cyclones';
import { isPlace } from './data/cyclones';
import type { MyShip } from './data/myShips';
import type { StageShip } from './data/ships';
import type { Strait } from './data/straits';

export interface Sentence {
  readonly text: string;
  readonly source: string;
}

export interface Facts {
  readonly myShips: readonly MyShip[];
  /** `null` while positions are loading or could not be read. */
  readonly ships: readonly StageShip[] | null;
  readonly cyclones: Cyclones | null;
  readonly straits: readonly Strait[] | null;
  readonly waves: { readonly file: WaveGridFile; readonly step: number; readonly model: string } | null;
}

/** A storm closer to one of the user's ships than this is worth saying first. */
export const NEAR_STORM_KM = 500;

export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

const reportOf = (mine: MyShip, ships: readonly StageShip[]) =>
  mine.mmsi ? (ships.find((s) => s.mmsi === mine.mmsi) ?? null) : null;

function aboutMine({ myShips, ships, cyclones }: Facts): Sentence | null {
  if (myShips.length === 0 || ships === null) return null;
  if (cyclones?.status === 'ok') {
    for (const mine of myShips) {
      const at = reportOf(mine, ships);
      if (!at) continue;
      for (const storm of cyclones.storms) {
        if (!isPlace(storm.position)) continue;
        const km = Math.round(distanceKm(at.lat, at.lon, storm.position[1], storm.position[0]));
        if (km <= NEAR_STORM_KM) {
          return {
            text: pickLocaleText({ tr: `${mine.name}, ${storm.name} fırtınasına ${km} km uzakta.`, en: `${mine.name} is ${km} km from the storm ${storm.name}.` }),
            source: `AIS · GDACS`,
          };
        }
      }
    }
  }
  const silent = myShips.filter((mine) => !reportOf(mine, ships)).length;
  const total = myShips.length;
  return {
    text:
      silent === 0
        ? pickLocaleText({ tr: `${total} geminizin hepsi konum bildiriyor.`, en: `All ${total} of your ships report a position.` })
        : pickLocaleText({ tr: `${total} geminizden ${silent} tanesinin güncel konumu bilinmiyor.`, en: `${silent} of your ${total} ships have no current position.` }),
    source: 'AIS',
  };
}

function highestWave(waves: NonNullable<Facts['waves']>): Sentence | null {
  const { file, step } = waves;
  const values = file.steps[step]?.wave_height_m ?? [];
  let best = -1;
  let at = -1;
  values.forEach((h, i) => {
    if (h !== null && h > best) {
      best = h;
      at = i;
    }
  });
  if (at < 0) return null;
  const lat = file.lat_min + Math.floor(at / file.nlon) * file.step_deg;
  const lon = file.lon_min + (at % file.nlon) * file.step_deg;
  const place = `${Math.abs(lat).toFixed(0)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(0)}°${lon >= 0 ? 'E' : 'W'}`;
  return {
    text: pickLocaleText({ tr: `Şu an en yüksek dalga ${best.toFixed(1)} m, ${place} yakınında.`, en: `The highest waves now are ${best.toFixed(1)} m, near ${place}.` }),
    source: `${waves.model} · ${new Date(file.steps[step]!.valid_utc).toLocaleString()}`,
  };
}

export function openingSentence(facts: Facts): Sentence | null {
  const mine = aboutMine(facts);
  if (mine) return mine;
  const { cyclones, straits, waves } = facts;
  if (cyclones?.status === 'ok' && cyclones.storms.length > 0) {
    const [storm] = [...cyclones.storms].sort((a, b) => (b.maxWindKmh ?? 0) - (a.maxWindKmh ?? 0));
    return {
      text: pickLocaleText({ tr: `${storm!.name} fırtınası etkin.`, en: `The storm ${storm!.name} is active.` }),
      source: 'GDACS',
    };
  }
  const disrupted = straits?.find((s) => s.disruption !== null && s.daily !== null);
  if (disrupted) {
    const count = Math.round(disrupted.daily!);
    return {
      text:
        disrupted.disruption === 'drop'
          ? pickLocaleText({ tr: `${disrupted.name} geçişleri olağandan az: günde ${count}.`, en: `Fewer ships than usual pass ${disrupted.name}: ${count} a day.` })
          : pickLocaleText({ tr: `${disrupted.name} geçişleri olağandan çok: günde ${count}.`, en: `More ships than usual pass ${disrupted.name}: ${count} a day.` }),
      source: pickLocaleText({ tr: `IMF PortWatch tahmini, ${disrupted.date}`, en: `IMF PortWatch estimate, ${disrupted.date}` }),
    };
  }
  return waves ? highestWave(waves) : null;
}
