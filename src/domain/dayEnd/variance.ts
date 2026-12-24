/**
 * What the day cost or earned against its plan, from the figures the user enters and nothing else.
 * A pair that is not filled in is left out of the sum and named as missing. No cause is claimed.
 */
export const DAY_FIELDS = ['passengers', 'fareEur', 'fuelKg', 'fuelEurPerTon'] as const;
export type DayField = (typeof DAY_FIELDS)[number];
export type DayFigures = Readonly<Record<DayField, number | null>>;

export const NO_FIGURES: DayFigures = { passengers: null, fareEur: null, fuelKg: null, fuelEurPerTon: null };

export interface DayVariance {
  /** Euros against the plan by what moved them, the biggest first; more money for the company is above zero. */
  readonly parts: readonly { readonly field: DayField; readonly eur: number }[];
  /** Null until the ticket side or the fuel side is complete. */
  readonly totalEur: number | null;
  /** True when one of the two sides is not complete, so the sum speaks for the other only. */
  readonly partial: 'tickets' | 'fuel' | null;
}

/** Price times amount split in two, so that the two parts add up to the whole difference. */
function split(planAmount: number | null, planPrice: number | null, amount: number | null, price: number | null) {
  if (planAmount === null || planPrice === null || amount === null || price === null) return null;
  return { byAmount: (amount - planAmount) * planPrice, byPrice: (price - planPrice) * amount };
}

export function dayVariance(plan: DayFigures, actual: DayFigures): DayVariance {
  const tickets = split(plan.passengers, plan.fareEur, actual.passengers, actual.fareEur);
  const tons = (kg: number | null) => (kg === null ? null : kg / 1000);
  const fuel = split(tons(plan.fuelKg), plan.fuelEurPerTon, tons(actual.fuelKg), actual.fuelEurPerTon);
  const parts = [
    ...(tickets ? [{ field: 'passengers' as const, eur: tickets.byAmount }, { field: 'fareEur' as const, eur: tickets.byPrice }] : []),
    ...(fuel ? [{ field: 'fuelKg' as const, eur: 0 - fuel.byAmount }, { field: 'fuelEurPerTon' as const, eur: 0 - fuel.byPrice }] : []),
  ].sort((a, b) => Math.abs(b.eur) - Math.abs(a.eur));
  return {
    parts,
    totalEur: parts.length === 0 ? null : parts.reduce((sum, p) => sum + p.eur, 0),
    partial: parts.length === 0 || (tickets && fuel) ? null : tickets ? 'tickets' : 'fuel',
  };
}

/** A figure as people type it: 1.180 and 1 180 are whole, 37,5 and 37.5 have a decimal. Null when it is none. */
export function readFigure(text: string): number | null {
  const t = text.trim().replace(/\s/g, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  const plain = /^\d{1,3}([.,]\d{3})+$/.test(t) ? t.replace(/[.,]/g, '') : t.replace(',', '.');
  const v = Number(plain);
  return Number.isFinite(v) ? v : null;
}
