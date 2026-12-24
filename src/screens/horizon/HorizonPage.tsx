/**
 * One work screen on the horizon design: its question in the sky, its answer on the water, and flat
 * sections under it. Every redrawn screen of K1b step 4 and K5 stands on this page.
 */
import { useId, useMemo, type ReactNode } from 'react';
import './page.css';
import { useI18n } from '../../i18n';
import { HorizonSea } from '../../sea/HorizonSea';
import { seaInputs, UNKNOWN_SEA } from '../../sea/forecast';
import { isDay } from '../../sea/sky';
import { positionLabel, useSeaHere, type SeaPlace } from '../../sea/useSeaHere';
import { FRAME_COPY } from '../../components/frame/frameCopy';
import type { WorkPageId } from '../../domain/navigation/workPage';
import { PAGE_COPY } from './pageCopy';
import { useHorizonWords } from './words';

export function HorizonPage({ testId, screen, title, lead, place, onBack, children }: {
  readonly testId: string;
  readonly screen: WorkPageId;
  /** The question the screen answers, or the answer once there is one. */
  readonly title: string;
  readonly lead: ReactNode;
  /** Whose sea is shown; without one it is the roughest sea of the hour. */
  readonly place: SeaPlace | null;
  readonly onBack: () => void;
  readonly children: ReactNode;
}) {
  const { locale } = useI18n();
  const copy = useHorizonWords('page', PAGE_COPY);
  const here = useSeaHere(place);
  const heading = useId();
  const { waveM, atMs } = here;
  const [lat, lon] = [here.place?.lat, here.place?.lon];
  const forecast = useMemo(
    () => ({ ...UNKNOWN_SEA, waveM, place: lat === undefined || lon === undefined ? null : { lat, lon }, timeMs: atMs }),
    [waveM, lat, lon, atMs],
  );
  // The words in the sky take their colour from the same sun the sea is lit by.
  const day = useMemo(() => isDay(seaInputs(forecast).sky.sun), [forecast]);
  const where = here.name ?? (here.place ? positionLabel(here.place.lat, here.place.lon) : null);

  return (
    <main className="hp-root" data-testid={testId} aria-labelledby={heading}>
      <div className="hp-stage" data-day={day || undefined}>
        <HorizonSea forecast={forecast} horizon={0.5} words={0.44} />
        <div className="hp-sky">
          <p>
            <button type="button" className="hp-word" data-testid="work-page-back" onClick={onBack}>{copy.back}</button>
            <span>{(FRAME_COPY[locale] ?? FRAME_COPY.en).screens[screen][0]}</span>
          </p>
          <h1 id={heading} data-testid="work-page-title" aria-live="polite">{title}</h1>
        </div>
        <div className="hp-water">
          <div className="hp-lead">{lead}</div>
          {where && waveM !== null && (
            <small data-testid="work-page-sea">
              {copy.sea(where, waveM.toLocaleString(copy.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }), here.roughest, here.source)}
            </small>
          )}
        </div>
      </div>
      <div className="hp-body">{children}</div>
    </main>
  );
}

export function PageSection({ title, note, testId, children }: { readonly title: string; readonly note?: ReactNode; readonly testId?: string; readonly children: ReactNode }) {
  const heading = useId();
  return (
    <section className="hp-section" data-testid={testId} aria-labelledby={heading}>
      <div>
        <h2 id={heading}>{title}</h2>
        {note && <p>{note}</p>}
      </div>
      <div>{children}</div>
    </section>
  );
}

/** A named place to type or choose; the name stands above it. */
export const PageField = ({ name, error, children }: { readonly name: string; readonly error?: string | null; readonly children: ReactNode }) => (
  <label className="hp-field">
    <span>{name}</span>
    {children}
    {error && <small role="alert">{error}</small>}
  </label>
);

export interface PageRow {
  readonly name: string;
  readonly value: ReactNode;
  readonly note?: string | null;
}

export const PageRows = ({ rows }: { readonly rows: readonly PageRow[] }) => (
  <dl className="hp-rows">
    {rows.map(({ name, value, note }) => (
      <div key={name}>
        <dt>{name}{note && <small>{note}</small>}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
);
