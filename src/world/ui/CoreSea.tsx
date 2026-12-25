/**
 * CAELUS itself on the world screen: the speaking sea, opened over the map. What it is asked to
 * open moves the world where the world has it, and opens the app's screen where it has not.
 */
import { useEffect, useRef } from 'react';
import { CaelusSea } from '../../components/caelus/CaelusSea';
import { pickLocaleText } from '../../i18n/activeLocale';
import type { KahinArrivalPort } from '../../sea/kahinSea';
import { positionLabel } from '../../sea/useSeaHere';
import type { AssistantActionDispatchers } from '../../voice/dualBrainAssistant';
import type { StageShip } from '../data/ships';
import { SCREEN_PATHS } from '../menu';

interface Props {
  readonly ships: readonly StageShip[];
  /** The point chosen on the world, or null when none is. */
  readonly point: { readonly lat: number; readonly lon: number } | null;
  /** Wave height at the chosen point, or null when it is unknown. */
  readonly waveM: number | null;
  /** Instant (ms UTC) of the world clock when opened. */
  readonly timeMs?: number | null;
  readonly arrivalPort?: KahinArrivalPort | null;
  readonly arrivalEtaMs?: number | null;
  readonly openKahinNonce?: number;
  readonly onShip: (ship: StageShip) => void;
  readonly onClose: () => void;
}

export default function CoreSea({
  ships,
  point,
  waveM,
  timeMs = null,
  arrivalPort,
  arrivalEtaMs = null,
  openKahinNonce = 0,
  onShip,
  onClose,
}: Props) {
  const close = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    close.current?.focus();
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
    return () => {
      window.removeEventListener('keydown', key);
      previous?.focus();
    };
  }, [onClose]);

  const dispatchers: AssistantActionDispatchers = {
    onOpenRoute: (origin, destination) => {
      window.location.hash = `${SCREEN_PATHS.globe}?${new URLSearchParams({ origin: origin.unlocode, dest: destination.unlocode })}`;
    },
    onSelectVessel: (vessel) => {
      const seen = ships.find((s) => s.mmsi === vessel.mmsi);
      if (!seen) {
        window.location.hash = `${SCREEN_PATHS.fleet}?${new URLSearchParams({ imo: vessel.imo })}`;
        return;
      }
      onClose();
      onShip(seen);
    },
  };

  return (
    <div ref={dialogRef} className="ws-sea" role="dialog" aria-modal="true" aria-label="CAELUS" data-testid="world-sea">
      <button ref={close} type="button" className="ws-sea-close" data-testid="world-sea-close" onClick={onClose}>
        {pickLocaleText({ tr: 'Dünyaya dön', en: 'Back to the world' })}
      </button>
      <CaelusSea
        dispatchers={dispatchers}
        place={point ? { ...point, name: positionLabel(point.lat, point.lon) } : null}
        arrivalPort={arrivalPort}
        arrivalEtaMs={arrivalEtaMs}
        openKahinNonce={openKahinNonce}
        waveM={point ? waveM : undefined}
        timeMs={timeMs}
        onOpenFull={() => (window.location.hash = SCREEN_PATHS.assistant)} />
    </div>
  );
}
