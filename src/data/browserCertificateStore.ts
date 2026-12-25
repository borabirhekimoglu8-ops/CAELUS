/**
 * Browser-side store for the certificates a user enters per ship (IMO). Like the BIMCO SOF store,
 * records live in this browser's localStorage only; nothing is fetched or invented.
 */
import { buildCertificate, type CertificateDraft, type ShipCertificate } from '../domain/portEntry/certificateTracker';
import { isTauriRuntime } from '../platform/dataAccess';
import { mirrorCertificatesToDesktop } from '../platform/desktopAlertsBridge';

const KEY = 'caelus.ship-certificates.v1';
/** Sent on `window` after a change, so that other cards on the page read the list again. */
export const SHIP_CERTIFICATES_CHANGED = 'caelus:ship-certificates';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function storage(): Store | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function loadAll(store: Store | null): ShipCertificate[] {
  if (!store) return [];
  try {
    const raw = store.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? (parsed as ShipCertificate[]).filter((c) => c && typeof c.id === 'string' && typeof c.imo === 'string' && typeof c.kind === 'string')
      : [];
  } catch {
    return [];
  }
}

function saveAll(list: ShipCertificate[], store: Store | null): void {
  store?.setItem(KEY, JSON.stringify(list));
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SHIP_CERTIFICATES_CHANGED));
  if (isTauriRuntime()) {
    void mirrorCertificatesToDesktop(list);
  }
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** Every certificate in this browser, for CAELUS Core's certificate questions. */
export function loadAllShipCertificates(store: Store | null = storage()): ShipCertificate[] {
  return loadAll(store);
}

export function loadShipCertificates(imo: string, store: Store | null = storage()): ShipCertificate[] {
  return loadAll(store)
    .filter((c) => c.imo === imo)
    .sort((a, b) => (a.expiresOn ?? '9999').localeCompare(b.expiresOn ?? '9999'));
}

export function addShipCertificate(
  imo: string,
  draft: CertificateDraft,
  store: Store | null = storage(),
  nowUtc: string = new Date().toISOString()
): ShipCertificate {
  const cert = buildCertificate(imo, draft, newId(), nowUtc);
  saveAll([...loadAll(store), cert], store);
  return cert;
}

export function removeShipCertificate(id: string, store: Store | null = storage()): void {
  saveAll(
    loadAll(store).filter((c) => c.id !== id),
    store
  );
}
