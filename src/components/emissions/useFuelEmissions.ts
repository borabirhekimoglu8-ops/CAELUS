/** Fuel burned in one period, its carbon and its CII grade, for the old drawer and its page. */
import { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { computeFuelEmissions } from '../../domain/emissions/fuelEmissions';
import { FUEL_EMISSIONS_COPY } from '../../domain/emissions/fuelEmissionsCopy';
import { referenceLineParams, type CiiShipType, type MarineFuel } from '../../domain/regulations/cii-trajectory-2035';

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

export function useFuelEmissions({ initialYear, initialDistanceNm = '', initialShipType = '', initialCapacity = '', initialRows }: FuelEmissionsPanelProps = {}) {
  const { locale } = useI18n();
  const copy = FUEL_EMISSIONS_COPY[locale] ?? FUEL_EMISSIONS_COPY.en;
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

  const capacityHint = shipType
    ? referenceLineParams(shipType, parseNumber(capacity) ?? 0).capacityMetric === 'GT'
      ? copy.capacityHintGt
      : copy.capacityHintDwt
    : `${copy.capacityHintDwt} / ${copy.capacityHintGt}`;

  const missingNames = result?.missingForCii.map((m) =>
    m === 'distance' ? copy.missingDistance : m === 'shipType' ? copy.missingShipType : copy.missingCapacity
  );

  const writeRow = (key: number, part: Partial<FuelEmissionsRowDraft>) => setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...part } : r)));
  const dropRow = (key: number) => setRows((prev) => prev.filter((r) => r.key !== key));
  const addRow = () => {
    setRows((prev) => [...prev, { key: nextKey, fuel: 'MDO_MGO', tonnes: '' }]);
    setNextKey((k) => k + 1);
  };
  return { copy, year, setYear, distance, setDistance, shipType, setShipType, capacity, setCapacity, rows, writeRow, dropRow, addRow, result, capacityHint, missingNames };
}
