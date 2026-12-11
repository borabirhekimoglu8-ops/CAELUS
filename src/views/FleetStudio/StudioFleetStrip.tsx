import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight, ImageOff } from 'lucide-react';
import type { StudioFleetShip } from './studioFleet';
import type { CaelusLocale } from '../../i18n';

export const STRIP_COPY: Record<CaelusLocale, { fleet: string; ships: (n: number) => string; empty: string; noPhoto: string; logs: string; prev: string; next: string }> = {
  tr: { fleet: 'Filo', ships: (n) => `${n} gemi`, empty: 'Filoya eklediğiniz gemiler fotoğraflarıyla burada sıralanır.', noPhoto: 'Fotoğraf yok', logs: 'Kayıtlar', prev: 'Önceki gemiler', next: 'Sonraki gemiler' },
  en: { fleet: 'Fleet', ships: (n) => `${n} ${n === 1 ? 'ship' : 'ships'}`, empty: 'Ships you add to the fleet line up here with their photos.', noPhoto: 'No photo', logs: 'Logs', prev: 'Previous ships', next: 'Next ships' },
  el: { fleet: 'Στόλος', ships: (n) => `${n} πλοία`, empty: 'Τα πλοία που προσθέτετε εμφανίζονται εδώ με τις φωτογραφίες τους.', noPhoto: 'Χωρίς φωτογραφία', logs: 'Αρχεία', prev: 'Προηγούμενα', next: 'Επόμενα' },
  fr: { fleet: 'Flotte', ships: (n) => `${n} navire${n > 1 ? 's' : ''}`, empty: 'Les navires ajoutés à la flotte s’alignent ici avec leurs photos.', noPhoto: 'Pas de photo', logs: 'Journal', prev: 'Navires précédents', next: 'Navires suivants' },
};

/**
 * Horizontal strip of ship cards across the top of the studio stage. Each card shows the ship's own
 * photo; pressing it puts the ship on the stage and opens its logs.
 */
export const StudioFleetStrip: React.FC<{
  ships: readonly StudioFleetShip[];
  activeImo: string;
  openLogImo: string | null;
  locale: CaelusLocale;
  onOpenShip: (ship: StudioFleetShip) => void;
}> = ({ ships, activeImo, openLogImo, locale, onOpenShip }) => {
  const copy = STRIP_COPY[locale] ?? STRIP_COPY.en;
  const railRef = useRef<HTMLDivElement | null>(null);
  const scrollBy = (dir: 1 | -1) => {
    const el = railRef.current;
    if (el) el.scrollBy({ left: dir * Math.max(240, el.clientWidth * 0.8), behavior: 'smooth' });
  };

  return (
    <nav className="fs-strip" data-testid="studio-fleet-strip" aria-label={copy.fleet}>
      <div className="fs-strip-head">
        <span className="fs-eyebrow">{copy.fleet}</span>
        <span className="fs-strip-count" data-testid="studio-fleet-strip-count">{copy.ships(ships.length)}</span>
        {ships.length > 2 && (
          <span className="fs-strip-arrows">
            <button type="button" className="fs-icon-btn" aria-label={copy.prev} onClick={() => scrollBy(-1)}>
              <ChevronLeft size={14} />
            </button>
            <button type="button" className="fs-icon-btn" aria-label={copy.next} onClick={() => scrollBy(1)}>
              <ChevronRight size={14} />
            </button>
          </span>
        )}
      </div>
      {ships.length === 0 ? (
        <div className="fs-strip-empty" data-testid="studio-fleet-strip-empty">{copy.empty}</div>
      ) : (
        <div className="fs-strip-rail" ref={railRef} role="list">
          {ships.map((s, i) => {
            const active = s.imo === activeImo;
            const logOpen = s.imo === openLogImo;
            return (
              <button
                key={s.id}
                type="button"
                role="listitem"
                className={`fs-card${active ? ' is-active' : ''}${logOpen ? ' is-log-open' : ''}`}
                data-testid={`studio-fleet-card-${s.imo}`}
                aria-pressed={logOpen}
                onClick={() => onOpenShip(s)}
                style={{ ['--fs-card-brand' as string]: s.brandColorHex, ['--fs-card-i' as string]: i } as React.CSSProperties}
              >
                <span className="fs-card-photo">
                  {s.photoUrl ? (
                    <img src={s.photoUrl} alt={s.name} loading="lazy" decoding="async" />
                  ) : (
                    <span className="fs-card-nophoto">
                      <ImageOff size={14} />
                      {copy.noPhoto}
                    </span>
                  )}
                </span>
                <span className="fs-card-body">
                  <span className="fs-card-name">{s.name}</span>
                  <span className="fs-card-meta">
                    <span>{`IMO ${s.imo}`}</span>
                    {s.flag && <span>{s.flag}</span>}
                    {s.loaMeters && <span>{`${Math.round(s.loaMeters)} m`}</span>}
                  </span>
                </span>
                <span className="fs-card-log">{copy.logs}</span>
              </button>
            );
          })}
        </div>
      )}
    </nav>
  );
};
