import React, { useMemo } from 'react';
import type { Passage } from 'searoute-ts';
import { useI18n } from '../../i18n';
import { SUEZ_TWO_WEEKS_PRESET, type ScenarioOption } from '../../domain/scenario/closureScenario';
import type { MarineFuel } from '../../domain/regulations/cii-trajectory-2035';
import { FUELS, NUMBER_INPUTS, useClosureScenario, type ClosureScenarioPanelProps, type ScenarioRouteComputer } from './useClosureScenario';

export type { ClosureScenarioPanelProps, ScenarioRouteComputer };

const fieldStyle: React.CSSProperties = {
  height: '32px',
  padding: '0 8px',
  fontSize: '12.5px',
  background: 'var(--caelus-surface, #06111F)',
  color: 'var(--caelus-ink-primary, #E6EEF7)',
  border: '1px solid var(--caelus-border-subtle, #16304D)',
  borderRadius: '0px',
  width: '100%',
  boxSizing: 'border-box',
};
const muted = 'var(--caelus-ink-muted, #9EB3CA)';

/** Prompt 27 (Part B.6 / 24.8): closure scenario for the chosen voyage, behind `scenario_simulator`. */
export const ClosureScenarioPanel: React.FC<ClosureScenarioPanelProps> = ({
  origin,
  destination,
  speedKnots,
  routeOptions,
  compute,
}) => {
  const { locale } = useI18n();
  const { copy, passageNames, values, setValue, fuel, setFuel, primary, primaryFailed, passage, setPassage, usedPassages, rerouteReady, result, closeSuez } = useClosureScenario({ origin, destination, speedKnots, routeOptions, compute });
  const fmt = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }), [locale]);
  const money = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }), [locale]);

  if (!origin || !destination) return null;

  const days = (n: number | null) => (n === null ? '—' : `${fmt.format(n)} ${copy.days}`);
  const usd = (n: number | null) => (n === null ? '—' : `${money.format(n)} USD`);

  const renderOption = (o: ScenarioOption) => (
    <li
      key={o.id}
      data-testid={`closure-scenario-option-${o.id}`}
      style={{ border: '1px solid var(--caelus-border-subtle, #16304D)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '12.5px' }}
    >
      <strong style={{ color: 'var(--caelus-gold-text, #F5E7C6)' }}>{copy.optionTitles[o.id]}</strong>
      <span>{`${copy.distance}: ${fmt.format(o.distanceNm)} ${copy.nm}`}</span>
      <span>{`${copy.seaDays}: ${days(o.seaDays)}`}</span>
      {o.waitDays > 0 && <span>{`${copy.waitDays}: ${days(o.waitDays)}`}</span>}
      <span>{`${copy.totalDays}: ${days(o.totalDays)}`}</span>
      {o.id !== 'normal' && (
        <span data-testid={`closure-scenario-delay-${o.id}`}>
          {`${copy.delay}: ${o.delayDaysVsNormal === null ? '—' : `+${fmt.format(o.delayDaysVsNormal)} ${copy.days}`}`}
        </span>
      )}
      <span>{`${copy.fuelTons}: ${o.fuelTons === null ? '—' : `${fmt.format(o.fuelTons)} ${copy.tons}`}`}</span>
      <span>{`${copy.fuelCost}: ${usd(o.fuelCostUsd)}`}</span>
      <span>{`${copy.runningCost}: ${usd(o.runningCostUsd)}`}</span>
      <span>{`${copy.toll}: ${usd(o.tollUsd)}`}</span>
      <span data-testid={`closure-scenario-total-${o.id}`} style={{ fontWeight: 700 }}>{`${copy.totalCost}: ${usd(o.totalCostUsd)}`}</span>
      <span>{`${copy.co2}: ${o.co2Tons === null ? '—' : `${fmt.format(o.co2Tons)} ${copy.tons}`}`}</span>
      {o.missing.length > 0 && (
        <span style={{ color: muted }}>{`${copy.waitsFor}: ${o.missing.map((k) => copy.inputNames[k]).join(', ')}`}</span>
      )}
    </li>
  );

  return (
    <section
      data-testid="closure-scenario-panel"
      aria-label={copy.sectionTitle}
      style={{ display: 'flex', flexDirection: 'column', gap: '12px', color: 'var(--caelus-ink-primary, #E6EEF7)', borderTop: '1px solid var(--caelus-border-subtle, #16304D)', paddingTop: '14px' }}
    >
      <div>
        <h3 style={{ margin: 0, fontSize: '13.5px', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
          {copy.sectionTitle}
        </h3>
        <p style={{ margin: '4px 0 0', fontSize: '12px', color: muted }}>{copy.sectionSubtitle}</p>
      </div>

      {primaryFailed && (
        <p role="alert" data-testid="closure-scenario-failed" style={{ margin: 0, fontSize: '12.5px', color: 'var(--caelus-status-advisory-fg, #FCD34D)' }}>
          {copy.routeFailed}
        </p>
      )}
      {!primaryFailed && !primary && (
        <p data-testid="closure-scenario-loading" style={{ margin: 0, fontSize: '12.5px', color: muted }}>
          {copy.computing}
        </p>
      )}
      {primary && usedPassages.length === 0 && (
        <p data-testid="closure-scenario-no-passage" style={{ margin: 0, fontSize: '12.5px', color: muted }}>
          {copy.noPassageOnRoute}
        </p>
      )}

      {primary && usedPassages.length > 0 && (
        <>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            {usedPassages.includes(SUEZ_TWO_WEEKS_PRESET.closedPassage) && (
              <button
                type="button"
                className="caelus-btn-ghost"
                data-testid="closure-scenario-preset-suez"
                onClick={closeSuez}
                style={{ height: '32px', padding: '0 12px', fontSize: '12.5px', borderRadius: '0px' }}
              >
                {copy.presetSuez}
              </button>
            )}
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: muted, minWidth: '180px' }}>
              {copy.passageLabel}
              <select
                data-testid="closure-scenario-passage"
                value={passage ?? ''}
                onChange={(e) => setPassage(e.target.value as Passage)}
                style={fieldStyle}
              >
                {usedPassages.map((p) => (
                  <option key={p} value={p}>
                    {passageNames[p] ?? p}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <fieldset style={{ border: '1px solid var(--caelus-border-subtle, #16304D)', margin: 0, padding: '10px 12px' }}>
            <legend style={{ fontSize: '12px', color: muted, padding: '0 4px' }}>{copy.assumptionsHeading}</legend>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '10px' }}>
              {NUMBER_INPUTS.map((key) => (
                <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: muted }}>
                  {copy.inputNames[key]}
                  <input
                    data-testid={`closure-scenario-input-${key}`}
                    inputMode="decimal"
                    value={values[key]}
                    onChange={(e) => setValue(key, e.target.value)}
                    style={fieldStyle}
                  />
                </label>
              ))}
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: muted }}>
                {copy.inputNames.fuel}
                <select data-testid="closure-scenario-input-fuel" value={fuel} onChange={(e) => setFuel(e.target.value as MarineFuel | '')} style={fieldStyle}>
                  <option value="">{copy.fuelNone}</option>
                  {FUELS.map((f) => (
                    <option key={f} value={f}>
                      {copy.fuelNames[f]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </fieldset>

          {!rerouteReady && (
            <p data-testid="closure-scenario-loading-reroute" style={{ margin: 0, fontSize: '12.5px', color: muted }}>
              {copy.computing}
            </p>
          )}
          {result && (
            <>
              <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '10px' }}>
                {renderOption(result.normal)}
                {result.wait && renderOption(result.wait)}
                {result.reroute && renderOption(result.reroute)}
              </ol>
              {!result.reroute && (
                <p data-testid="closure-scenario-no-reroute" style={{ margin: 0, fontSize: '12.5px', color: 'var(--caelus-status-advisory-fg, #FCD34D)' }}>
                  {copy.noReroute}
                </p>
              )}
              {result.better && (
                <p data-testid="closure-scenario-better" style={{ margin: 0, fontSize: '13px', fontWeight: 700 }}>
                  {result.better.by === 'cost'
                    ? copy.betterCost(copy.optionTitles[result.better.id], money.format(result.better.marginUsd ?? 0))
                    : copy.betterTime(copy.optionTitles[result.better.id], fmt.format(result.better.marginDays ?? 0))}
                </p>
              )}
            </>
          )}
          <p style={{ margin: 0, fontSize: '11.5px', color: muted }}>{`${copy.sourcesNote} ${copy.co2Source}`}</p>
        </>
      )}
    </section>
  );
};
