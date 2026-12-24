/** Where the ship lies on the sea and how it is looked at. */
import { clamp, mix, type Vec3 } from '../sky';

const RAD = Math.PI / 180;
/** The camera's vertical field of view, degrees; wider on a tall screen. */
export const FIELD = 34;
export const verticalField = (aspect: number): number =>
  ((aspect < 1 ? mix(FIELD * 1.45, FIELD, clamp(aspect, 0.4, 1)) : FIELD) * RAD) / 2;

export interface ShipPose {
  /** The way the camera looks, compass degrees; the ship lies straight ahead. */
  readonly azimuth: number;
  /** The way the bow points, compass degrees. */
  readonly heading: number;
  readonly distanceM: number;
  /** Camera height above the water, metres. */
  readonly eyeM: number;
  /** Speed through the water from the ship's own AIS message; 0 draws no wake. */
  readonly speedKn: number;
  /** 0 to 1: windows, deck and navigation lights. A viewing aid, not a claim that they are on. */
  readonly lights: number;
  readonly look: 'solid' | 'wireframe' | 'section' | 'hologram' | 'sources';
  /** 0 to 1 while the ship rises from its keel; null when it stands finished. */
  readonly built: number | null;
}

/** The distance at which a ship of this length fills this share of the screen's width. */
export function distanceFor(lengthM: number, share: number, aspect: number): number {
  return Math.max(lengthM * 0.7, lengthM / (2 * Math.tan(verticalField(aspect)) * aspect * share));
}

export interface ShipPlace {
  /** Columns: bow, up, starboard, in the world's axes (x east, y up, z north). */
  readonly basis: number[];
  readonly at: Vec3;
}

/** The ship moves a little with the sea: the higher the waves and the shorter the ship, the more. */
export function shipPlace(pose: Pick<ShipPose, 'azimuth' | 'heading' | 'distanceM'>, lengthM: number, waveM: number, seconds: number): ShipPlace {
  const small = Math.min(1, 60 / lengthM);
  const heave = waveM * 0.1 * Math.sin(seconds * 0.71);
  const roll = Math.min(0.05, waveM * 0.011 * small * 2) * Math.sin(seconds * 0.62 + 1);
  const pitch = Math.min(0.02, waveM * 0.004 * small) * Math.sin(seconds * 0.53);
  const y = pose.heading * RAD;
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(y), Math.sin(y), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
  const bow = [sy * cp, sp, cy * cp];
  const side = [cy, 0, -sy];
  const up = [-sy * sp, cp, -cy * sp];
  const a = pose.azimuth * RAD;
  return {
    basis: [...bow, ...up.map((v, i) => v * cr + side[i] * sr), ...side.map((v, i) => v * cr - up[i] * sr)],
    at: [Math.sin(a) * pose.distanceM, heave, Math.cos(a) * pose.distanceM],
  };
}

/** A direction of the world in the ship's own axes, ignoring its small movements. */
export function inShipAxes([x, y, z]: Vec3, heading: number): Vec3 {
  const a = heading * RAD;
  return [x * Math.sin(a) + z * Math.cos(a), y, x * Math.cos(a) - z * Math.sin(a)];
}

/**
 * Where a point of the ship (metres to the bow, up and to starboard) is on the screen, as shares of its
 * width and height, for a camera that keeps the horizon at `horizon`. Null when it is behind the camera.
 */
export function onScreen(point: Vec3, pose: ShipPose, aspect: number, horizon: number): { x: number; y: number } | null {
  const { basis } = shipPlace(pose, 1000, 0, 0);
  const a = pose.azimuth * RAD;
  const world = [0, 1, 2].map((i) => basis[i] * point[0] + basis[3 + i] * point[1] + basis[6 + i] * point[2]);
  const ahead = pose.distanceM + world[0] * Math.sin(a) + world[2] * Math.cos(a);
  const aside = world[0] * Math.cos(a) - world[2] * Math.sin(a);
  const up = world[1] - pose.eyeM;
  const ty = Math.tan(verticalField(aspect));
  const pitch = -Math.atan(ty * (1 - 2 * horizon));
  const depth = ahead * Math.cos(pitch) + up * Math.sin(pitch);
  if (depth <= 1) return null;
  const high = up * Math.cos(pitch) - ahead * Math.sin(pitch);
  return { x: 0.5 + aside / (depth * ty * aspect) / 2, y: 0.5 - high / (depth * ty) / 2 };
}
