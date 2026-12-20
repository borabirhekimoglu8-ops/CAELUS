/**
 * Prompt 23.5: charter party terms a user confirmed after dropping the document. Like the
 * certificate and SOF stores, records live in this browser's localStorage only; every value is
 * one the user saw and confirmed, with the line of the document it came from.
 */

const KEY = 'caelus.charter-parties.v1';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export interface ConfirmedCharterParty {
  id: string;
  imo: string | null;
  vesselName: string | null;
  sourceFile: string;
  form: string | null;
  cpDate: string | null;
  laycanFrom: string | null;
  laycanTo: string | null;
  demurrage: { amount: number; currency: string; per: 'day' | 'hour' } | null;
  despatch: { amount: number; currency: string; per: 'day' | 'hour' } | null;
  laytime: string | null;
  owners: string | null;
  charterers: string | null;
  clauses: Array<{ number: string; title: string }>;
  confirmedAtUtc: string;
}

function storage(): Store | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadCharterParties(store: Store | null = storage()): ConfirmedCharterParty[] {
  if (!store) return [];
  try {
    const parsed = JSON.parse(store.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(parsed) ? (parsed as ConfirmedCharterParty[]).filter((c) => c && typeof c.id === 'string') : [];
  } catch {
    return [];
  }
}

export function saveCharterParty(
  cp: Omit<ConfirmedCharterParty, 'id' | 'confirmedAtUtc'>,
  store: Store | null = storage(),
  nowUtc: string = new Date().toISOString()
): ConfirmedCharterParty {
  const rec: ConfirmedCharterParty = { ...cp, id: crypto.randomUUID(), confirmedAtUtc: nowUtc };
  store?.setItem(KEY, JSON.stringify([...loadCharterParties(store), rec]));
  return rec;
}
