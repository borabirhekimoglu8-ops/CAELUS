import React, { useSyncExternalStore } from 'react';
import { Pause, Play, SkipBack, SkipForward, Square } from 'lucide-react';
import { bulletinHub } from '../services/bulletinHub';

export interface BulletinMiniCopy {
  label: string;
  open: string;
  prev: string;
  next: string;
  pause: string;
  resume: string;
  stop: string;
}

const COPY: Record<'tr' | 'en' | 'el' | 'fr', BulletinMiniCopy> = {
  tr: { label: 'Sesli bülten', open: 'Gazeteyi aç', prev: 'Önceki haber', next: 'Sonraki haber', pause: 'Duraklat', resume: 'Devam et', stop: 'Durdur' },
  en: { label: 'Voice bulletin', open: 'Open the gazette', prev: 'Previous item', next: 'Next item', pause: 'Pause', resume: 'Resume', stop: 'Stop' },
  el: { label: 'Φωνητικό δελτίο', open: 'Άνοιγμα εφημερίδας', prev: 'Προηγούμενο', next: 'Επόμενο', pause: 'Παύση', resume: 'Συνέχεια', stop: 'Διακοπή' },
  fr: { label: 'Bulletin vocal', open: 'Ouvrir la gazette', prev: 'Précédent', next: 'Suivant', pause: 'Pause', resume: 'Reprendre', stop: 'Arrêter' },
};

/** Shown on every screen except the gazette itself while a bulletin is being read. */
export const BulletinMiniPlayer: React.FC<{ locale: string; hidden: boolean; onOpen: () => void }> = ({ locale, hidden, onOpen }) => {
  const state = useSyncExternalStore(bulletinHub.subscribe, bulletinHub.getState);
  const segments = useSyncExternalStore(bulletinHub.subscribe, bulletinHub.getSegments);
  if (hidden || state.status === 'idle') return null;
  const c = COPY[(locale === 'tr' || locale === 'el' || locale === 'fr' ? locale : 'en') as keyof typeof COPY];
  const text = segments[state.index]?.text ?? '';
  return (
    <div className="caelus-mini-player" data-testid="bulletin-mini-player" role="region" aria-label={c.label}>
      <button type="button" className="caelus-mini-text" onClick={onOpen} title={c.open}>
        <span className="caelus-mini-label">{c.label}</span>
        <span className="caelus-mini-now">{text}</span>
      </button>
      <button type="button" aria-label={c.prev} onClick={() => bulletinHub.prev()}>
        <SkipBack size={14} />
      </button>
      {state.status === 'playing' ? (
        <button type="button" aria-label={c.pause} onClick={() => bulletinHub.pause()} data-testid="bulletin-mini-pause">
          <Pause size={14} />
        </button>
      ) : (
        <button type="button" aria-label={c.resume} onClick={() => bulletinHub.resume()}>
          <Play size={14} />
        </button>
      )}
      <button type="button" aria-label={c.next} onClick={() => bulletinHub.next()}>
        <SkipForward size={14} />
      </button>
      <button type="button" aria-label={c.stop} onClick={() => bulletinHub.stop()}>
        <Square size={14} />
      </button>
    </div>
  );
};
