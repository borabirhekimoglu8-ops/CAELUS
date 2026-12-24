/**
 * Navigation lights at the places and in the arcs of the Collision Regulations, rules 21 and 23.
 * They are a drawing aid: they do not say that the ship has its lights on.
 */
import type { BuiltShip } from './build';
import type { Vec3 } from './maths';

export type LightKind = 'masthead' | 'port' | 'starboard' | 'stern';

export interface NavigationLight {
  readonly kind: LightKind;
  readonly position: Vec3;
  /** Relative bearings it shows over, degrees clockwise from the bow; `from` may be negative. */
  readonly from: number;
  readonly to: number;
}

/** Rule 21: masthead 225°, sidelights 112.5° each, sternlight 135°. */
const ARC = { side: 112.5, sternTo: 247.5 } as const;
/** Rule 23: a second masthead light, higher and abaft the first, is required from this length. */
const SECOND_MASTHEAD_M = 50;

/** The highest deck of the house: the bridge stands there. */
export function bridgeDeck({ blocks }: Pick<BuiltShip, 'blocks'>): { readonly y0: number; readonly y1: number; readonly front: number } | null {
  const houses = blocks.filter((b) => !b.funnel);
  if (!houses.length) return null;
  const top = houses.reduce((a, b) => (b.y0 > a.y0 ? b : a));
  return { y0: top.y0, y1: top.y1, front: top.front[0] };
}

export function navigationLights(ship: BuiltShip, lengthM: number, beamM: number): NavigationLight[] {
  const bridge = bridgeDeck(ship) ?? { y0: ship.measured.bowHeight + 2, y1: ship.measured.bowHeight + 5, front: 0 };
  const tall = [...ship.masts].sort((a, b) => b.y1 - a.y1);
  const fore = tall.find((m) => m.x > 0) ?? { x: bridge.front - 3, tipX: bridge.front - 3, y1: bridge.y0 + 8 };
  const after = tall.find((m) => m.x < fore.x - lengthM * 0.2) ?? {
    x: fore.x - lengthM * 0.4,
    tipX: fore.x - lengthM * 0.4,
    y1: fore.y1 + 4.5,
  };
  const masthead = (m: { tipX: number; y1: number }): NavigationLight => ({
    kind: 'masthead',
    position: [m.tipX, m.y1 - 0.6, 0],
    from: -ARC.side,
    to: ARC.side,
  });
  const side = (kind: 'port' | 'starboard'): NavigationLight => ({
    kind,
    position: [bridge.front - 1, bridge.y0 + 0.6, (kind === 'starboard' ? 1 : -1) * (beamM / 2 + 0.2)],
    from: kind === 'starboard' ? 0 : -ARC.side,
    to: kind === 'starboard' ? ARC.side : 0,
  });
  return [
    side('starboard'),
    side('port'),
    masthead(fore),
    ...(lengthM >= SECOND_MASTHEAD_M ? [masthead(after)] : []),
    { kind: 'stern', position: [ship.hull.sternX(4) - 0.2, ship.measured.sternHeight + 0.6, 0], from: ARC.side, to: ARC.sternTo },
  ];
}

/** True when a light shows towards an observer at this relative bearing (degrees clockwise from the bow). */
export const showsTowards = ({ from, to }: Pick<NavigationLight, 'from' | 'to'>, bearing: number): boolean =>
  [bearing - 360, bearing, bearing + 360].some((b) => b >= from && b <= to);
