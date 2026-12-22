import React, { useId, useMemo, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  FUEL_EMISSIONS_FUELS,
  FUEL_EMISSIONS_SHIP_TYPES,
  FUEL_EMISSIONS_SOURCES,
  computeFuelEmissions,
} from '../../domain/emissions/fuelEmissions';
import { FUEL_EMISSIONS_COPY } from '../../domain/emissions/fuelEmissionsCopy';
import { FUEL_CF, referenceLineParams, type CiiShipType, type MarineFuel } from '../../domain/regulations/cii-trajectory-2035';

export interface FuelEmissionsRowDraft {
  readonly fuel: MarineFuel;
  readonly tonnes: string;
}

export interface FuelEmissionsPanelProps {
  readonly initialYear?: number;
  readonly initialDistanceNm?: string;
  readonly initialShipType?: CiiShipType | '';
  readonly initialCapacity?: string;
  readonly initialRows?: readonly FuelEmissionsRowDraft[];
}

interface RowState extends FuelEmissionsRowDraft {
  readonly key: number;
}

function parseNumber(raw: string): number | null {
  const normalized = raw.replace(/\s/g, '').replace(',', '.');
  if (!normalized) return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

const fieldStyle: React.CSSProperties = {
  height: '32px',
  padding: '0 8px',
  fontSize: '12.5px',
  background: 'var(--caelus-surface, #06111F)',
  color: 'var(--caelus-ink-primary, #E6EEF7)',
  border: '1px solid var(--caelus-border-subtle, #16304D)',
  borderRadius: '0px',
};

const labelStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
  fontSize: '11.5px',
  color: 'var(--caelus-ink-muted, #9EB3CA)',
};

const cellStyle: React.CSSProperties = {
  padding: '6px 8px',
  borderBottom: '1px solid var(--caelus-border-subtle, #16304D)',
  fontSize: '12.5px',
  textAlign: 'left',
};

const numberFormatter = (locale: string, digits: number) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: digits, minimumFractionDigits: 0 });

