/**
 * A work module as a page of the horizon design (K5). Its screens keep every function they have in
 * the old drawer; what the open one finds out stands in the sky, and page and module styles do the rest.
 */
import { useState } from 'react';
import './module.css';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import type { ModuleId } from '../../platform/types';
import type { WorkPageId } from '../../domain/navigation/workPage';
import { FindingContext, type Finding } from '../finding';
import { useModuleScreen } from '../useModuleScreen';
import { HorizonPage } from './HorizonPage';
import { PAGE_COPY } from './pageCopy';

export function ModulePage({ id, place, onBack }: {
  readonly id: WorkPageId & ModuleId;
  readonly place: SeaPlace | null;
  readonly onBack: () => void;
}) {
  const { locale } = useI18n();
  const copy = PAGE_COPY[locale] ?? PAGE_COPY.en;
  const { module, screen, select } = useModuleScreen(id);
  const [finding, setFinding] = useState<Finding | null>(null);
  const Body = screen?.component;

  return (
    <HorizonPage
      testId="module-page"
      screen={id}
      title={finding?.title ?? screen?.titleTr ?? copy.loading}
      lead={finding && <p data-testid="module-lead">{finding.lead}</p>}
      place={place}
      onBack={onBack}
    >
      {module && module.screens.length > 1 && (
        <div className="hp-tabs" role="tablist" aria-label={module.titleTr}>
          {module.screens.map((s) => (
            <button key={s.id} type="button" role="tab" data-testid={`screen-tab-${s.id}`} aria-selected={s.id === screen?.id} onClick={() => select(s.id)}>
              {s.tabLabelTr}
            </button>
          ))}
        </div>
      )}
      <FindingContext.Provider value={setFinding}>
        <div className="hp-module" data-testid="module-body" data-module={id} data-screen={screen?.id} role={module && module.screens.length > 1 ? 'tabpanel' : undefined} aria-label={screen?.titleTr}>
          {Body && <Body />}
        </div>
      </FindingContext.Provider>
    </HorizonPage>
  );
}
