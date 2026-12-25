/**
 * Conflict-free Horizon living-sea shell for K7 Phase 6 (Port-call Notary) and Phase 7 (Wait Killer).
 *
 * Uses `src/sea/HorizonSea` (`K1`) and `src/components/brand/PortholeEmblem` (`K2`) directly without
 * touching `src/screens/horizon/**` or `src/domain/navigation/workPage.ts`.
 */
import { useId, useMemo, type ReactNode } from 'react';
import { PortholeEmblem } from '../brand/PortholeEmblem';
import { useI18n, type CaelusLocale } from '../../i18n';
import { HorizonSea } from '../../sea/HorizonSea';
import { seaInputs, UNKNOWN_SEA } from '../../sea/forecast';
import { isDay } from '../../sea/sky';
import { positionLabel, useSeaHere, type SeaPlace } from '../../sea/useSeaHere';
import './k7-shell.css';

export type K7RouteId = 'notary' | 'notary-verify' | 'wait-killer';

const SHELL_NAV: Record<
  CaelusLocale,
  {
    readonly brandName: string;
    readonly homeAriaLabel: string;
    readonly navAriaLabel: string;
    readonly world: string;
    readonly notary: string;
    readonly verify: string;
    readonly waitKiller: string;
    readonly seaNote: (where: string, wave: string, roughest: boolean, source: string | null) => string;
  }
> = {
  tr: {
    brandName: 'CAELUS',
    homeAriaLabel: 'CAELUS Dünya ekranı',
    navAriaLabel: 'CAELUS gezinme',
    world: 'Dünya',
    notary: 'Deniz Noteri',
    verify: 'Mühür Doğrula',
    waitKiller: 'Bekleme Katili',
    seaNote: (where, wave, roughest, source) =>
      `${roughest ? `Şu an en dalgalı açık deniz (${where})` : `${where} açıkları`}: dalga ${wave} m${source ? ` · ${source}` : ''}`,
  },
  en: {
    brandName: 'CAELUS',
    homeAriaLabel: 'CAELUS World screen',
    navAriaLabel: 'CAELUS navigation',
    world: 'World',
    notary: 'Port-call Notary',
    verify: 'Verify Seal',
    waitKiller: 'Wait Killer',
    seaNote: (where, wave, roughest, source) =>
      `${roughest ? `Roughest open sea right now (${where})` : `Sea off ${where}`}: waves ${wave} m${source ? ` · ${source}` : ''}`,
  },
  el: {
    brandName: 'CAELUS',
    homeAriaLabel: 'Οθόνη κόσμου CAELUS',
    navAriaLabel: 'Πλοήγηση CAELUS',
    world: 'Κόσμος',
    notary: 'Ναυτικός Συμβολαιογράφος',
    verify: 'Έλεγχος Σφραγίδας',
    waitKiller: 'Μείωση Αναμονής',
    seaNote: (where, wave, roughest, source) =>
      `${roughest ? `Πιο ταραγμένη θάλασσα τώρα (${where})` : `Θάλασσα ανοιχτά ${where}`}: κύμα ${wave} m${source ? ` · ${source}` : ''}`,
  },
  fr: {
    brandName: 'CAELUS',
    homeAriaLabel: 'Écran monde CAELUS',
    navAriaLabel: 'Navigation CAELUS',
    world: 'Monde',
    notary: 'Notaire d’escale',
    verify: 'Vérifier un sceau',
    waitKiller: 'Réducteur d’attente',
    seaNote: (where, wave, roughest, source) =>
      `${roughest ? `Mer la plus forte en ce moment (${where})` : `Mer au large de ${where}`} : vagues ${wave} m${source ? ` · ${source}` : ''}`,
  },
};

export interface K7HorizonShellProps {
  readonly testId: string;
  readonly activeRoute: K7RouteId;
  readonly eyebrow: string;
  readonly title: string;
  readonly lead: ReactNode;
  readonly place?: SeaPlace | null;
  readonly children: ReactNode;
}

export function K7HorizonShell({
  testId,
  activeRoute,
  eyebrow,
  title,
  lead,
  place = null,
  children,
}: K7HorizonShellProps) {
  const { locale } = useI18n();
  const nav = SHELL_NAV[locale] ?? SHELL_NAV.en;
  const headingId = useId();
  const here = useSeaHere(place);
  const { waveM, atMs } = here;
  const [lat, lon] = [here.place?.lat, here.place?.lon];

  const forecast = useMemo(
    () => ({
      ...UNKNOWN_SEA,
      waveM,
      place: lat === undefined || lon === undefined ? null : { lat, lon },
      timeMs: atMs,
    }),
    [waveM, lat, lon, atMs],
  );

  const day = useMemo(() => isDay(seaInputs(forecast).sky.sun), [forecast]);
  const where = here.name ?? (here.place ? positionLabel(here.place.lat, here.place.lon) : null);

  return (
    <div className="k7-root" data-testid={testId}>
      <header className="k7-topbar" data-testid="k7-topbar">
        <a href="#/world" className="k7-brand" aria-label={nav.homeAriaLabel}>
          <PortholeEmblem size={32} alt="" testId="k7-porthole-emblem" />
          <span className="k7-brand-word">{nav.brandName}</span>
        </a>
        <nav className="k7-nav" aria-label={nav.navAriaLabel}>
          <a href="#/world" data-testid="k7-nav-world">{nav.world}</a>
          <a
            href="#/notary"
            data-testid="k7-nav-notary"
            aria-current={activeRoute === 'notary' ? 'page' : undefined}
          >
            {nav.notary}
          </a>
          <a
            href="#/notary/verify"
            data-testid="k7-nav-verify"
            aria-current={activeRoute === 'notary-verify' ? 'page' : undefined}
          >
            {nav.verify}
          </a>
          <a
            href="#/wait-killer"
            data-testid="k7-nav-wait-killer"
            aria-current={activeRoute === 'wait-killer' ? 'page' : undefined}
          >
            {nav.waitKiller}
          </a>
        </nav>
      </header>

      <div className="k7-stage" data-day={day ? 'true' : undefined}>
        <HorizonSea forecast={forecast} horizon={0.5} words={0.42} />
        <div className="k7-sky">
          <p className="k7-eyebrow">{eyebrow}</p>
          <h1 id={headingId} data-testid="k7-page-title" aria-live="polite">
            {title}
          </h1>
        </div>
        <div className="k7-water">
          <div className="k7-lead" data-testid="k7-page-lead">{lead}</div>
          {where && waveM !== null && (
            <small className="k7-sea-note" data-testid="k7-sea-note">
              {nav.seaNote(where, waveM.toFixed(1), here.roughest, here.source)}
            </small>
          )}
        </div>
      </div>

      <main className="k7-body" aria-labelledby={headingId}>
        {children}
      </main>
    </div>
  );
}

export function K7Section({
  title,
  note,
  testId,
  children,
}: {
  readonly title: string;
  readonly note?: ReactNode;
  readonly testId?: string;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="k7-section" data-testid={testId} aria-labelledby={id}>
      <div>
        <h2 id={id}>{title}</h2>
        {note && <p className="k7-section-note">{note}</p>}
      </div>
      <div>{children}</div>
    </section>
  );
}
