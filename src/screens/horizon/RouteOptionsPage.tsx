/** The ways between two ports, their rule check, and what a closed strait would cost (K5.14). */
import type { Passage } from 'searoute-ts';
import { FUELS, NUMBER_INPUTS, useClosureScenario } from '../../components/routing/useClosureScenario';
import { checkWords, useRouteAlternatives, type RouteAlternativesPanelProps } from '../../components/routing/useRouteAlternatives';
import type { MarineFuel } from '../../domain/regulations/cii-trajectory-2035';
import { SUEZ_TWO_WEEKS_PRESET, type ScenarioOption } from '../../domain/scenario/closureScenario';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import { HorizonPage, PageField, PageRows, PageSection } from './HorizonPage';
import { PAGE_COPY } from './pageCopy';
import { StepsPicture } from './Picture';
import { VOYAGE_TOOL_COPY } from './voyageToolCopy';
import { useHorizonWords } from './words';

export function RouteOptionsPage({ place, onBack, onChooseRoute, showAlternatives, showScenario, ...voyage }: RouteAlternativesPanelProps & {
  readonly place: SeaPlace | null;
  readonly onBack: () => void;
  readonly onChooseRoute: () => void;
  readonly showAlternatives: boolean;
  readonly showScenario: boolean;
}) {
  const { intlLocale } = useI18n();
  const page = useHorizonWords('page', PAGE_COPY);
  const say = useHorizonWords('voyageTool', VOYAGE_TOOL_COPY).ways;
  const { copy, alternatives, failed, speed, setSpeed, wave, setWave, waveMeters, checks } = useRouteAlternatives(voyage);
  const n = (value: number, digits = 1) => value.toLocaleString(intlLocale, { maximumFractionDigits: digits });
  const chosen = Boolean(voyage.origin && voyage.destination);
  const [main, ...others] = alternatives ?? [];
  const around = others.length > 0 ? others.reduce((a, b) => (b.extraNmVsPrimary < a.extraNmVsPrimary ? b : a)) : null;
  const nameOf = (p: Passage) => copy.passageNames[p] ?? p;
  const titleOf = (p: Passage | null | undefined) => (p ? `${copy.avoidTitlePrefix} ${nameOf(p)}` : copy.primaryTitle);

  return (
    <HorizonPage
      testId="route-options-page"
      screen="route_alternatives"
      title={!chosen ? page.route.title : failed ? copy.routesFailed : !main ? copy.loadingRoutes : say.shortest(n(main.distanceNm, 0))}
      lead={
        !chosen ? (
          <>
            <p>{page.route.lead}</p>
            <button type="button" className="hp-act" data-testid="route-options-choose" onClick={onChooseRoute}>{page.route.choose}</button>
          </>
        ) : (
          main && <p data-testid="route-options-lead">{around?.avoidedPassage ? say.around(nameOf(around.avoidedPassage), n(around.extraNmVsPrimary, 0)) : copy.onlyRouteNote}</p>
        )
      }
      place={place}
      onBack={onBack}
    >
      {chosen && showAlternatives && (
        <PageSection title={copy.drawerTitle} note={`${voyage.origin!.name} – ${voyage.destination!.name}. ${copy.drawerSubtitle}`}>
          <div className="hp-form">
            <PageField name={`${copy.speedLabel} (knot)`}><input inputMode="decimal" data-testid="route-alternatives-speed" value={speed} onChange={(e) => setSpeed(e.target.value)} /></PageField>
            <PageField name={copy.waveLabel}><input inputMode="decimal" data-testid="route-alternatives-wave" value={wave} onChange={(e) => setWave(e.target.value)} /></PageField>
          </div>
          {waveMeters === null && <p>{copy.waveHint}</p>}
          {alternatives && (
            <>
              <StepsPicture
                label={say.picture}
                steps={alternatives.map((a) => ({
                  id: a.id, name: titleOf(a.avoidedPassage), from: 0, to: a.distanceNm, whole: !a.avoidedPassage,
                  said: a.hoursAtUserSpeed === null ? `${n(a.distanceNm)} ${copy.nm}` : say.length(n(a.distanceNm), n(a.hoursAtUserSpeed)),
                }))}
              />
              <ol className="hp-list">
                {alternatives.map((a) => {
                  const check = checkWords(checks[a.id], copy);
                  return (
                    <li key={a.id} data-testid={`route-alternative-${a.id}`} data-urgent={check.tone === 'halt' || undefined}>
                      <h3>{titleOf(a.avoidedPassage)}</h3>
                      <PageRows
                        rows={[
                          { name: copy.distanceLabel, value: `${n(a.distanceNm)} ${copy.nm}` },
                          { name: copy.timeLabel, value: a.hoursAtUserSpeed === null ? say.none : `${n(a.hoursAtUserSpeed)} ${copy.hours}` },
                          ...(a.avoidedPassage ? [{ name: copy.extraLabel, value: `+${n(a.extraNmVsPrimary)} ${copy.nm}` }] : []),
                          { name: copy.passagesLabel, value: a.route.chokepointsTransited.join(', ') || copy.noPassages },
                          { name: copy.checkHeading, note: check.detail || null, value: <span data-testid={`route-alternative-check-${a.id}`} className={check.tone === 'halt' || check.tone === 'advisory' ? 'hp-late' : undefined}>{check.text}</span> },
                        ]}
                      />
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </PageSection>
      )}
      {chosen && showScenario && <Closure {...voyage} />}
    </HorizonPage>
  );
}

function Closure(voyage: RouteAlternativesPanelProps) {
  const { intlLocale } = useI18n();
  const { copy, passageNames, values, setValue, fuel, setFuel, primary, primaryFailed, passage, setPassage, usedPassages, rerouteReady, result, closeSuez } = useClosureScenario(voyage);
  const n = (value: number, digits = 1) => value.toLocaleString(intlLocale, { maximumFractionDigits: digits });
  const with_ = (value: number | null, unit: string, digits = 1) => (value === null ? '—' : `${n(value, digits)} ${unit}`);
  const options = result ? [result.normal, result.wait, result.reroute].filter((o): o is ScenarioOption => o !== null) : [];
  const timed = options.filter((o) => o.totalDays !== null);
  return (
    <PageSection title={copy.sectionTitle} note={copy.sectionSubtitle} testId="closure-scenario">
      {primaryFailed ? <p role="alert">{copy.routeFailed}</p> : !primary ? <p>{copy.computing}</p> : usedPassages.length === 0 ? <p data-testid="closure-scenario-no-passage">{copy.noPassageOnRoute}</p> : (
        <>
          {usedPassages.includes(SUEZ_TWO_WEEKS_PRESET.closedPassage) && <button type="button" className="hp-word" data-testid="closure-scenario-preset-suez" onClick={closeSuez}>{copy.presetSuez}</button>}
          <div className="hp-form" role="group" aria-label={copy.assumptionsHeading}>
            <PageField name={copy.passageLabel}>
              <select data-testid="closure-scenario-passage" value={passage ?? ''} onChange={(e) => setPassage(e.target.value as Passage)}>
                {usedPassages.map((p) => <option key={p} value={p}>{passageNames[p] ?? p}</option>)}
              </select>
            </PageField>
            {NUMBER_INPUTS.map((key) => (
              <PageField key={key} name={copy.inputNames[key]}><input inputMode="decimal" data-testid={`closure-scenario-input-${key}`} value={values[key]} onChange={(e) => setValue(key, e.target.value)} /></PageField>
            ))}
            <PageField name={copy.inputNames.fuel}>
              <select data-testid="closure-scenario-input-fuel" value={fuel} onChange={(e) => setFuel(e.target.value as MarineFuel | '')}>
                <option value="">{copy.fuelNone}</option>
                {FUELS.map((f) => <option key={f} value={f}>{copy.fuelNames[f]}</option>)}
              </select>
            </PageField>
          </div>
          {!rerouteReady && <p>{copy.computing}</p>}
          {result?.better && (
            <p data-testid="closure-scenario-better">
              {result.better.by === 'cost' ? copy.betterCost(copy.optionTitles[result.better.id], n(result.better.marginUsd ?? 0, 0)) : copy.betterTime(copy.optionTitles[result.better.id], n(result.better.marginDays ?? 0))}
            </p>
          )}
          {timed.length > 1 && (
            <StepsPicture
              label={copy.totalDays}
              steps={timed.map((o) => ({ id: o.id, name: copy.optionTitles[o.id], from: 0, to: o.totalDays!, whole: o.id === result?.better?.id, said: with_(o.totalDays, copy.days) }))}
            />
          )}
          <ol className="hp-list">
            {options.map((o) => (
              <li key={o.id} data-testid={`closure-scenario-option-${o.id}`}>
                <h3>{copy.optionTitles[o.id]}</h3>
                <PageRows
                  rows={[
                    { name: copy.distance, value: `${n(o.distanceNm)} ${copy.nm}` },
                    { name: copy.seaDays, value: with_(o.seaDays, copy.days) },
                    ...(o.waitDays > 0 ? [{ name: copy.waitDays, value: with_(o.waitDays, copy.days) }] : []),
                    { name: copy.totalDays, value: with_(o.totalDays, copy.days) },
                    ...(o.id === 'normal' ? [] : [{ name: copy.delay, value: o.delayDaysVsNormal === null ? '—' : `+${n(o.delayDaysVsNormal)} ${copy.days}` }]),
                    { name: copy.fuelTons, value: with_(o.fuelTons, copy.tons) },
                    { name: copy.fuelCost, value: with_(o.fuelCostUsd, 'USD', 0) },
                    { name: copy.runningCost, value: with_(o.runningCostUsd, 'USD', 0) },
                    { name: copy.toll, value: with_(o.tollUsd, 'USD', 0) },
                    { name: copy.totalCost, value: with_(o.totalCostUsd, 'USD', 0), note: o.missing.length > 0 ? `${copy.waitsFor}: ${o.missing.map((k) => copy.inputNames[k]).join(', ')}` : null },
                    { name: copy.co2, value: with_(o.co2Tons, copy.tons) },
                  ]}
                />
              </li>
            ))}
          </ol>
          {result && !result.reroute && <p data-testid="closure-scenario-no-reroute">{copy.noReroute}</p>}
          <p>{`${copy.sourcesNote} ${copy.co2Source}`}</p>
        </>
      )}
    </PageSection>
  );
}
