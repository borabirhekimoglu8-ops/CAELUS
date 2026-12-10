/**
 * Pure helpers for placing 3D vessel models on MapLibre through
 * `@dvt3d/maplibre-three-plugin`.
 *
 * The plugin's world is 1,024,000 units for the whole Earth circumference, so one
 * metre is NOT one world unit. `Creator.createRTCGroup()` only converts metres to
 * world units when it is called WITHOUT an explicit scale; as soon as a scale array is
 * passed, that array is used verbatim. Passing `[1, 1, 1]` or `[10, 10, 10]` therefore
 * made a 120 m ship render roughly 4.7 km to 47 km long. Every scale handed to the
 * plugin must go through {@link computeVesselRtcScale}.
 */
import type { VesselHullCategory } from '../contracts';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import type { LiveAisVesselTarget } from '../services/liveMaritimeFeeds';

const EARTH_RADIUS_M = 6_371_008.8;
const EARTH_CIRCUMFERENCE_M = 2 * Math.PI * EARTH_RADIUS_M;
const PLUGIN_WORLD_SIZE = 1_024_000;
const MAPLIBRE_TILE_SIZE_PX = 512;
const MAX_LAT = 85.051129;

/** Smallest on-screen hull length (px) we allow before exaggerating the model. */
export const MIN_VESSEL_SCREEN_LENGTH_PX = 34;
/** Upper bound of the visibility exaggeration so ships never cover whole seas. */
export const MAX_VESSEL_EXAGGERATION = 60;

function clampLat(lat: number): number {
  if (!Number.isFinite(lat)) return 0;
  return Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
}

/** Plugin world units per real metre at a latitude (same formula as the plugin's SceneTransform). */
export function pluginUnitsPerMeter(lat: number): number {
  return Math.abs(PLUGIN_WORLD_SIZE / Math.cos((clampLat(lat) * Math.PI) / 180) / EARTH_CIRCUMFERENCE_M);
}

/** Ground metres covered by one CSS pixel at a MapLibre zoom (512 px tiles). */
export function metersPerPixelAtZoom(lat: number, zoom: number): number {
  const z = Number.isFinite(zoom) ? zoom : 10;
  return (
    (EARTH_CIRCUMFERENCE_M * Math.cos((clampLat(lat) * Math.PI) / 180)) /
    (MAPLIBRE_TILE_SIZE_PX * Math.pow(2, z))
  );
}

/**
 * Visual exaggeration (>= 1) so a hull is at least {@link MIN_VESSEL_SCREEN_LENGTH_PX} long
 * on screen. At close zoom it is exactly 1, i.e. true metric size.
 */
export function computeVesselVisualExaggeration(lat: number, zoom: number, loaMeters: number): number {
  const loa = Number.isFinite(loaMeters) && loaMeters > 5 ? loaMeters : 120;
  const screenPx = loa / metersPerPixelAtZoom(lat, zoom);
  if (screenPx >= MIN_VESSEL_SCREEN_LENGTH_PX) return 1;
  return Math.min(MAX_VESSEL_EXAGGERATION, MIN_VESSEL_SCREEN_LENGTH_PX / Math.max(1e-6, screenPx));
}

/** Uniform RTC group scale (plugin units per model metre, incl. visibility exaggeration). */
export function computeVesselRtcScale(lat: number, zoom: number, loaMeters: number): number {
  return pluginUnitsPerMeter(lat) * computeVesselVisualExaggeration(lat, zoom, loaMeters);
}

/** Maps the edge AIS `vessel_type` label (see `aisShipTypeToLabel`) to a hull silhouette class. */
export function hullCategoryFromAisLabel(label: string, name = ''): VesselHullCategory {
  const up = `${label || ''} ${name || ''}`.toUpperCase();
  if (/(LNG|LPG|GAS|METHANE)/.test(up)) return 'lng_carrier';
  if (/(HSC|CATAMARAN|YACHT|PATROL|COAST_GUARD|TUG|PILOT|OFFSHORE)/.test(up)) return 'catamaran_hsc';
  if (/(ROPAX|FERRY|PASSENGER|CRUISE)/.test(up)) return 'monohull_ropax';
  if (/CONTAINER/.test(up)) return 'container_ulcv';
  if (/(TANKER|CHEM|OIL|PRODUCT)/.test(up)) return 'product_tanker';
  if (/(BULK|ORE|GRAIN)/.test(up)) return 'bulk_carrier';
  return 'monohull_ropax';
}

