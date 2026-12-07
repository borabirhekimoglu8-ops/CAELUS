import React, { useEffect, useId, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence, Provenance } from '../../platform/types';
import {
  formatVesselMetric,
  searchVerifiedImoVessels,
  type VerifiedImoVessel,
} from '../../data/imoVesselsRegistry';
import { resolveOpsVessel } from '../../engines/operations/vessel';
import { VERIFIED_MARITIME_PORTS } from '../../data/portsRegistry';
import {
  DataTable,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
  SelectField,
  Segmented,
  fmtNum,
} from '../../ui/primitives';
import {
  FIT_THRESHOLDS,
  FIT_VERDICT_LABEL_TR,
  buildFitMatrix,
  defaultRequiredUkc,
  fitCounts,
  type FitRow,
  type FitVerdict,
} from '../../engines/classFleet/fit';
import { normalizeSearch } from '../../engines/classFleet/iacs';

type FilterId = 'all' | 'route' | FitVerdict;

const FILTER_OPTIONS: readonly { value: FilterId; labelTr: string }[] = [
  { value: 'all', labelTr: 'Tümü' },
  { value: 'route', labelTr: 'Rota' },
  { value: 'incompatible', labelTr: 'Uyumsuz' },
  { value: 'marginal', labelTr: 'Sınırda' },
  { value: 'ok', labelTr: 'Uyumlu' },
];

const TONE: Record<FitVerdict, 'ok' | 'warn' | 'risk'> = {
  ok: 'ok',
  marginal: 'warn',
  incompatible: 'risk',
  unverified: 'warn',
};

/** Gemi seçilmediğinde sıfır-sahtelik boş değerlendirme zarfı. */
const UNASSIGNED_VESSEL = resolveOpsVessel(null).vessel;

export function fitEvidence(
  row: FitRow,
  ship: { loaMeters: number; draftMeters: number; requiredUkcMeters: number }
): CalcEvidence {
  return {
    titleTr: `${row.port.name} — gemi–liman uyumu`,
    formulaTr:
      'LOA marjı = Liman azami boyu − Gemi boyu; Derinlik marjı = Liman derinliği − Gemi çekimi − Emniyet payı',
    inputs: [
      { labelTr: 'Liman azami boyu', value: fmtNum(row.port.maxLoaMeters, 1), unit: 'm' },
      { labelTr: 'Gemi boyu (LOA)', value: fmtNum(ship.loaMeters, 1), unit: 'm' },
      { labelTr: 'Liman derinliği', value: fmtNum(row.port.maxDepthMeters, 1), unit: 'm' },
      { labelTr: 'Gemi çekimi', value: fmtNum(ship.draftMeters, 2), unit: 'm' },
      { labelTr: 'Emniyet payı', value: fmtNum(ship.requiredUkcMeters, 2), unit: 'm' },
    ],
    steps: [
      {
        labelTr: 'LOA marjı',
        expression: `${fmtNum(row.port.maxLoaMeters, 1)} − ${fmtNum(ship.loaMeters, 1)}`,
        value: `${fmtNum(row.loaMarginMeters, 2)} m`,
      },
      {
        labelTr: 'Derinlik marjı',
        expression: `${fmtNum(row.port.maxDepthMeters, 1)} − ${fmtNum(ship.draftMeters, 2)} − ${fmtNum(
          ship.requiredUkcMeters,
          2
        )}`,
        value: `${fmtNum(row.depthMarginMeters, 2)} m`,
      },
    ],
    resultLabelTr: 'Sonuç',
    resultValue: `${FIT_VERDICT_LABEL_TR[row.verdict]} — ${row.reasonTr}`,
    basisTr: `Eşikler: LOA marjı < ${FIT_THRESHOLDS.loaTightMeters} m veya derinlik marjı < ${fmtNum(
      FIT_THRESHOLDS.depthTightMeters,
      1
    )} m ise Sınırda; marj < 0 ise Uyumsuz. Liman değerleri sicildeki azami sınırlardır; rıhtım ayrıntısı için liman kılavuzuna bakın.`,
  };
}

