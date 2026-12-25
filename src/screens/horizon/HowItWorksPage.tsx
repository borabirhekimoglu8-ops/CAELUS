/** K5.31 · How It Works: four-step workflow, methodology & honest capability boundaries. */
import type { WorkScreenId } from '../../domain/navigation/workScreens';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import { HorizonPage, PageRows, PageSection } from './HorizonPage';
import { HOW_IT_WORKS_COPY } from './howItWorksCopy';

export function HowItWorksPage({ place, onOpen, onBack }: {
  readonly place: SeaPlace | null;
  readonly onOpen: (screen: WorkScreenId) => void;
  readonly onBack: () => void;
}) {
  const { locale } = useI18n();
  const copy = HOW_IT_WORKS_COPY[locale] ?? HOW_IT_WORKS_COPY.en;

  return (
    <HorizonPage
      testId="how-it-works-page"
      screen="how_it_works"
      title={copy.title}
      place={place}
      onBack={onBack}
      lead={
        <>
          <p>{copy.lead}</p>
          <button
            type="button"
            className="hp-act"
            data-testid="how-it-works-start-voyage"
            onClick={() => onOpen('voyage_start')}
          >
            {copy.startVoyage}
          </button>
        </>
      }
    >
      <PageSection title={copy.stepsHeading} note={copy.stepsNote} testId="how-it-works-steps">
        <ol className="hp-list">
          {copy.steps.map((step) => (
            <li key={step.title}>
              <strong>{step.title}</strong>
              <p style={{ margin: '6px 0 0' }}>{step.body}</p>
            </li>
          ))}
        </ol>
      </PageSection>

      <PageSection title={copy.formulasHeading} note={copy.formulasNote} testId="how-it-works-formulas">
        <PageRows
          rows={copy.formulas.map((f) => ({
            name: f.name,
            value: f.detail,
          }))}
        />
      </PageSection>

      <PageSection title={copy.honestHeading} testId="how-it-works-honest">
        <p>{copy.honestBody}</p>
        <div className="hp-row">
          <button type="button" className="hp-word" data-testid="how-it-works-open-data-status" onClick={() => onOpen('data_status')}>
            {copy.openDataStatus}
          </button>
          <button type="button" className="hp-word" data-testid="how-it-works-open-verification" onClick={() => onOpen('verification')}>
            {copy.openVerification}
          </button>
        </div>
      </PageSection>
    </HorizonPage>
  );
}
