import { describe, expect, it } from 'vitest';
import {
  MAX_VOYAGES,
  VOYAGES_STORAGE_KEY,
  addVoyageDecision,
  addVoyageEvent,
  createVoyage,
  loadVoyages,
  markVoyageLaunched,
  nextVoyageStatus,
  persistVoyages,
  removeVoyage,
  setVoyageStatus,
} from '../src/voyage/voyageStore';

const T0 = '2026-12-13T08:00:00.000Z';
const T1 = '2026-12-13T09:00:00.000Z';

function memoryStorage(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(VOYAGES_STORAGE_KEY, initial);
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe('voyage store', () => {
  it('creates a planned voyage with a created event and does not duplicate an open one', () => {
    const a = createVoyage([], 'TRCES', 'GRJKH', T0);
    expect(a.created).toBe(true);
    expect(a.voyage.status).toBe('plan');
    expect(a.voyage.events).toEqual([{ at: T0, kind: 'created' }]);
    const b = createVoyage(a.list, 'TRCES', 'GRJKH', T1);
    expect(b.created).toBe(false);
    expect(b.list).toHaveLength(1);
    expect(b.voyage.id).toBe(a.voyage.id);
  });

  it('moves plan to monitor on launch, logs share, and stops after report', () => {
    const { list, voyage } = createVoyage([], 'TRIST', 'GRPIR', T0);
    let next = markVoyageLaunched(list, voyage.id, T1);
    expect(next[0].status).toBe('monitor');
    expect(next[0].events.map((e) => e.kind)).toEqual(['created', 'launched', 'status']);
    next = addVoyageEvent(next, voyage.id, 'shared', T1);
    next = setVoyageStatus(next, voyage.id, 'report', T1);
    expect(next[0].status).toBe('report');
    expect(nextVoyageStatus('report')).toBeNull();
    expect(nextVoyageStatus('plan')).toBe('monitor');
    // A reported voyage is closed, so the same route opens a new one.
    expect(createVoyage(next, 'TRIST', 'GRPIR', T1).created).toBe(true);
    expect(removeVoyage(next, voyage.id)).toHaveLength(0);
  });

  it('keeps the list bounded and drops the oldest reported voyage first', () => {
    let list = createVoyage([], 'AAAAA', 'BBBBB', T0).list;
    list = setVoyageStatus(list, list[0].id, 'report', T0);
    for (let i = 0; i < MAX_VOYAGES; i += 1) {
      list = createVoyage(list, `O${i}`, `D${i}`, T1).list;
    }
    expect(list).toHaveLength(MAX_VOYAGES);
    expect(list.some((v) => v.originCode === 'AAAAA')).toBe(false);
    expect(list.some((v) => v.originCode === 'O0')).toBe(true);
  });

  it('logs decisions as trimmed text and ignores empty ones', () => {
    const { list, voyage } = createVoyage([], 'TRCES', 'GRJKH', T0);
    const next = addVoyageDecision(list, voyage.id, '  Wait 2 h if wind is above force 6  ', T1);
    expect(next[0].events[1]).toEqual({ at: T1, kind: 'decision', text: 'Wait 2 h if wind is above force 6' });
    expect(addVoyageDecision(next, voyage.id, '   ', T1)).toBe(next);
    const store = memoryStorage();
    persistVoyages(store, next);
    expect(loadVoyages(store)[0].events[1].text).toBe('Wait 2 h if wind is above force 6');
  });

  it('round-trips through storage and skips broken records', () => {
    const store = memoryStorage();
    const { list } = createVoyage([], 'TRCES', 'GRJKH', T0);
    persistVoyages(store, list);
    expect(loadVoyages(store)).toEqual(list);
    const broken = memoryStorage(JSON.stringify([{ id: 1 }, { ...list[0], status: 'bogus' }, list[0]]));
    expect(loadVoyages(broken)).toEqual(list);
    expect(loadVoyages(memoryStorage('not json'))).toEqual([]);
    expect(loadVoyages(null)).toEqual([]);
  });
});
