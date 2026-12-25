import React, { useEffect, useId, useMemo, useState } from 'react';
import { pickLocaleText, useI18n, type CaelusLocale } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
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
} from '../../ui/primitives';
import {
  FIT_THRESHOLDS,
  buildFitMatrix,
  defaultRequiredUkc,
  fitCounts,
  type FitRow,
  type FitVerdict,
} from '../../engines/classFleet/fit';
import { useFinding } from '../finding';
import { CLASS_FINDINGS } from './findings';
import { normalizeSearch } from '../../engines/classFleet/iacs';
import { unknownWord } from '../../domain/ports/portLimits';
import { fmtLocaleNum, localizeFitReason, localizeFitVerdict } from '../screenLocale';

type FilterId = 'all' | 'route' | FitVerdict;

const TONE: Record<FitVerdict, 'ok' | 'warn' | 'risk'> = {
  ok: 'ok',
  marginal: 'warn',
  incompatible: 'risk',
  unverified: 'warn',
};

/** Zero-fake unassigned vessel envelope when no vessel is selected. */
const UNASSIGNED_VESSEL = resolveOpsVessel(null).vessel;

export function fitEvidence(
  row: FitRow,
  ship: { loaMeters: number; draftMeters: number; requiredUkcMeters: number },
  locale?: CaelusLocale
): CalcEvidence {
  const limitText = (n: number | null) => (n === null ? unknownWord(locale) : fmtLocaleNum(n, 1, locale));
  return {
    titleTr: pickLocaleText(
      {
        tr: `${row.port.name} — gemi–liman uyumu`,
        en: `${row.port.name} — vessel–port fit`,
      },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'LOA marjı = Liman azami boyu − Gemi boyu; Derinlik marjı = Liman derinliği − Gemi çekimi − Emniyet payı',
        en: 'LOA margin = Port max LOA − Vessel LOA; Depth margin = Port depth − Vessel draft − Required UKC',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Liman azami boyu', en: 'Port max LOA' }, locale),
        value: limitText(row.port.maxLoaMeters),
        unit: 'm',
      },
      {
        labelTr: pickLocaleText({ tr: 'Gemi boyu (LOA)', en: 'Vessel LOA' }, locale),
        value: fmtLocaleNum(ship.loaMeters, 1, locale),
        unit: 'm',
      },
      {
        labelTr: pickLocaleText({ tr: 'Liman derinliği', en: 'Port max depth' }, locale),
        value: limitText(row.port.maxDepthMeters),
        unit: 'm',
      },
      {
        labelTr: pickLocaleText({ tr: 'Gemi çekimi', en: 'Vessel draft' }, locale),
        value: fmtLocaleNum(ship.draftMeters, 2, locale),
        unit: 'm',
      },
      {
        labelTr: pickLocaleText({ tr: 'Emniyet payı', en: 'Required UKC' }, locale),
        value: fmtLocaleNum(ship.requiredUkcMeters, 2, locale),
        unit: 'm',
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'LOA marjı', en: 'LOA margin' }, locale),
        expression: `${limitText(row.port.maxLoaMeters)} − ${fmtLocaleNum(
          ship.loaMeters,
          1,
          locale
        )}`,
        value: `${fmtLocaleNum(row.loaMarginMeters, 2, locale)} m`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Derinlik marjı', en: 'Depth margin' }, locale),
        expression: `${limitText(row.port.maxDepthMeters)} − ${fmtLocaleNum(
          ship.draftMeters,
          2,
          locale
        )} − ${fmtLocaleNum(ship.requiredUkcMeters, 2, locale)}`,
        value: `${fmtLocaleNum(row.depthMarginMeters, 2, locale)} m`,
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Sonuç', en: 'Verdict' }, locale),
    resultValue: `${localizeFitVerdict(row.verdict, locale)} — ${localizeFitReason(row, locale)}`,
    basisTr: pickLocaleText(
      {
        tr: `Eşikler: LOA marjı < ${FIT_THRESHOLDS.loaTightMeters} m veya derinlik marjı < ${fmtLocaleNum(
          FIT_THRESHOLDS.depthTightMeters,
          1,
          locale
        )} m ise Sınırda; marj < 0 ise Uyumsuz. Liman değerleri sicildeki azami sınırlardır; rıhtım ayrıntısı için liman kılavuzuna bakın.`,
        en: `Thresholds: Marginal if LOA margin < ${FIT_THRESHOLDS.loaTightMeters} m or depth margin < ${fmtLocaleNum(
          FIT_THRESHOLDS.depthTightMeters,
          1,
          locale
        )} m; Incompatible if margin < 0. Port values are maximum registry limits; confirm berth specifics with pilotage.`,
      },
      locale
    ),
  };
}

