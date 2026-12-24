/**
 * The deck log on this device. Rows are kept whole, with their signatures, so the chain goes on after a
 * reload instead of starting again at 1.
 */
import type { Ed25519DeckLogEntry } from './OfflineVoiceDeckLogbook';

const KEY = 'caelus_deck_log_v3';

const isRow = (v: unknown): v is Ed25519DeckLogEntry => {
  const e = v as Partial<Ed25519DeckLogEntry> | null;
  return (
    typeof e === 'object' && e !== null &&
    typeof e.id === 'string' && typeof e.sequenceNumber === 'number' && typeof e.officialLogRowTr === 'string' &&
    typeof e.contentHashHex === 'string' && typeof e.ed25519SignatureHex === 'string'
  );
};

/** Newest first. A row that was changed by hand is still shown: the chain check is what reports it. */
export function readDeckLog(): Ed25519DeckLogEntry[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(rows) ? rows.filter(isRow) : [];
  } catch {
    return [];
  }
}

/** False when the device would not keep the rows, so the caller can say so. */
export function writeDeckLog(rows: readonly Ed25519DeckLogEntry[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(rows));
    return true;
  } catch {
    return false;
  }
}
