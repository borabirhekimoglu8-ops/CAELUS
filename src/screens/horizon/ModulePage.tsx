/**
 * A work module as a page of the horizon design (K5). Its screens keep every function they have in
 * the old drawer; what the open one finds out stands in the sky, and page and module styles do the rest.
 */
import { useState, type ReactNode } from 'react';
import './module.css';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import { useBaseCaelus } from '../../platform/CaelusContext';
import type { ModulePageId } from '../../domain/navigation/workPage';
import { isOptimizationUnconfigured } from '../../core/deterministicQuadEngine';
import type { ShipFigures } from '../../domain/fleet/ownShipFigures';
import { FindingContext, type Finding } from '../finding';
import type { ModuleId } from '../../platform/types';
import { LegacyRenderContext } from '../legacyContext';
import { useModuleScreen } from '../useModuleScreen';
import { HorizonPage } from './HorizonPage';
import { MODULE_SCREENS_COPY, type ModuleScreenKey } from './moduleCopy';
import { PAGE_COPY } from './pageCopy';
import { ShipFiguresForm } from './ShipFiguresForm';
import { useHorizonWords } from './words';

export function ModulePage({ id, place, onChooseRoute, onChooseShip, onShipFigures, renderMain, onBack }: {
  readonly id: ModulePageId;
  readonly place: SeaPlace | null;
  readonly onChooseRoute: () => void;
  readonly onChooseShip: () => void;
  readonly onShipFigures: (imo: string, figures: ShipFigures) => void;
  /** The module's first screen, where the app itself holds what it needs. */
  readonly renderMain?: (id: ModuleId) => ReactNode;
  readonly onBack: () => void;
}) {
  const { intlLocale } = useI18n();
  const copy = useHorizonWords('page', PAGE_COPY);
  const moduleCopy = useHorizonWords('modules', MODULE_SCREENS_COPY);
  const screenCopy = (screenId: string | undefined) =>
    screenId && Object.hasOwn(moduleCopy.tabs, screenId) ? moduleCopy.tabs[screenId as ModuleScreenKey] : null;
  const { module, screen, select } = useModuleScreen(id);
  const [finding, setFinding] = useState<Finding | null>(null);
  const { route, vessel, evalBundle } = useBaseCaelus();
  const missing = screen?.needsShip && !vessel ? 'ship' : screen?.needsRoute && !(route && evalBundle) ? 'route' : null;
  // The figures of a voyage are zeros until the calculation answers; nothing is said from those.
  const voyage = screen?.needsShip && screen.needsRoute && !missing ? evalBundle?.optimization : undefined;
  const working = voyage?.solverStatus === 'PENDING';
  const bare = Boolean(voyage && !working && isOptimizationUnconfigured(voyage));
  const [rewriting, setRewriting] = useState(false);
  const Body = missing || working || bare ? null : screen?.component;
  const n = (value: number) => value.toLocaleString(intlLocale, { maximumFractionDigits: 1 });

  return (
    <HorizonPage
      testId="module-page"
      screen={id}
      title={missing ? copy[missing].title : bare ? copy.figures.title : working ? copy.loading : (finding?.title ?? screenCopy(screen?.id)?.[0] ?? screen?.titleTr ?? copy.loading)}
      lead={
        missing ? (
          <>
            <p data-testid="module-lead">{copy[missing].lead}</p>
            <button type="button" className="hp-act" data-testid={`module-choose-${missing}`} onClick={missing === 'ship' ? onChooseShip : onChooseRoute}>{copy[missing].choose}</button>
          </>
        ) : bare ? (
          <p data-testid="module-lead">{copy.figures.lead}</p>
        ) : (
          finding && <p data-testid="module-lead">{finding.lead}</p>
        )
      }
      place={place}
      onBack={onBack}
    >
      {module && module.screens.length > 1 && (
        <div className="hp-tabs" role="tablist" aria-label={module.titleTr}>
          {module.screens.map((s) => (
            <button key={s.id} type="button" role="tab" data-testid={`screen-tab-${s.id}`} aria-selected={s.id === screen?.id} onClick={() => select(s.id)}>
              {screenCopy(s.id)?.[1] ?? s.tabLabelTr}
            </button>
          ))}
        </div>
      )}
      <FindingContext.Provider value={setFinding}>
        <div className="hp-module" data-testid="module-body" data-module={id} data-screen={screen?.id} role={module && module.screens.length > 1 ? 'tabpanel' : undefined} aria-label={screenCopy(screen?.id)?.[0] ?? screen?.titleTr}>
          {Body && (
            <LegacyRenderContext.Provider value={renderMain ?? (() => null)}>
              <Body />
            </LegacyRenderContext.Provider>
          )}
          {vessel && voyage && !working && (
            <section className="hp-ship-figures">
              {!bare && (
                <p>
                  {copy.figures.yours(n(vessel.serviceSpeedKnots), n(vessel.paxCapacity), n(vessel.fuelBurnKgPerHourAtService))}{' '}
                  <button type="button" className="hp-word" data-testid="ship-figures-change" aria-expanded={rewriting} onClick={() => setRewriting(!rewriting)}>{copy.figures.change}</button>
                </p>
              )}
              {(bare || rewriting) && (
                <ShipFiguresForm
                  key={vessel.imo}
                  ship={vessel}
                  onSave={(figures) => {
                    onShipFigures(vessel.imo, figures);
                    setRewriting(false);
                  }}
                />
              )}
            </section>
          )}
        </div>
      </FindingContext.Provider>
    </HorizonPage>
  );
}
