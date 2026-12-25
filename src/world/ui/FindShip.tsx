/** One question on a dark sea: which ship is yours? */
import { useEffect, useRef, useState } from 'react';
import { pickLocaleText } from '../../i18n/activeLocale';
import { fetchLastFix, shipCandidates, type IndexedShip, type ShipCandidate } from '../data/findShip';
import type { MyShip } from '../data/myShips';
import type { StageShip } from '../data/ships';
import { SCREEN_PATHS } from '../menu';

export interface FoundFix {
  readonly name: string;
  readonly lat: number;
  readonly lon: number;
  readonly observedUtc: string;
  readonly source: string;
}

interface Props {
  readonly ships: readonly StageShip[];
  readonly myShips: readonly MyShip[];
  readonly onShip: (ship: StageShip) => void;
  readonly onFix: (fix: FoundFix) => void;
  readonly onClose: () => void;
}

export function FindShip({ ships, myShips, onShip, onFix, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState<readonly IndexedShip[]>([]);
  const [note, setNote] = useState<{ text: string; imo: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      previous?.focus();
    };
  }, []);

  useEffect(() => {
    let stale = false;
    const q = query.trim().replace(/^imo\s*/i, '');
    if (q.length < 3) return setIndex([]);
    const wait = setTimeout(() => {
      void import('../../data/imoVesselsRegistry')
        .then((m) => m.searchVerifiedImoVessels(q, 8))
        .then((found) => !stale && setIndex(found))
        .catch(() => !stale && setIndex([]));
    }, 250);
    return () => {
      stale = true;
      clearTimeout(wait);
    };
  }, [query]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (e.shiftKey) {
        if (document.activeElement === first || !dialogRef.current.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !dialogRef.current.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const found = shipCandidates(query, ships, index);
  const mine = myShips.map((m) => ({ name: m.name, imo: m.imo || null, mmsi: m.mmsi || null, live: ships.find((s) => s.mmsi === m.mmsi) ?? null }));

  const pick = async (c: ShipCandidate) => {
    if (c.live) {
      onShip(c.live);
      return onClose();
    }
    setBusy(true);
    const fix = c.mmsi ? await fetchLastFix(c.mmsi) : ({ status: 'none' } as const);
    setBusy(false);
    if (fix.status === 'ok') {
      onFix({ name: c.name, ...fix });
      return onClose();
    }
    setNote({
      imo: c.imo,
      text: fix.status === 'none'
        ? pickLocaleText({ tr: `${c.name}: konumu bilinmiyor. Son 8 günde kayıtlı bir bildirimi yok.`, en: `${c.name}: position unknown. Nothing recorded in the last 8 days.` })
        : pickLocaleText({ tr: `${c.name}: konum kaydı şu an okunamadı.`, en: `${c.name}: the position record could not be read just now.` }),
    });
  };

  const row = (c: ShipCandidate) => (
    <li key={`${c.imo}-${c.mmsi}-${c.name}`}>
      <button type="button" disabled={busy} onClick={() => void pick(c)}>
        {c.name}
        <span>
          {[c.imo && `IMO ${c.imo}`, c.mmsi && `MMSI ${c.mmsi}`, c.live && pickLocaleText({ tr: 'şu an bildiriyor', en: 'reporting now' })].filter(Boolean).join(' · ')}
        </span>
      </button>
    </li>
  );
  const question = pickLocaleText({ tr: 'Hangi gemi senin?', en: 'Which ship is yours?' });

  return (
    <div ref={dialogRef} className="ws-find" role="dialog" aria-modal="true" aria-label={question} data-testid="world-find">
      <div>
        <h2>{question}</h2>
        <input type="search" autoFocus aria-label={question} placeholder={pickLocaleText({ tr: 'Gemi adı, IMO ya da MMSI', en: 'Ship name, IMO or MMSI' })} value={query} onChange={(e) => { setQuery(e.target.value); setNote(null); }} />
        {query.trim().length < 2 && mine.length > 0 && <ul>{mine.map(row)}</ul>}
        {query.trim().length >= 2 && <ul>{found.map(row)}</ul>}
        {query.trim().length >= 3 && found.length === 0 && <p>{pickLocaleText({ tr: 'Bu gemi bulunamadı.', en: 'That ship was not found.' })}</p>}
        {note && <p role="status">{note.text}</p>}
        {(note || (query.trim().length >= 3 && found.length === 0)) && (
          <a href={note?.imo ? `${SCREEN_PATHS.fleet}?imo=${note.imo}` : SCREEN_PATHS.fleet} data-testid="world-find-manual">
            {pickLocaleText({ tr: 'Gemiyi elle ekle (Filo)', en: 'Add the ship by hand (Fleet)' })}
          </a>
        )}
        <button type="button" data-testid="world-find-skip" onClick={onClose}>
          {pickLocaleText({ tr: 'Şimdilik dünyayı gez', en: 'Just look at the world for now' })}
        </button>
      </div>
    </div>
  );
}