export const FitScreen: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const searchId = useId();
  const [vesselQuery, setVesselQuery] = useState('');
  const [queriedVessels, setQueriedVessels] = useState<VerifiedImoVessel[]>([]);
  const [vesselImo, setVesselImo] = useState<string>(ctx.vessel?.imo ?? UNASSIGNED_VESSEL.imo);
  const [filter, setFilter] = useState<FilterId>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    const trimmed = vesselQuery.trim();
    if (trimmed.length < 2) {
      setQueriedVessels([]);
      return;
    }
    let active = true;
    searchVerifiedImoVessels(trimmed, 12).then((res) => {
      if (active) setQueriedVessels(res);
    });
    return () => {
      active = false;
    };
  }, [vesselQuery]);

  const availableVessels = useMemo(() => {
    const out: VerifiedImoVessel[] = [];
    if (ctx.vessel) out.push(ctx.vessel);
    for (const v of queriedVessels) {
      if (!out.some((x) => x.imo === v.imo)) out.push(v);
    }
    return out;
  }, [ctx.vessel, queriedVessels]);

  const vessel =
    availableVessels.find((v) => v.imo === vesselImo) ?? ctx.vessel ?? UNASSIGNED_VESSEL;
  const usingDefault = !ctx.vessel && vessel.imo === UNASSIGNED_VESSEL.imo;
  const ship = useMemo(
    () => ({
      loaMeters: vessel.loaMeters,
      draftMeters: vessel.draftMeters,
      requiredUkcMeters: defaultRequiredUkc(vessel.hullType),
    }),
    [vessel]
  );

  const routeCodes = [ctx.originPort?.unlocode, ctx.destinationPort?.unlocode];
  const matrix = useMemo(
    () => buildFitMatrix(ship, VERIFIED_MARITIME_PORTS, routeCodes),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ship, ctx.originPort?.unlocode, ctx.destinationPort?.unlocode]
  );
  const counts = useMemo(() => fitCounts(matrix), [matrix]);
  const isRoute = (r: FitRow) => routeCodes.includes(r.port.unlocode);

  const rows = useMemo(() => {
    const q = normalizeSearch(query);
    return matrix.filter((r) => {
      if (filter === 'route' && !isRoute(r)) return false;
      if (filter !== 'all' && filter !== 'route' && r.verdict !== filter) return false;
      if (!q) return true;
      return normalizeSearch(`${r.port.name} ${r.port.unlocode} ${r.port.country}`).includes(q);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matrix, filter, query]);

  const routeRows = matrix.filter(isRoute);
  const routeIncompat = routeRows.filter((r) => r.verdict === 'incompatible');

  const provenance: Provenance = {
    kind: 'cache',
    sourceTr: 'Liman sicili (azami boy ve derinlik) + gemi kaydı; marjlar CAELUS hesabı',
    asOfIso: '2026-11-01T00:00:00Z',
    reliability: 70,
  };

  return (
    <ScreenRoot testId="screen-fit">
      <Section
        title={t('screens.fit.title')}
        subtitle={
          usingDefault
            ? 'Gemi seçilmedi — küresel IMO sicilinden gemi arayın'
            : `${vessel.name} · IMO ${vessel.imo}`
        }
      >
        <input
          type="text"
          value={vesselQuery}
          onChange={(e) => setVesselQuery(e.target.value)}
          placeholder={t('screens.fit.searchVesselPlaceholder')}
          aria-label={t('screens.fit.searchVesselAria')}
          className="cx-input"
          style={{ marginBottom: '6px' }}
        />
        <SelectField
          label="Gemi"
          value={vessel.imo}
          options={
            availableVessels.length > 0
              ? availableVessels.map((v) => ({
                  value: v.imo,
                  labelTr: `${v.name} · ${formatVesselMetric(v, v.loaMeters, 1, 'm')}`,
                }))
              : [{ value: UNASSIGNED_VESSEL.imo, labelTr: 'Gemi seçilmedi (—)' }]
          }
          onChange={setVesselImo}
        />
        <div aria-live="polite" data-testid="fit-ship-summary" className="cx-note">
          {t('screens.fit.lengthLabel')} {formatVesselMetric(vessel, vessel.loaMeters, 1, 'm')} · {t('screens.fit.draftMeta')}{' '}
          {formatVesselMetric(vessel, vessel.draftMeters, 2, 'm')} · {t('screens.fit.ukcMeta')}{' '}
          {vessel.hasVerifiedParticulars ? `${fmtNum(ship.requiredUkcMeters, 2)} m` : '—'}
        </div>
        <Kpis
          testId="fit-kpis"
          items={[
            { labelTr: 'Uyumlu', value: String(counts.ok), sub: 'liman' },
            { labelTr: 'Sınırda', value: String(counts.marginal), sub: 'liman' },
            { labelTr: 'Uyumsuz', value: String(counts.incompatible), sub: 'liman' },
          ]}
        />
        {ship.loaMeters <= 0 || ship.draftMeters <= 0 ? (
          <div data-testid="fit-unverified-warning">
            <Pill tone="warn">{FIT_VERDICT_LABEL_TR.unverified}</Pill>
          </div>
        ) : null}
        {routeIncompat.length > 0 ? (
          <div data-testid="fit-route-warning">
            <Pill tone="risk">
              {t('screens.fit.incompatiblePortWarning', {
                port: routeIncompat.map((r) => r.port.name).join(', '),
                reasons: routeIncompat.map((r) => r.reasonTr).filter(Boolean).slice(0, 2).join('; '),
              })}
            </Pill>
          </div>
        ) : null}
        <Note>
          {t('screens.fit.portRegistryNote')}
        </Note>
      </Section>

      <Section title={t('screens.fit.matrixTitle')} subtitle="Rota limanları en üstte ve vurgulu">
        <div className="cx-field">
          <label className="cx-label" htmlFor={searchId}>
            {t('screens.fit.filterPortsLabel')}
          </label>
          <input
            id={searchId}
            type="text"
            value={query}
            placeholder={t('screens.fit.filterPortsPlaceholder')}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
          />
        </div>
        <Segmented<FilterId> label="Sonuç süzgeci" value={filter} options={FILTER_OPTIONS} onChange={setFilter} />
        <div aria-live="polite" className="cx-note" data-testid="fit-count">
          {t('screens.fit.portsShown', { shown: rows.length, total: VERIFIED_MARITIME_PORTS.length })}
        </div>
        <DataTable<FitRow>
          testId="fit-table"
          caption="Gemi–liman uyum matrisi"
          rows={rows}
          rowKey={(r) => r.port.unlocode}
          rowProvenance={() => provenance}
          rowEvidence={(r) => fitEvidence(r, ship)}
          columns={[
            {
              key: 'port',
              headerTr: 'Liman',
              widthPct: 34,
              render: (r) => (
                <div
                  data-testid={`fit-port-${r.port.unlocode}`}
                  data-route={isRoute(r) ? 'true' : 'false'}
                  style={{
                    overflowWrap: 'anywhere',
                    ...(isRoute(r)
                      ? { borderLeft: '3px solid var(--cx-brass)', paddingLeft: 6 }
                      : null),
                  }}
                >
                  <strong>{r.port.name}</strong>
                  <div className="cx-note">
                    {r.port.unlocode}
                    {isRoute(r) ? ' · Rota limanı' : ''}
                  </div>
                </div>
              ),
            },
            {
              key: 'loa',
              headerTr: 'LOA marjı',
              numeric: true,
              widthPct: 22,
              render: (r) => (
                <span className="cx-num">
                  {r.verdict === 'unverified' ? '—' : `${fmtNum(r.loaMarginMeters, 1)} m`}
                </span>
              ),
            },
            {
              key: 'depth',
              headerTr: 'Derinlik marjı',
              numeric: true,
              widthPct: 22,
              render: (r) => (
                <span className="cx-num">
                  {r.verdict === 'unverified' ? '—' : `${fmtNum(r.depthMarginMeters, 1)} m`}
                </span>
              ),
            },
            {
              key: 'verdict',
              headerTr: 'Sonuç',
              widthPct: 22,
              render: (r) => (
                <span data-testid={`fit-verdict-${r.port.unlocode}`}>
                  <Pill tone={TONE[r.verdict]}>{FIT_VERDICT_LABEL_TR[r.verdict]}</Pill>
                </span>
              ),
            },
          ]}
        />
        {rows.length === 0 ? <Note>{t('screens.fit.noPortsMatch')}</Note> : null}
      </Section>
    </ScreenRoot>
  );
};
