/**
 * Sefer nesnesi: bir rota, planlandığı andan rapora kadar tek bir kayıtta toplanır.
 * Kayıtlar yalnız bu tarayıcıda (localStorage) tutulur; sunucuya hiçbir şey gönderilmez.
 * Olaylar metin değil tür olarak saklanır, böylece arayüz her dilde kendi metnini yazar.
 */

export type VoyageStatus = 'plan' | 'monitor' | 'report';
export type VoyageEventKind = 'created' | 'launched' | 'shared' | 'status' | 'decision';

export interface VoyageEvent {
  at: string;
  kind: VoyageEventKind;
  /** Yalnız 'status' olayında: geçilen yeni durum. */
  status?: VoyageStatus;
  /** Yalnız 'decision' olayında: kullanıcının yazdığı karar ya da not. */
  text?: string;
}

export interface Voyage {
  id: string;
  originCode: string;
  destCode: string;
  createdAt: string;
  updatedAt: string;
  status: VoyageStatus;
  events: VoyageEvent[];
}

export const VOYAGES_STORAGE_KEY = 'caelus.voyages';
/** Tarayıcıda tutulan en fazla sefer; en eski raporlanmış sefer önce düşer. */
export const MAX_VOYAGES = 24;
const STATUSES: readonly VoyageStatus[] = ['plan', 'monitor', 'report'];
const KINDS: readonly VoyageEventKind[] = ['created', 'launched', 'shared', 'status', 'decision'];
/** Bir karar notunun en fazla uzunluğu. */
export const MAX_DECISION_CHARS = 500;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function isStatus(x: unknown): x is VoyageStatus {
  return typeof x === 'string' && (STATUSES as readonly string[]).includes(x);
}

function parseEvent(x: unknown): VoyageEvent | null {
  if (!x || typeof x !== 'object') return null;
  const e = x as Record<string, unknown>;
  if (typeof e.at !== 'string' || typeof e.kind !== 'string' || !(KINDS as readonly string[]).includes(e.kind)) return null;
  const ev: VoyageEvent = { at: e.at, kind: e.kind as VoyageEventKind };
  if (isStatus(e.status)) ev.status = e.status;
  if (typeof e.text === 'string') ev.text = e.text.slice(0, MAX_DECISION_CHARS);
  if (ev.kind === 'decision' && !ev.text) return null;
  return ev;
}

function parseVoyage(x: unknown): Voyage | null {
  if (!x || typeof x !== 'object') return null;
  const v = x as Record<string, unknown>;
  if (
    typeof v.id !== 'string' ||
    typeof v.originCode !== 'string' ||
    typeof v.destCode !== 'string' ||
    typeof v.createdAt !== 'string' ||
    typeof v.updatedAt !== 'string' ||
    !isStatus(v.status)
  ) {
    return null;
  }
  const events = Array.isArray(v.events) ? v.events.map(parseEvent).filter((e): e is VoyageEvent => e !== null) : [];
  return {
    id: v.id,
    originCode: v.originCode,
    destCode: v.destCode,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
    status: v.status,
    events,
  };
}

/** Bozuk ya da eski biçimli kayıtları sessizce atlar; hiçbir alan uydurulmaz. */
export function loadVoyages(storage: StorageLike | null | undefined): Voyage[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(VOYAGES_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.map(parseVoyage).filter((v): v is Voyage => v !== null);
  } catch {
    return [];
  }
}

export function persistVoyages(storage: StorageLike | null | undefined, list: Voyage[]): void {
  if (!storage) return;
  try {
    storage.setItem(VOYAGES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* depolama kapalıysa seferler yalnız bu oturumda kalır */
  }
}

function newId(now: string): string {
  return `v-${Date.parse(now).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Aynı rota için açık (raporlanmamış) bir sefer varsa onu döndürür. */
export function findOpenVoyage(list: Voyage[], originCode: string, destCode: string): Voyage | undefined {
  return list.find((v) => v.originCode === originCode && v.destCode === destCode && v.status !== 'report');
}

/**
 * Rotayı sefer olarak kaydeder. Aynı rotanın açık seferi varsa yenisi açılmaz.
 * Liste en yeni önce sıralanır; sınır aşılırsa en eski raporlanmış sefer, o da yoksa en eski sefer düşer.
 */
export function createVoyage(
  list: Voyage[],
  originCode: string,
  destCode: string,
  now: string,
): { list: Voyage[]; voyage: Voyage; created: boolean } {
  const existing = findOpenVoyage(list, originCode, destCode);
  if (existing) return { list, voyage: existing, created: false };
  const voyage: Voyage = {
    id: newId(now),
    originCode,
    destCode,
    createdAt: now,
    updatedAt: now,
    status: 'plan',
    events: [{ at: now, kind: 'created' }],
  };
  let next = [voyage, ...list];
  while (next.length > MAX_VOYAGES) {
    let dropAt = -1;
    for (let i = next.length - 1; i > 0; i -= 1) {
      if (next[i].status === 'report') {
        dropAt = i;
        break;
      }
    }
    next = next.filter((_, i) => i !== (dropAt > 0 ? dropAt : next.length - 1));
  }
  return { list: next, voyage, created: true };
}

function touch(list: Voyage[], id: string, update: (v: Voyage) => Voyage): Voyage[] {
  return list.map((v) => (v.id === id ? update(v) : v));
}

export function addVoyageEvent(list: Voyage[], id: string, kind: Exclude<VoyageEventKind, 'status' | 'decision'>, now: string): Voyage[] {
  return touch(list, id, (v) => ({ ...v, updatedAt: now, events: [...v.events, { at: now, kind }] }));
}

export function setVoyageStatus(list: Voyage[], id: string, status: VoyageStatus, now: string): Voyage[] {
  return touch(list, id, (v) =>
    v.status === status ? v : { ...v, status, updatedAt: now, events: [...v.events, { at: now, kind: 'status', status }] },
  );
}

/**
 * Karar günlüğü: seferin zaman çizelgesine kullanıcının yazdığı bir karar ya da not ekler.
 * Boş metin eklenmez; uzun metin kısaltılır.
 */
export function addVoyageDecision(list: Voyage[], id: string, text: string, now: string): Voyage[] {
  const clean = text.trim().slice(0, MAX_DECISION_CHARS);
  if (!clean) return list;
  return touch(list, id, (v) => ({ ...v, updatedAt: now, events: [...v.events, { at: now, kind: 'decision', text: clean }] }));
}

/** Planla → İzle → Rapor. Raporlanmış seferin sonraki durumu yoktur. */
export function nextVoyageStatus(status: VoyageStatus): VoyageStatus | null {
  const i = STATUSES.indexOf(status);
  return i >= 0 && i < STATUSES.length - 1 ? STATUSES[i + 1] : null;
}

/** Rota başlatıldığında: olayı yazar, plandaki seferi izlemeye alır. */
export function markVoyageLaunched(list: Voyage[], id: string, now: string): Voyage[] {
  const withEvent = addVoyageEvent(list, id, 'launched', now);
  const v = withEvent.find((x) => x.id === id);
  return v && v.status === 'plan' ? setVoyageStatus(withEvent, id, 'monitor', now) : withEvent;
}

export function removeVoyage(list: Voyage[], id: string): Voyage[] {
  return list.filter((v) => v.id !== id);
}
