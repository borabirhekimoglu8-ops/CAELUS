/** Fuel burned in a period, the carbon it left and the grade it earns (K5.13). */
import { useFuelEmissions } from '../../components/emissions/useFuelEmissions';
import { FUEL_EMISSIONS_FUELS, FUEL_EMISSIONS_SHIP_TYPES, FUEL_EMISSIONS_SOURCES } from '../../domain/emissions/fuelEmissions';
import type { CiiShipType, MarineFuel } from '../../domain/regulations/cii-trajectory-2035';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import { HorizonPage, PageField, PageRows, PageSection } from './HorizonPage';
import { VOYAGE_TOOL_COPY } from './voyageToolCopy';
import { useHorizonWords } from './words';

const GRADES = ['A', 'B', 'C', 'D', 'E'] as const;

export function FuelPage({ place, onBack }: { readonly place: SeaPlace | null; readonly onBack: () => void }) {
  const { intlLocale } = useI18n();
  const say = useHorizonWords('voyageTool', VOYAGE_TOOL_COPY).fuel;
  const { copy, year, setYear, distance, setDistance, shipType, setShipType, capacity, setCapacity, rows, writeRow, dropRow, addRow, result, capacityHint, missingNames } = useFuelEmissions();
  const n = (value: number, digits = 1) => value.toLocaleString(intlLocale, { maximumFractionDigits: digits });
  const cii = result?.cii ?? null;
  const carbon = result ? n(result.totalCo2Tonnes) : '';

  return (
    <HorizonPage
      testId="fuel-page"
      screen="fuel_emissions"
      title={!result ? say.ask : cii ? say.graded(carbon, cii.grade) : say.carbon(carbon)}
      lead={<p data-testid="fuel-lead">{!result ? say.lead : cii ? say.against(n(cii.attained, 2), n(cii.required, 2)) : say.needs((missingNames ?? []).join(', '))}</p>}
      place={place}
      onBack={onBack}
    >
      <PageSection title={copy.fuelHeading}>
        {rows.map((row, i) => (
          <div key={row.key} className="hp-form">
            <PageField name={copy.fuelColumn}>
              <select data-testid={`fuel-emissions-fuel-${i}`} value={row.fuel} onChange={(e) => writeRow(row.key, { fuel: e.target.value as MarineFuel })}>
                {FUEL_EMISSIONS_FUELS.map((f) => <option key={f} value={f}>{copy.fuelNames[f]}</option>)}
              </select>
            </PageField>
            <PageField name={copy.tonnesColumn}>
              <input inputMode="decimal" data-testid={`fuel-emissions-tonnes-${i}`} value={row.tonnes} onChange={(e) => writeRow(row.key, { tonnes: e.target.value })} />
            </PageField>
            {rows.length > 1 && <button type="button" className="hp-word" onClick={() => dropRow(row.key)}>{copy.removeFuelAria}</button>}
          </div>
        ))}
        <button type="button" className="hp-word" data-testid="fuel-emissions-add" onClick={addRow}>{copy.addFuelLabel}</button>
      </PageSection>
      <PageSection title={copy.periodHeading}>
        <div className="hp-form">
          <PageField name={copy.yearLabel}><input inputMode="numeric" data-testid="fuel-emissions-year" value={year} onChange={(e) => setYear(e.target.value)} /></PageField>
          <PageField name={copy.distanceLabel}><input inputMode="decimal" data-testid="fuel-emissions-distance" value={distance} onChange={(e) => setDistance(e.target.value)} /></PageField>
          <PageField name={copy.shipTypeLabel}>
            <select data-testid="fuel-emissions-ship-type" value={shipType} onChange={(e) => setShipType(e.target.value as CiiShipType | '')}>
              <option value="">{copy.shipTypePlaceholder}</option>
              {FUEL_EMISSIONS_SHIP_TYPES.map((t) => <option key={t} value={t}>{copy.shipTypeNames[t]}</option>)}
            </select>
          </PageField>
          <PageField name={`${copy.capacityLabel} (${capacityHint})`}><input inputMode="decimal" data-testid="fuel-emissions-capacity" value={capacity} onChange={(e) => setCapacity(e.target.value)} /></PageField>
        </div>
      </PageSection>
      {result && (
        <PageSection title={copy.resultHeading} testId="fuel-result" note={cii && `${cii.zSource === 'extrapolated' ? copy.zExtrapolated : copy.zAdopted} ${copy.noCorrectionNote}`}>
          {cii && (
            <ol className="hp-grades" aria-label={say.scale} data-testid="fuel-grades">
              {GRADES.map((g) => <li key={g} aria-current={g === cii.grade || undefined} data-low={g > 'C' || undefined}>{g}</li>)}
            </ol>
          )}
          <PageRows
            rows={[
              ...result.lines.map((l) => ({ name: copy.fuelNames[l.fuel], note: `${n(l.tonnes, 3)} t × ${n(l.cf, 3)}`, value: `${n(l.co2Tonnes, 3)} t CO₂` })),
              { name: copy.totalFuel, value: n(result.totalFuelTonnes, 3) },
              { name: copy.totalCo2, value: n(result.totalCo2Tonnes, 3) },
              ...(cii ? [{ name: copy.ciiAttained, note: copy.ciiUnit, value: n(cii.attained, 3) }, { name: copy.ciiRequired, note: copy.ciiUnit, value: n(cii.required, 3) }] : []),
            ]}
          />
        </PageSection>
      )}
      <PageSection title={copy.sourcesHeading}>
        <ul className="hp-list" data-testid="fuel-emissions-sources">
          {Object.values(FUEL_EMISSIONS_SOURCES).map((s) => <li key={s}>{s}</li>)}
        </ul>
      </PageSection>
    </HorizonPage>
  );
}