/**
 * Builds a renderable vessel envelope for a selected live AIS target. Prefers the
 * registry record when its IMO has already been resolved; otherwise keeps every
 * particular at 0 (never fabricated) so the 3D pipeline uses the hull-class envelope.
 */
export function buildRenderableVesselFromAisTarget(
  target: LiveAisVesselTarget,
  registryLookup?: (imo: string) => VerifiedImoVessel | null
): VerifiedImoVessel {
  const cleanImo = String(target.imo || '').replace(/\D/g, '');
  const registered = cleanImo.length === 7 && registryLookup ? registryLookup(cleanImo) : null;
  if (registered) return registered;

  return {
    imo: cleanImo.length === 7 ? cleanImo : '',
    mmsi: String(target.mmsi || '—'),
    name: String(target.name || '').trim() || `MMSI ${target.mmsi}`,
    operator: '—',
    flag: '—',
    vesselClassLabel: String(target.vessel_type || 'AIS'),
    hullType: hullCategoryFromAisLabel(target.vessel_type, target.name),
    yearBuilt: 0,
    builder: '—',
    loaMeters: 0,
    beamMeters: 0,
    draftMeters: 0,
    airDraftMeters: 0,
    grossTonnage: 0,
    serviceSpeedKnots: 0,
    maxSpeedKnots: 0,
    paxCapacity: 0,
    carCapacity: 0,
    propulsionSummary: '—',
    mainEngineKw: 0,
    fuelBurnKgPerHourAtService: 0,
    classificationSociety: 'DNV',
    hasVerifiedParticulars: false,
    photoUrl: '',
    photoAttribution: `MMSI ${target.mmsi}`,
  };
}

/** Stable identity for a selected AIS target (IMO when present, otherwise MMSI). */
export function aisTargetModelKey(target: Pick<LiveAisVesselTarget, 'imo' | 'mmsi' | 'id'>): string {
  const imo = String(target.imo || '').replace(/\D/g, '');
  if (imo.length === 7) return `imo:${imo}`;
  if (target.mmsi) return `mmsi:${target.mmsi}`;
  return `id:${target.id}`;
}

/** MapLibre heading (deg, clockwise from north) -> RTC group Z rotation for a +X-bow model. */
export function headingDegToRtcRotationZ(headingDeg: number): number {
  const h = Number.isFinite(headingDeg) ? headingDeg : 0;
  return ((-h + 90) * Math.PI) / 180;
}

/**
 * Plugin world position of a lng/lat (mirror of the plugin's `SceneTransform.lngLatToVector3`).
 * `Creator.createRTCGroup()` returns a plain `THREE.Group` with no `setPosition()`, so moving
 * an existing ship means writing this into `group.position`.
 */
export function pluginLngLatToWorld(lon: number, lat: number): [number, number, number] {
  const k = PLUGIN_WORLD_SIZE / EARTH_CIRCUMFERENCE_M;
  const deg = Math.PI / 180;
  const safeLat = clampLat(lat);
  return [
    -EARTH_RADIUS_M * deg * lon * k,
    -EARTH_RADIUS_M * Math.log(Math.tan(Math.PI * 0.25 + 0.5 * deg * safeLat)) * k,
    0,
  ];
}

/** Moves an RTC group (plain THREE.Group or one exposing setPosition) to a lng/lat. */
export function moveRtcGroupTo(
  group: { position?: { set: (x: number, y: number, z: number) => unknown }; setPosition?: (p: number[]) => unknown; userData?: Record<string, unknown> } | null | undefined,
  lon: number,
  lat: number
): boolean {
  if (!group || !Number.isFinite(lon) || !Number.isFinite(lat)) return false;
  if (typeof group.setPosition === 'function') {
    group.setPosition([lon, lat, 0]);
  } else if (group.position && typeof group.position.set === 'function') {
    const [x, y, z] = pluginLngLatToWorld(lon, lat);
    group.position.set(x, y, z);
  } else {
    return false;
  }
  group.userData = { ...(group.userData ?? {}), caelusLat: lat };
  return true;
}
