/** Synthetic case for tests only: no real ship, port call or charter party. */
import type { LaytimeCase, NotaryPosition } from '../../../src/domain/notary/schema';

export const read = <T>(value: T, clause_id: string | null = null) => ({ state: 'read' as const, value, clause_id });

export function position(over: Partial<NotaryPosition> = {}): NotaryPosition {
  return {
    nor_tendered_utc: read('2026-03-02T05:00:00.000Z'),
    completed_utc: read('2026-03-10T05:00:00.000Z'),
    cargo_kg: read(30_000_000),
    allowance: read({ kind: 'rate', kg_per_day: 10_000_000 }, 'c6'),
    commencement: read({ kind: 'turn_time', minutes: 720 }, 'c6'),
    basis: read({ kind: 'SHINC' }, 'c6'),
    holidays: read([]),
    worked_in_excepted: read([]),
    demurrage_cents_per_day: read(1_440_000, 'c7'),
    demurrage_basis: read('pro_rata', 'c7'),
    always_on_demurrage: read(true, 'c7'),
    despatch_cents_per_day: read(720_000, 'c7'),
    despatch_basis: read('WTS', 'c7'),
    interruptions: [{ interruption_id: 'rain', stops_laytime: false, stops_demurrage: false, clause_id: null }],
    ...over,
  };
}

const RAIN_STOPS = [{ interruption_id: 'rain', stops_laytime: true, stops_demurrage: false, clause_id: 'c8' }];

export function twoSidedCase(over: Partial<LaytimeCase> = {}): LaytimeCase {
  return {
    operation: 'discharging',
    currency: 'USD',
    utc_offset_minutes: 180,
    clauses: [
      { id: 'c6', number: '6', text: 'Synthetic laytime clause.' },
      { id: 'c7', number: '7', text: 'Synthetic demurrage clause.' },
      { id: 'c8', number: '8', text: 'Synthetic weather clause.' },
    ],
    interruptions: [{ id: 'rain', kind: 'weather', from_utc: '2026-03-03T06:00:00.000Z', to_utc: '2026-03-03T16:00:00.000Z', event_ids: [] }],
    owner: position(),
    charterer: position({ interruptions: RAIN_STOPS }),
    ...over,
  };
}
