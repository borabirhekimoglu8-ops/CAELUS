/**
 * P&I olay defteri kayıtları. Belge kasası gibi yalnızca bu tarayıcının localStorage'ında durur;
 * hiçbir yere gönderilmez ve hiçbir kayıt uydurulmaz.
 */
import type { IncidentRecord } from '../engines/classFleet/incidentLog';

const KEY = 'caelus.pi-incidents.v1';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function storage(): Store | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function loadAll(store: Store | null): IncidentRecord[] {
  if (!store) return [];
  try {
    const raw = store.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? (parsed as IncidentRecord[]).filter(
          (r) => r && typeof r.id === 'string' && typeof r.imo === 'string' && Array.isArray(r.evidenceDone)
        )
      : [];
  } catch {
    return [];
  }
}

function saveAll(list: IncidentRecord[], store: Store | null): void {
  store?.setItem(KEY, JSON.stringify(list));
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export function loadIncidents(imo: string, store: Store | null = storage()): IncidentRecord[] {
  return loadAll(store)
    .filter((r) => r.imo === imo)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

export function addIncident(
  draft: Omit<IncidentRecord, 'id' | 'createdAtUtc' | 'evidenceDone'>,
  store: Store | null = storage(),
  nowUtc: string = new Date().toISOString()
): IncidentRecord {
  const rec: IncidentRecord = { ...draft, id: newId(), evidenceDone: [], createdAtUtc: nowUtc };
  saveAll([...loadAll(store), rec], store);
  return rec;
}

export function setIncidentEvidence(id: string, evidenceDone: number[], store: Store | null = storage()): void {
  saveAll(
    loadAll(store).map((r) => (r.id === id ? { ...r, evidenceDone: [...new Set(evidenceDone)].sort((a, b) => a - b) } : r)),
    store
  );
}

export function removeIncident(id: string, store: Store | null = storage()): void {
  saveAll(
    loadAll(store).filter((r) => r.id !== id),
    store
  );
}