/** Prompt 27 (Part A.6): the form and the result, without the drawer frame (used by Storybook). */
export const FuelEmissionsPanel: React.FC<FuelEmissionsPanelProps> = ({
  initialYear,
  initialDistanceNm = '',
  initialShipType = '',
  initialCapacity = '',
  initialRows,
}) => {
  const { locale } = useI18n();
  const copy = FUEL_EMISSIONS_COPY[locale] ?? FUEL_EMISSIONS_COPY.en;
  const idBase = useId();
  const [year, setYear] = useState<string>(String(initialYear ?? new Date().getUTCFullYear()));
  const [distance, setDistance] = useState<string>(initialDistanceNm);
  const [shipType, setShipType] = useState<CiiShipType | ''>(initialShipType);
  const [capacity, setCapacity] = useState<string>(initialCapacity);
  const [rows, setRows] = useState<RowState[]>(() =>
    (initialRows && initialRows.length > 0 ? initialRows : [{ fuel: 'HFO' as MarineFuel, tonnes: '' }]).map((r, i) => ({
      fuel: r.fuel,
      tonnes: r.tonnes,
      key: i,
    }))
  );
  const [nextKey, setNextKey] = useState<number>(() => (initialRows?.length ?? 1) + 1);

  const parsedYear = parseNumber(year);
  const result = useMemo(
    () =>
      computeFuelEmissions({
        entries: rows.map((r) => ({ fuel: r.fuel, tonnes: parseNumber(r.tonnes) ?? 0 })),
        distanceNm: parseNumber(distance),
        shipType: shipType || null,
        capacity: parseNumber(capacity),
        year: parsedYear !== null && Number.isInteger(parsedYear) ? parsedYear : new Date().getUTCFullYear(),
      }),
    [rows, distance, shipType, capacity, parsedYear]
  );

  const fmt3 = numberFormatter(locale, 3);
  const fmt1 = numberFormatter(locale, 1);
  const capacityHint = shipType
    ? referenceLineParams(shipType, parseNumber(capacity) ?? 0).capacityMetric === 'GT'
      ? copy.capacityHintGt
      : copy.capacityHintDwt
    : `${copy.capacityHintDwt} / ${copy.capacityHintGt}`;

  const missingNames = result?.missingForCii.map((m) =>
    m === 'distance' ? copy.missingDistance : m === 'shipType' ? copy.missingShipType : copy.missingCapacity
  );

  return (
    <div data-testid="fuel-emissions-panel" style={{ display: 'flex', flexDirection: 'column', gap: '16px', color: 'var(--caelus-ink-primary, #E6EEF7)' }}>
      <section aria-labelledby={`${idBase}-period`}>
        <h3 id={`${idBase}-period`} style={{ margin: '0 0 8px', fontSize: '12px', letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
          {copy.periodHeading}
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
          <label style={labelStyle}>
            {copy.yearLabel}
            <input data-testid="fuel-emissions-year" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} style={fieldStyle} />
          </label>
          <label style={labelStyle}>
            {copy.distanceLabel}
            <input data-testid="fuel-emissions-distance" inputMode="decimal" value={distance} onChange={(e) => setDistance(e.target.value)} style={fieldStyle} />
          </label>
          <label style={labelStyle}>
            {copy.shipTypeLabel}
            <select
              data-testid="fuel-emissions-ship-type"
              value={shipType}
              onChange={(e) => setShipType(e.target.value as CiiShipType | '')}
              style={fieldStyle}
            >
              <option value="">{copy.shipTypePlaceholder}</option>
              {FUEL_EMISSIONS_SHIP_TYPES.map((t) => (
                <option key={t} value={t}>
                  {copy.shipTypeNames[t]}
                </option>
              ))}
            </select>
          </label>
          <label style={labelStyle}>
            {`${copy.capacityLabel} (${capacityHint})`}
            <input data-testid="fuel-emissions-capacity" inputMode="decimal" value={capacity} onChange={(e) => setCapacity(e.target.value)} style={fieldStyle} />
          </label>
        </div>
      </section>

      <section aria-labelledby={`${idBase}-fuel`}>
        <h3 id={`${idBase}-fuel`} style={{ margin: '0 0 8px', fontSize: '12px', letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
          {copy.fuelHeading}
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {rows.map((row, idx) => (
            <div key={row.key} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <select
                aria-label={copy.fuelColumn}
                data-testid={`fuel-emissions-fuel-${idx}`}
                value={row.fuel}
                onChange={(e) =>
                  setRows((prev) => prev.map((r) => (r.key === row.key ? { ...r, fuel: e.target.value as MarineFuel } : r)))
                }
                style={{ ...fieldStyle, flex: '1 1 auto' }}
              >
                {FUEL_EMISSIONS_FUELS.map((f) => (
                  <option key={f} value={f}>
                    {copy.fuelNames[f]}
                  </option>
                ))}
              </select>
              <input
                aria-label={copy.tonnesColumn}
                data-testid={`fuel-emissions-tonnes-${idx}`}
                inputMode="decimal"
                value={row.tonnes}
                onChange={(e) => setRows((prev) => prev.map((r) => (r.key === row.key ? { ...r, tonnes: e.target.value } : r)))}
                style={{ ...fieldStyle, width: '120px' }}
              />
              <button
                type="button"
                className="caelus-btn-ghost"
                aria-label={copy.removeFuelAria}
                disabled={rows.length <= 1}
                onClick={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
                style={{ width: '32px', height: '32px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '0px' }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="caelus-btn-ghost"
            data-testid="fuel-emissions-add"
            onClick={() => {
              setRows((prev) => [...prev, { key: nextKey, fuel: 'MDO_MGO', tonnes: '' }]);
              setNextKey((k) => k + 1);
            }}
            style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: '5px', height: '30px', padding: '0 10px', fontSize: '12px', borderRadius: '0px' }}
          >
            <Plus size={13} />
            {copy.addFuelLabel}
          </button>
        </div>
      </section>

      <section aria-labelledby={`${idBase}-result`} aria-live="polite">
        <h3 id={`${idBase}-result`} style={{ margin: '0 0 8px', fontSize: '12px', letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
          {copy.resultHeading}
        </h3>
        {!result ? (
          <p data-testid="fuel-emissions-empty" style={{ margin: 0, fontSize: '12.5px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}>
            {copy.emptyHint}
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }} data-testid="fuel-emissions-lines">
              <thead>
                <tr>
                  <th style={cellStyle}>{copy.fuelColumn}</th>
                  <th style={cellStyle}>{copy.tonnesColumn}</th>
                  <th style={cellStyle}>{copy.cfColumn}</th>
                  <th style={cellStyle}>{copy.co2Column}</th>
                </tr>
              </thead>
              <tbody>
                {result.lines.map((line) => (
                  <tr key={line.fuel}>
                    <td style={cellStyle}>{copy.fuelNames[line.fuel]}</td>
                    <td style={cellStyle}>{fmt3.format(line.tonnes)}</td>
                    <td style={cellStyle}>{fmt3.format(FUEL_CF[line.fuel])}</td>
                    <td style={cellStyle}>{fmt3.format(line.co2Tonnes)}</td>
                  </tr>
                ))}
                <tr>
                  <th style={cellStyle} scope="row">
                    {copy.totalFuel}
                  </th>
                  <td style={cellStyle} data-testid="fuel-emissions-total-fuel">
                    {fmt3.format(result.totalFuelTonnes)}
                  </td>
                  <th style={cellStyle} scope="row">
                    {copy.totalCo2}
                  </th>
                  <td style={{ ...cellStyle, fontWeight: 700 }} data-testid="fuel-emissions-total-co2">
                    {fmt3.format(result.totalCo2Tonnes)}
                  </td>
                </tr>
              </tbody>
            </table>

            <div data-testid="fuel-emissions-cii">
              <h4 style={{ margin: '0 0 6px', fontSize: '12px', color: 'var(--caelus-gold-text, #F5E7C6)' }}>{copy.ciiHeading}</h4>
              {result.cii ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px' }}>
                  <div>
                    {`${copy.ciiAttained}: ${fmt1.format(result.cii.attained)} · ${copy.ciiRequired}: ${fmt1.format(result.cii.required)} ${copy.ciiUnit}`}
                  </div>
                  <div data-testid="fuel-emissions-grade" style={{ fontWeight: 700 }}>
                    {`${copy.ciiGrade}: ${result.cii.grade}`}
                  </div>
                  <div style={{ color: 'var(--caelus-ink-muted, #9EB3CA)' }}>
                    {result.cii.zSource === 'extrapolated' ? copy.zExtrapolated : copy.zAdopted}
                  </div>
                  <div style={{ color: 'var(--caelus-ink-muted, #9EB3CA)' }}>{copy.noCorrectionNote}</div>
                </div>
              ) : (
                <p data-testid="fuel-emissions-cii-missing" style={{ margin: 0, fontSize: '12.5px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}>
                  {`${copy.ciiMissingPrefix} ${(missingNames ?? []).join(', ')}`}
                </p>
              )}
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby={`${idBase}-sources`}>
        <h3 id={`${idBase}-sources`} style={{ margin: '0 0 6px', fontSize: '11.5px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}>
          {copy.sourcesHeading}
        </h3>
        <ul data-testid="fuel-emissions-sources" style={{ margin: 0, paddingLeft: '18px', fontSize: '11.5px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}>
          {Object.values(FUEL_EMISSIONS_SOURCES).map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </section>
    </div>
  );
};

export interface FuelEmissionsDrawerProps {
  readonly onClose: () => void;
}

/** Prompt 27 (Part A.6): drawer opened from the top bar, behind the `fuel_emissions` flag. */
export const FuelEmissionsDrawer: React.FC<FuelEmissionsDrawerProps> = ({ onClose }) => {
  const { locale } = useI18n();
  const copy = FUEL_EMISSIONS_COPY[locale] ?? FUEL_EMISSIONS_COPY.en;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={copy.drawerTitle}
      data-testid="fuel-emissions-drawer"
      style={{ position: 'fixed', inset: 0, zIndex: 9600, background: 'rgba(2, 8, 16, 0.78)', display: 'flex', justifyContent: 'flex-end' }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(720px, 100vw)',
          height: '100%',
          background: 'var(--caelus-bg, #030A14)',
          borderLeft: '2px solid var(--caelus-gold, #C4A66F)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          borderRadius: '0px',
        }}
      >
        <header
          style={{
            padding: '14px 18px',
            background: 'var(--caelus-header-bg, #040B14)',
            borderBottom: '1px solid var(--caelus-border-subtle, #16304D)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
              {copy.drawerTitle}
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}>{copy.drawerSubtitle}</p>
          </div>
          <button
            type="button"
            className="caelus-btn-ghost"
            aria-label={copy.closeAria}
            data-testid="fuel-emissions-close"
            onClick={onClose}
            style={{ width: '32px', height: '32px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '0px' }}
          >
            <X size={16} />
          </button>
        </header>
        <div style={{ padding: '16px 18px', overflowY: 'auto', flex: '1 1 auto' }}>
          <FuelEmissionsPanel />
        </div>
      </div>
    </div>
  );
};
