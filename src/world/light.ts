/**
 * The light of the world screen: it follows the sun over the place being looked at, or the user's
 * own choice. The colours are `src/styles/sea-palette.css`; the map reads them from there.
 */
import type maplibregl from 'maplibre-gl';
import {
  GHOST_LIGHTS_CORE_LAYER,
  GHOST_LIGHTS_HALO_LAYER,
  ghostLightPalette,
} from './layers/ghostLights';
import {
  GNSS_SAFETY_FILL_LAYER,
  GNSS_SAFETY_OUTLINE_LAYER,
  gnssSafetyPalette,
} from './layers/gnssSafety';

export type Light = 'day' | 'dusk' | 'night' | 'bridge';
export type LightChoice = Light | 'auto';

const KEY = 'caelus.world.light';
const CHOICES = new Set<LightChoice>(['auto', 'day', 'dusk', 'night', 'bridge']);

export function lightAt(sunElevationDeg: number): Light {
  return sunElevationDeg > 0 ? 'day' : sunElevationDeg > -12 ? 'dusk' : 'night';
}

export function readLightChoice(): LightChoice {
  try {
    const stored = localStorage.getItem(KEY) as LightChoice | null;
    return stored && CHOICES.has(stored) ? stored : 'auto';
  } catch {
    return 'auto';
  }
}

export function keepLightChoice(choice: LightChoice): void {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // The choice then lasts only as long as the page.
  }
}

const appliedByMap = new WeakMap<maplibregl.Map, Map<string, string>>();

/** Paints the map's own layers in the colours of the light now set on the document. */
export function paintMapLight(map: maplibregl.Map, light: Light): void {
  let applied = appliedByMap.get(map);
  if (!applied) {
    applied = new Map<string, string>();
    appliedByMap.set(map, applied);
  }
  const style = getComputedStyle(document.documentElement);
  const colour = (name: string) => style.getPropertyValue(`--sea-${name}`).trim();
  const paint = (layer: string, property: string, value: unknown) => {
    if (!value || !map.getLayer(layer)) return;
    const key = `p:${layer}:${property}`;
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    if (applied.get(key) === serialized) return;
    applied.set(key, serialized);
    map.setPaintProperty(layer, property, value);
  };
  paint('sea', 'background-color', colour('water'));
  paint('land', 'fill-color', colour('land'));
  paint('coast', 'line-color', colour('coast'));
  paint('coast-light', 'line-color', colour('coast'));
  paint('track', 'line-color', colour('text'));
  paint('ships', 'circle-color', colour('live'));
  paint('ships', 'circle-stroke-color', colour('live'));
  paint('hull', 'fill-color', colour('live'));
  paint('hull-line', 'line-color', colour('live'));
  paint('hull-mark', 'circle-stroke-color', colour('live'));
  paint('mist', 'fill-color', colour('live'));
  paint('mist-centre', 'circle-color', colour('live'));
  if (light === 'bridge') {
    paint('wakes', 'line-gradient', ['interpolate', ['linear'], ['line-progress'], 0, 'rgba(255,106,77,0)', 1, 'rgba(255,106,77,0.75)']);
  } else if (light === 'day') {
    paint('wakes', 'line-gradient', ['interpolate', ['linear'], ['line-progress'], 0, 'rgba(0,85,79,0)', 1, 'rgba(10,31,48,0.65)']);
  } else {
    paint('wakes', 'line-gradient', ['interpolate', ['linear'], ['line-progress'], 0, 'rgba(87,224,210,0)', 1, 'rgba(238,243,247,0.8)']);
  }
  paint('world-wind', 'line-color', colour('text'));
  paint('world-ports', 'circle-color', colour('quiet'));
  paint('world-straits', 'line-color', ['case', ['get', 'disrupted'], '#b8452f', colour('quiet')]);
  paint('world-straits-unknown', 'line-color', ['case', ['get', 'disrupted'], '#b8452f', colour('quiet')]);
  const storm = ['case', ['get', 'red'], '#b8452f', colour('text')];
  paint('world-cyclones-cone', 'line-color', storm);
  paint('world-cyclones-track', 'line-color', storm);
  paint('world-cyclones', 'circle-stroke-color', storm);
  const ghost = ghostLightPalette(light);
  paint(GHOST_LIGHTS_HALO_LAYER, 'circle-color', ghost.haloColor);
  paint(GHOST_LIGHTS_HALO_LAYER, 'circle-opacity', ghost.haloOpacity);
  paint(GHOST_LIGHTS_CORE_LAYER, 'circle-color', ghost.coreColor);
  paint(GHOST_LIGHTS_CORE_LAYER, 'circle-opacity', ghost.coreOpacity);
  paint(GHOST_LIGHTS_CORE_LAYER, 'circle-stroke-color', ghost.strokeColor);
  paint(GHOST_LIGHTS_CORE_LAYER, 'circle-stroke-opacity', ghost.strokeOpacity);
  const gnss = gnssSafetyPalette(light);
  paint(GNSS_SAFETY_FILL_LAYER, 'fill-color', gnss.fillColor);
  paint(GNSS_SAFETY_FILL_LAYER, 'fill-opacity', gnss.fillOpacity);
  paint(GNSS_SAFETY_OUTLINE_LAYER, 'line-color', gnss.strokeColor);
  // Satellite pictures are bright and in every colour, which the bridge's red light cannot be.
  if (map.getLayer('world-ground')) {
    const groundVis = light === 'bridge' ? 'none' : 'visible';
    if (applied.get('l:world-ground:visibility') !== groundVis) {
      applied.set('l:world-ground:visibility', groundVis);
      map.setLayoutProperty('world-ground', 'visibility', groundVis);
    }
  }
  if (typeof map.setSky === 'function') {
    const bg = colour('bg');
    const water = colour('water');
    const skyKey = `${bg}|${water}`;
    if (bg && water && applied.get('sky') !== skyKey) {
      applied.set('sky', skyKey);
      map.setSky({ 'sky-color': bg, 'horizon-color': water, 'sky-horizon-blend': 0.35 });
    }
  }
}
