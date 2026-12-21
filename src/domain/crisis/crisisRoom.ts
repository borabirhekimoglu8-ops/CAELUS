/**
 * Prompt 27 (Part B.3, idea 24.5): crisis room.
 *
 * One incident record kept in this browser: what happened, which ships, the contacts the company
 * typed in, and a timeline the user writes. Nothing is sent anywhere: CAELUS makes no call and sends
 * no message; a phone number is only a link the user may tap themselves.
 */
import { haversineNm } from '../math/geo';

export const CRISIS_KINDS = ['accident', 'storm', 'piracy', 'pollution', 'medical', 'other'] as const;
export type CrisisKind = (typeof CRISIS_KINDS)[number];

export interface CrisisContact {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly phone: string;
  readonly email: string;
}

export interface CrisisTimelineEntry {
  readonly id: string;
  readonly atUtc: string;
  readonly text: string;
}

export interface CrisisPosition {
  readonly lat: number;
  readonly lon: number;
  /** Where the position came from: typed by the user, or a ship's last AIS fix. */
  readonly source: string;
  readonly observedUtc: string | null;
}

export interface CrisisIncident {
  readonly id: string;
  readonly kind: CrisisKind;
  readonly title: string;
  readonly openedUtc: string;
  readonly closedUtc: string | null;
  readonly position: CrisisPosition | null;
  readonly affectedShipImos: readonly string[];
  readonly contacts: readonly CrisisContact[];
  readonly timeline: readonly CrisisTimelineEntry[];
}

export const CRISIS_STORAGE_KEY = 'caelus.crisis-room.v1';
export const MAX_CRISIS_INCIDENTS = 20;
const MAX_TEXT = 1000;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStore(): Store | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isIncident(x: unknown): x is CrisisIncident {
  if (!x || typeof x !== 'object') return false;
  const i = x as Record<string, unknown>;
  return (
    typeof i.id === 'string' &&
    typeof i.title === 'string' &&
    typeof i.openedUtc === 'string' &&
    (CRISIS_KINDS as readonly string[]).includes(String(i.kind)) &&
    Array.isArray(i.timeline) &&
    Array.isArray(i.contacts) &&
    Array.isArray(i.affectedShipImos)
  );
}

export function loadIncidents(store: Store | null = defaultStore()): CrisisIncident[] {
  if (!store) return [];
  try {
    const raw = store.getItem(CRISIS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter(isIncident) : [];
  } catch {
    return [];
  }
}

function saveIncidents(list: CrisisIncident[], store: Store | null): void {
  store?.setItem(CRISIS_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_CRISIS_INCIDENTS)));
}

export function openIncident(
  input: { kind: CrisisKind; title: string; nowUtc: string },
  store: Store | null = defaultStore()
): CrisisIncident {
  const incident: CrisisIncident = {
    id: newId(),
    kind: input.kind,
    title: input.title.trim().slice(0, 200),
    openedUtc: input.nowUtc,
    closedUtc: null,
    position: null,
    affectedShipImos: [],
    contacts: [],
    timeline: [],
  };
  saveIncidents([incident, ...loadIncidents(store)], store);
  return incident;
}

export function updateIncident(
  id: string,
  change: (i: CrisisIncident) => CrisisIncident,
  store: Store | null = defaultStore()
): CrisisIncident | null {
  const list = loadIncidents(store);
  const idx = list.findIndex((i) => i.id === id);
  if (idx < 0) return null;
  const next = change(list[idx]);
  list[idx] = next;
  saveIncidents(list, store);
  return next;
}

export function addTimelineEntry(i: CrisisIncident, text: string, nowUtc: string): CrisisIncident {
  const t = text.trim().slice(0, MAX_TEXT);
  if (!t) return i;
  return { ...i, timeline: [...i.timeline, { id: newId(), atUtc: nowUtc, text: t }] };
}

export function addContact(i: CrisisIncident, c: Omit<CrisisContact, 'id'>): CrisisIncident {
  const name = c.name.trim().slice(0, 120);
  if (!name) return i;
  return {
    ...i,
    contacts: [...i.contacts, { id: newId(), name, role: c.role.trim().slice(0, 120), phone: c.phone.trim().slice(0, 40), email: c.email.trim().slice(0, 160) }],
  };
}

export function toggleAffectedShip(i: CrisisIncident, imo: string): CrisisIncident {
  const has = i.affectedShipImos.includes(imo);
  return { ...i, affectedShipImos: has ? i.affectedShipImos.filter((x) => x !== imo) : [...i.affectedShipImos, imo] };
}

/** A position typed by the user, or null when it is not a valid latitude and longitude. */
export function parsePosition(latRaw: string, lonRaw: string, source: string, observedUtc: string | null): CrisisPosition | null {
  const lat = Number(latRaw.replace(',', '.'));
  const lon = Number(lonRaw.replace(',', '.'));
  if (!latRaw.trim() || !lonRaw.trim() || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon, source, observedUtc };
}

/** Only `tel:` links built from digits, spaces, + and dashes; anything else is shown as plain text. */
export function telHref(phone: string): string | null {
  const p = phone.trim();
  return /^\+?[0-9][0-9 ()-]{4,30}$/.test(p) ? `tel:${p.replace(/[ ()-]/g, '')}` : null;
}

export interface NearbyPort {
  readonly unlocode: string;
  readonly name: string;
  readonly country: string;
  readonly distanceNm: number;
}

export interface PortRecord {
  readonly unlocode: string;
  readonly name: string;
  readonly country: string;
  readonly lat: number;
  readonly lon: number;
  readonly functionCode?: string;
}

/** The nearest seaports (UN/LOCODE function 1) by great-circle distance. */
export function nearestSeaports(position: { lat: number; lon: number }, ports: readonly PortRecord[], count = 3): NearbyPort[] {
  return ports
    .filter((p) => (p.functionCode ?? '1').startsWith('1') && Number.isFinite(p.lat) && Number.isFinite(p.lon))
    .map((p) => ({ unlocode: p.unlocode, name: p.name, country: p.country, distanceNm: haversineNm(position.lat, position.lon, p.lat, p.lon) }))
    .sort((a, b) => a.distanceNm - b.distanceNm)
    .slice(0, count)
    .map((p) => ({ ...p, distanceNm: Math.round(p.distanceNm * 10) / 10 }));
}