export const FitScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useBaseCaelus();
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

  const say = CLASS_FINDINGS[locale].fit;
  useFinding(
    ship.loaMeters > 0 && ship.draftMeters > 0
      ? { title: routeIncompat[0] ? say.not(routeIncompat[0].port.name) : say.fits(counts.ok), lead: say.rest(vessel.name, counts.marginal, counts.incompatible) }
      : { title: say.noShip, lead: say.noShipLead }
  );

  const filterOptions: readonly { value: FilterId; labelTr: string }[] = [
    { value: 'all', labelTr: pickLocaleText({ tr: 'Tümü', en: 'All', el: 'Όλα', fr: 'Tous' }, locale) },
    { value: 'route', labelTr: pickLocaleText({ tr: 'Rota', en: 'Route', el: 'Διαδρομή', fr: 'Route' }, locale) },
    { value: 'incompatible', labelTr: localizeFitVerdict('incompatible', locale) },
    { value: 'marginal', labelTr: localizeFitVerdict('marginal', locale) },
    { value: 'ok', labelTr: localizeFitVerdict('ok', locale) },
  ];

  const provenance: Provenance = {
    kind: 'cache',
    sourceTr: pickLocaleText(
      {
        tr: 'Liman sicili (azami boy ve derinlik) + gemi kaydı; marjlar CAELUS hesabı',
        en: 'Port registry (max LOA & depth) + vessel record; margins computed by CAELUS',
      },
      locale
    ),
    asOfIso: '2026-11-01T00:00:00Z',
    reliability: 70,
  };

  const portUnit = pickLocaleText({ tr: 'liman', en: 'ports', el: 'λιμένες', fr: 'ports' }, locale);

  return (
    <ScreenRoot testId="screen-fit">
      <Section
        title={t('screens.fit.title')}
        subtitle={
          usingDefault
            ? pickLocaleText(
                {
                  tr: 'Gemi seçilmedi — küresel IMO sicilinden gemi arayın',
                  en: 'No vessel selected — search the global IMO registry',
                },
                locale
              )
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
          label={pickLocaleText({ tr: 'Gemi', en: 'Vessel', el: 'Πλοίο', fr: 'Navire' }, locale)}
          value={vessel.imo}
          options={
            availableVessels.length > 0
              ? availableVessels.map((v) => ({
                  value: v.imo,
                  labelTr: `${v.name} · ${formatVesselMetric(v, v.loaMeters, 1, 'm')}`,
                }))
              : [
                  {
                    value: UNASSIGNED_VESSEL.imo,
                    labelTr: pickLocaleText(
                      { tr: 'Gemi seçilmedi (—)', en: 'No vessel selected (—)' },
                      locale
                    ),
                  },
                ]
          }
          onChange={setVesselImo}
        />
        <div aria-live="polite" data-testid="fit-ship-summary" className="cx-note">
          {`${t('screens.fit.lengthLabel')} ${formatVesselMetric(vessel, vessel.loaMeters, 1, 'm')} · ${t('screens.fit.draftMeta')} ${formatVesselMetric(vessel, vessel.draftMeters, 2, 'm')} · ${t('screens.fit.ukcMeta')} ${
            vessel.hasVerifiedParticulars ? `${fmtLocaleNum(ship.requiredUkcMeters, 2, locale)} m` : '—'
          }`}
        </div>
        <Kpis
          testId="fit-kpis"
          items={[
            { labelTr: localizeFitVerdict('ok', locale), value: String(counts.ok), sub: portUnit },
            {
              labelTr: localizeFitVerdict('marginal', locale),
              value: String(counts.marginal),
              sub: portUnit,
            },
            {
              labelTr: localizeFitVerdict('incompatible', locale),
              value: String(counts.incompatible),
              sub: portUnit,
            },
          ]}
        />
        {ship.loaMeters <= 0 || ship.draftMeters <= 0 ? (
          <div data-testid="fit-unverified-warning">
            <Pill tone="warn">{localizeFitVerdict('unverified', locale)}</Pill>
          </div>
        ) : null}
        {routeIncompat.length > 0 ? (
          <div data-testid="fit-route-warning">
            <Pill tone="risk">
              {t('screens.fit.incompatiblePortWarning', {
                port: routeIncompat.map((r) => r.port.name).join(', '),
                reasons: routeIncompat
                  .map((r) => localizeFitReason(r, locale))
                  .filter(Boolean)
                  .slice(0, 2)
                  .join('; '),
              })}
            </Pill>
          </div>
        ) : null}
        <Note>{t('screens.fit.portRegistryNote')}</Note>
      </Section>

      <Section
        title={t('screens.fit.matrixTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Rota limanları en üstte ve vurgulu',
            en: 'Route ports pinned and highlighted at top',
          },
          locale
        )}
      >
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
        <Segmented<FilterId>
          label={pickLocaleText({ tr: 'Sonuç süzgeci', en: 'Verdict filter' }, locale)}
          value={filter}
          options={filterOptions}
          onChange={setFilter}
        />
        <div aria-live="polite" className="cx-note" data-testid="fit-count">
          {t('screens.fit.portsShown', { shown: rows.length, total: VERIFIED_MARITIME_PORTS.length })}
        </div>
        <DataTable<FitRow>
          testId="fit-table"
          caption={pickLocaleText(
            { tr: 'Gemi–liman uyum matrisi', en: 'Vessel–port compatibility matrix' },
            locale
          )}
          rows={rows}
          rowKey={(r) => r.port.unlocode}
          rowProvenance={() => provenance}
          rowEvidence={(r) => fitEvidence(r, ship, locale)}
          columns={[
            {
              key: 'port',
              headerTr: pickLocaleText({ tr: 'Liman', en: 'Port' }, locale),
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
                    {isRoute(r)
                      ? pickLocaleText({ tr: ' · Rota limanı', en: ' · Route port' }, locale)
                      : ''}
                  </div>
                </div>
              ),
            },
            {
              key: 'loa',
              headerTr: pickLocaleText({ tr: 'LOA marjı', en: 'LOA margin' }, locale),
              numeric: true,
              widthPct: 22,
              render: (r) => (
                <span className="cx-num">
                  {r.verdict === 'unverified' ? '—' : `${fmtLocaleNum(r.loaMarginMeters, 1, locale)} m`}
                </span>
              ),
            },
            {
              key: 'depth',
              headerTr: pickLocaleText({ tr: 'Derinlik marjı', en: 'Depth margin' }, locale),
              numeric: true,
              widthPct: 22,
              render: (r) => (
                <span className="cx-num">
                  {r.verdict === 'unverified' ? '—' : `${fmtLocaleNum(r.depthMarginMeters, 1, locale)} m`}
                </span>
              ),
            },
            {
              key: 'verdict',
              headerTr: pickLocaleText({ tr: 'Sonuç', en: 'Verdict' }, locale),
              widthPct: 22,
              render: (r) => (
                <span data-testid={`fit-verdict-${r.port.unlocode}`}>
                  <Pill tone={TONE[r.verdict]}>{localizeFitVerdict(r.verdict, locale)}</Pill>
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
