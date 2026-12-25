/** K5.30 · 3-Minute Guided Demo page: full 9-chapter agenda and live tour controls. */
import {
  CINEMATIC_DEMO_CHAPTERS,
  TOTAL_GUIDED_DEMO_DURATION_SEC,
  formatDemoTimer,
  getDemoChapterAtSecond,
} from '../../automation/GuidedCinematicDemo';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import { DEMO_COPY } from './demoCopy';
import { HorizonPage, PageSection } from './HorizonPage';
import { useHorizonWords } from './words';

export function DemoPage({
  place,
  active,
  paused,
  elapsedSec,
  onStart,
  onStartAt,
  onTogglePause,
  onStop,
  onBack,
}: {
  readonly place: SeaPlace | null;
  readonly active: boolean;
  readonly paused: boolean;
  readonly elapsedSec: number;
  readonly onStart: () => void;
  readonly onStartAt: (startSec: number) => void;
  readonly onTogglePause: () => void;
  readonly onStop: () => void;
  readonly onBack: () => void;
}) {
  const { locale } = useI18n();
  const copy = useHorizonWords('demo', DEMO_COPY);
  const current = getDemoChapterAtSecond(elapsedSec);

  return (
    <HorizonPage
      testId="demo-page"
      screen="guided_demo"
      title={active ? copy.titleRunning(current.index + 1, CINEMATIC_DEMO_CHAPTERS.length) : copy.titleIdle}
      place={place}
      onBack={onBack}
      lead={
        <>
          <p>{copy.lead}</p>
          <div className="hp-row">
            {!active ? (
              <button
                type="button"
                className="hp-act"
                data-testid="demo-start-btn"
                onClick={onStart}
              >
                {copy.start}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="hp-act"
                  data-testid="demo-pause-btn"
                  onClick={onTogglePause}
                >
                  {paused ? copy.resume : copy.pause}
                </button>
                <button
                  type="button"
                  className="hp-word"
                  data-testid="demo-stop-btn"
                  onClick={onStop}
                >
                  {copy.stop}
                </button>
                <small>{`${formatDemoTimer(elapsedSec)} / ${formatDemoTimer(TOTAL_GUIDED_DEMO_DURATION_SEC)}`}</small>
              </>
            )}
          </div>
        </>
      }
    >
      <PageSection title={copy.chaptersHeading} note={copy.chaptersNote} testId="demo-chapters-section">
        <ol className="hp-list">
          {CINEMATIC_DEMO_CHAPTERS.map((ch) => {
            const isCurrent = active && current.id === ch.id;
            return (
              <li
                key={ch.id}
                data-testid={`demo-chapter-${ch.id}`}
                aria-current={isCurrent ? 'step' : undefined}
              >
                <div className="hp-row" style={{ justifyContent: 'space-between' }}>
                  <strong>{ch.titleByLocale[locale] ?? ch.titleByLocale.en}</strong>
                  <small>{`${formatDemoTimer(ch.startSec)} · ${copy.durationLabel(ch.durationSec)}`}</small>
                </div>
                <p style={{ margin: '6px 0 8px' }}>{ch.narrationByLocale[locale] ?? ch.narrationByLocale.en}</p>
                <button
                  type="button"
                  className="hp-word"
                  data-testid={`demo-jump-${ch.id}`}
                  onClick={() => onStartAt(ch.startSec)}
                >
                  {copy.jumpTo}
                </button>
              </li>
            );
          })}
        </ol>
      </PageSection>

      <PageSection title={copy.honestyHeading} testId="demo-honesty-section">
        <p>{copy.honestyBody}</p>
      </PageSection>
    </HorizonPage>
  );
}
