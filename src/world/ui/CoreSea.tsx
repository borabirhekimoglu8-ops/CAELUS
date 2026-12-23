/**
 * CAELUS itself on the world screen: the speaking sea, opened over the map. What it is asked to
 * open moves the world where the world has it, and opens the app's screen where it has not.
 */
import { useEffect, useRef } from 'react';
import { CaelusSea } from '../../components/caelus/CaelusSea';
import { pickLocaleText } from '../../i18n/activeLocale';
import type { AssistantActionDispatchers } from '../../voice/dualBrainAssistant';
import type { StageShip } from '../data/ships';
import { SCREEN_PATHS } from '../menu';

interface Props {
  readonly ships: readonly StageShip[];
  /** Wave height at the chosen point, or null when it is unknown. */
  readonly waveM: number | null;
  readonly onShip: (ship: StageShip) => void;
  readonly onClose: () => void;
}

export default function CoreSea({ ships, waveM, onShip, onClose }: Props) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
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
    <div className="ws-sea" role="dialog" aria-modal="true" aria-label="CAELUS" data-testid="world-sea">
      <button ref={close} type="button" className="ws-sea-close" data-testid="world-sea-close" onClick={onClose}>
        {pickLocaleText({ tr: 'Dünyaya dön', en: 'Back to the world' })}
      </button>
      <CaelusSea dispatchers={dispatchers} waveM={waveM} onOpenFull={() => (window.location.hash = SCREEN_PATHS.assistant)} />
    </div>
  );
}
