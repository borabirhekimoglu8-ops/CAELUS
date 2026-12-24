/**
 * Speed, seats and fuel of a ship as its owner writes them. The public registers carry no fuel
 * figure at all, so without these no voyage cost can be worked out. They stay on the device.
 */
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';

const KEY = 'caelus_ship_figures_v1';

export interface ShipFigures {
  readonly speedKnots: number;
  readonly seats: number;
  readonly fuelKgPerHour: number;
}

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

function readAll(): Record<string, ShipFigures> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return kept && typeof kept === 'object' ? (kept as Record<string, ShipFigures>) : {};
  } catch {
    return {};
  }
}

export function ownShipFigures(imo: string): ShipFigures | null {
  const f = readAll()[imo];
  return f && positive(f.speedKnots) && positive(f.seats) && positive(f.fuelKgPerHour) ? f : null;
}

export function keepShipFigures(imo: string, figures: ShipFigures): void {
  localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [imo]: figures }));
}

/** The ship with its owner's figures in place of the register's; the same object when there is nothing to change. */
export function withOwnFigures(ship: VerifiedImoVessel | null): VerifiedImoVessel | null {
  const own = ship && ownShipFigures(ship.imo);
  if (!ship || !own) return ship;
  if (ship.serviceSpeedKnots === own.speedKnots && ship.paxCapacity === own.seats && ship.fuelBurnKgPerHourAtService === own.fuelKgPerHour) return ship;
  return { ...ship, serviceSpeedKnots: own.speedKnots, paxCapacity: own.seats, fuelBurnKgPerHourAtService: own.fuelKgPerHour };
}
