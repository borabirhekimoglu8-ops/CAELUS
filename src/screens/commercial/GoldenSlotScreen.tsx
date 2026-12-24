import React, { useMemo } from 'react';
import { pickLocaleText, useI18n, type CaelusLocale } from '../../i18n';
import { useFinding } from '../finding';
import { ROUTE_FINDINGS } from '../routeFindings';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence, Provenance } from '../../platform/types';
import { AEGEAN_COMPETITORS_2026, getCompetitorsForRoute } from '../../commercial/portAgentsAndCompetitors';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
} from '../../ui/primitives';
import {
  GOLDEN_SHARE_THRESHOLD,
  SCORE_WEIGHTS,
  bandRangeTr,
  computeGoldenSlots,
  type BandRow,
  type CompetitorInput,
  type GoldenSlotResult,
  type MatchLevel,
} from '../../engines/commercial/goldenSlots';
import {
  fmtLocaleNum,
  fmtLocalePct,
  localizeDemandBand,
  localizeGoldenReasons,
  localizeGoldenSource,
} from '../screenLocale';
import { commercialBaseFrom } from './shared';

function levelText(level: MatchLevel, locale?: CaelusLocale): string {
  switch (level) {
    case 'exact':
      return pickLocaleText(
        {
          tr: 'Aynı hat için rakip tarifesi bulundu.',
          en: 'Competitor tariff found for this exact route.',
        },
        locale
      );
    case 'near':
      return pickLocaleText(
        {
          tr: 'Hattın bir ucuyla eşleşen rakipler kullanıldı.',
          en: 'Competitors serving one endpoint of this corridor were matched.',
        },
        locale
      );
    case 'fallback':
      return pickLocaleText(
        {
          tr: 'Bu hat için rakip kaydı yok; genel Ege rakipleri referans alındı.',
          en: 'No direct competitor record on this route; general Aegean operators used as reference.',
        },
        locale
      );
    case 'none':
      return pickLocaleText(
        {
          tr: 'Rakip kaydı yok; matris yalnızca talep modeline dayanır.',
          en: 'No competitor records; matrix is based on the demand model only.',
        },
        locale
      );
  }
}

export function resolveCompetitors(
  origin?: string,
  dest?: string
): { competitors: CompetitorInput[]; level: MatchLevel } {
  if (!origin || !dest) return { competitors: [], level: 'none' };
  const found = getCompetitorsForRoute(origin, dest);
  const exact = found.some(
    (c) =>
      (c.originUnlocode === origin && c.destUnlocode === dest) ||
      (c.originUnlocode === dest && c.destUnlocode === origin)
  );
  const near = found.some(
    (c) =>
      c.originUnlocode === origin ||
      c.destUnlocode === dest ||
      c.originUnlocode === dest ||
      c.destUnlocode === origin
  );
  const level: MatchLevel = exact ? 'exact' : near ? 'near' : 'fallback';
  const seen = new Set<string>();
  const uniq: CompetitorInput[] = [];
  for (const c of [...found].sort((a, b) => b.weeklyFrequency - a.weeklyFrequency)) {
    if (seen.has(c.operatorName)) continue;
    seen.add(c.operatorName);
    uniq.push({
      operatorName: c.operatorName,
      oneWayAdultEur: c.oneWayAdultEur,
      weeklyFrequency: c.weeklyFrequency,
      durationMinutes: c.durationMinutes,
    });
    if (uniq.length === 3) break;
  }
  return { competitors: uniq, level };
}

function bandEvidence(
  row: BandRow,
  res: GoldenSlotResult,
  locale?: CaelusLocale
): CalcEvidence {
  const names = res.competitors.filter((_, i) => row.cells[i]?.present).map((c) => c.operatorName);
  const thresholdPct = Math.round(GOLDEN_SHARE_THRESHOLD * 100);
  return {
    titleTr: pickLocaleText(
      {
        tr: `${bandRangeTr(row.band)} — slot puanı`,
        en: `${bandRangeTr(row.band)} — slot score`,
      },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: `Puan = 100 × (${SCORE_WEIGHTS.demand} × Talep endeksi + ${SCORE_WEIGHTS.openness} × (1 − Rakip baskısı) + ${SCORE_WEIGHTS.price} × Fiyat avantajı)`,
        en: `Score = 100 × (${SCORE_WEIGHTS.demand} × Demand index + ${SCORE_WEIGHTS.openness} × (1 − Competitor pressure) + ${SCORE_WEIGHTS.price} × Price edge)`,
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Talep payı', en: 'Demand share' }, locale),
        value: Math.round(row.band.demandShare * 100),
        unit: '%',
      },
      {
        labelTr: pickLocaleText({ tr: 'Talep endeksi', en: 'Demand index' }, locale),
        value: Number(row.demandIndex.toFixed(2)),
      },
      {
        labelTr: pickLocaleText({ tr: 'Rakip baskısı', en: 'Competitor pressure' }, locale),
        value: Number(row.pressure.toFixed(2)),
      },
      {
        labelTr: pickLocaleText({ tr: 'Fiyat avantajı', en: 'Price edge' }, locale),
        value: Number(row.priceEdge.toFixed(2)),
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Bu pencerede olası rakip', en: 'Likely competitor in slot' },
          locale
        ),
        value: names.length
          ? names.join(', ')
          : pickLocaleText({ tr: 'Yok', en: 'None', el: 'Κανένας', fr: 'Aucun' }, locale),
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Altın eşiği', en: 'Golden threshold' }, locale),
        expression: pickLocaleText(
          {
            tr: `talep payı ≥ ${fmtLocalePct(thresholdPct, 0, 'tr')}`,
            en: `demand share ≥ ${fmtLocalePct(thresholdPct, 0, 'en')}`,
          },
          locale
        ),
        value: row.golden
          ? pickLocaleText({ tr: 'Altın pencere', en: 'Golden window' }, locale)
          : pickLocaleText({ tr: 'Altın değil', en: 'Not golden' }, locale),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Slot puanı', en: 'Slot score' }, locale),
    resultValue: `${row.score}/100`,
    basisTr: localizeGoldenSource(locale),
  };
}

export const GoldenSlotScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const base = commercialBaseFrom(ctx, locale);
  const origin = ctx.originPort?.unlocode;
  const dest = ctx.destinationPort?.unlocode;
  const { competitors, level } = useMemo(() => resolveCompetitors(origin, dest), [origin, dest]);
  const res = useMemo(
    () => computeGoldenSlots({ ourFareEur: base.fareEur, competitors, matchLevel: level }),
    [base.fareEur, competitors, level]
  );

  const goldenSource = localizeGoldenSource(locale);
  const prov: Provenance = {
    kind: 'model',
    sourceTr: goldenSource,
    asOfIso: '2026-11-01T00:00:00Z',
    reliability: Math.min(65, res.reliability),
  };
  const hasData = AEGEAN_COMPETITORS_2026.length > 0 && competitors.length > 0;
  const top = res.recommendations.slice(0, 3);
  const say = ROUTE_FINDINGS[locale].slot;
  const best = top[0]?.band;
  useFinding({ title: best ? say.best(bandRangeTr(best.band)) : t('screens.goldenSlot.title'), lead: !hasData ? say.model : best?.free ? say.free : say.taken });
  const thresholdPct = Math.round(GOLDEN_SHARE_THRESHOLD * 100);
  const compPrefix = pickLocaleText({ tr: 'R', en: 'C', el: 'Α', fr: 'C' }, locale);

  return (
    <ScreenRoot testId="screen-goldenslot">
      <Section
        title={t('screens.goldenSlot.title')}
        subtitle={pickLocaleText(
          {
            tr: `${ctx.originPort?.name ?? 'Çıkış'} → ${ctx.destinationPort?.name ?? 'Varış'} · bilet ${fmtLocaleNum(base.fareEur, 0, 'tr')} €`,
            en: `${ctx.originPort?.name ?? 'Origin'} → ${ctx.destinationPort?.name ?? 'Destination'} · fare ${fmtLocaleNum(base.fareEur, 0, 'en')} €`,
          },
          locale
        )}
      >
        <div className="cm-alert warn" role="note">
          <strong>{t('screens.goldenSlot.lowConfidenceTitle')}</strong>{' '}
          {t('screens.goldenSlot.lowConfidenceBody')} {levelText(level, locale)}
        </div>
        <Kpis
          testId="golden-kpis"
          items={[
            {
              labelTr: pickLocaleText({ tr: 'Altın pencere', en: 'Golden slots' }, locale),
              value: String(res.goldenCount),
              sub: pickLocaleText(
                {
                  tr: `Talep payı ≥ ${fmtLocalePct(thresholdPct, 0, 'tr')}`,
                  en: `Demand share ≥ ${fmtLocalePct(thresholdPct, 0, 'en')}`,
                },
                locale
              ),
            },
            {
              labelTr: pickLocaleText(
                { tr: 'Rakipsiz altın', en: 'Uncontested golden' },
                locale
              ),
              value: String(res.freeGoldenCount),
              sub: pickLocaleText(
                { tr: 'Modele göre boş', en: 'Open per model' },
                locale
              ),
            },
          ]}
        />
        <FreshnessBadge
          provenance={prov}
          evidence={{
            titleTr: pickLocaleText(
              { tr: 'Matris nasıl üretildi?', en: 'How was the matrix built?' },
              locale
            ),
            formulaTr: pickLocaleText(
              {
                tr: 'Rakip, günlük sefer sayısı (haftalık ÷ 7, yukarı yuvarlanır) kadar pencereyi en yoğun pencereden başlayarak doldurur',
                en: 'Each competitor occupies ceil(weekly ÷ 7) slots per day, filled from highest-demand windows first',
              },
              locale
            ),
            inputs: [
              {
                labelTr: pickLocaleText({ tr: 'Eşleşme', en: 'Match level' }, locale),
                value: levelText(level, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'Rakip sayısı', en: 'Competitors' }, locale),
                value: competitors.length,
              },
              {
                labelTr: pickLocaleText({ tr: 'Güven (model)', en: 'Model confidence' }, locale),
                value: res.reliability,
                unit: '/100',
              },
            ],
            resultLabelTr: pickLocaleText(
              { tr: 'Referans model güveni', en: 'Reference model confidence' },
              locale
            ),
            resultValue: `${res.reliability}/100`,
            basisTr: goldenSource,
          }}
        />
      </Section>

      <Section
        title={t('screens.goldenSlot.matrixTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Altın: talebi yüksek pencere. Dolu: modele göre rakip kalkışı olası.',
            en: 'Golden: peak demand window. Taken: modelled competitor departure.',
          },
          locale
        )}
      >
        <div data-testid="golden-matrix">
          <DataTable
            rows={res.bands}
            rowKey={(b) => b.band.id}
            rowProvenance={() => prov}
            rowEvidence={(b) => bandEvidence(b, res, locale)}
            columns={[
              {
                key: 't',
                headerTr: pickLocaleText({ tr: 'Saat dilimi', en: 'Time slot' }, locale),
                widthPct: hasData ? 30 : 60,
                render: (b) => (
                  <>
                    {b.golden ? <strong>{`${t('screens.goldenSlot.goldenPrefix')} · `}</strong> : null}
                    {bandRangeTr(b.band)}
                    <span className="cm-sub-line">
                      {`${localizeDemandBand(b.band.id, b.band.labelTr, locale)} · ${t(
                        'screens.goldenSlot.demandPct',
                        { pct: Math.round(b.band.demandShare * 100) }
                      )}`}
                    </span>
                  </>
                ),
              },
              ...competitors.map((_c, i) => ({
                key: `c${i}`,
                headerTr: `${compPrefix}${i + 1}`,
                widthPct: 16,
                render: (b: BandRow) =>
                  b.cells[i]?.present ? (
                    <span className="cm-cell-present">{t('screens.goldenSlot.occupiedBadge')}</span>
                  ) : (
                    <span className="cm-cell-free">{t('screens.goldenSlot.freeBadge')}</span>
                  ),
              })),
              {
                key: 's',
                headerTr: pickLocaleText({ tr: 'Puan', en: 'Score' }, locale),
                numeric: true,
                widthPct: 16,
                render: (b: BandRow) => `${b.score}`,
              },
            ]}
          />
        </div>
        {competitors.length > 0 ? (
          <Note>
            {competitors
              .map((c, i) =>
                pickLocaleText(
                  {
                    tr: `${compPrefix}${i + 1}: ${c.operatorName} (haftada ${c.weeklyFrequency} sefer, ${c.oneWayAdultEur} €)`,
                    en: `${compPrefix}${i + 1}: ${c.operatorName} (${c.weeklyFrequency} sailings/wk, ${c.oneWayAdultEur} €)`,
                  },
                  locale
                )
              )
              .join(' · ')}
          </Note>
        ) : (
          <Note>{t('screens.goldenSlot.noCompetitorNote')}</Note>
        )}
      </Section>

      <Section
        title={t('screens.goldenSlot.recommendationTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Altın pencereler, rakipsiz olanlar önce.',
            en: 'Golden windows prioritized, uncontested slots first.',
          },
          locale
        )}
      >
        <ol style={{ margin: 0, paddingLeft: 18 }} data-testid="golden-recommendations">
          {top.map((r) => (
            <li key={r.band.band.id} style={{ overflowWrap: 'anywhere', marginBottom: 4 }}>
              <strong>{bandRangeTr(r.band.band)}</strong>{' '}
              <Pill tone={r.band.free ? 'ok' : 'warn'}>
                {r.band.free
                  ? pickLocaleText({ tr: 'Rakipsiz', en: 'Uncontested' }, locale)
                  : pickLocaleText({ tr: 'Rakipli', en: 'Contested' }, locale)}
              </Pill>
              <span className="cm-sub-line">
                {localizeGoldenReasons(r.band, competitors, r.reasonsTr, locale).join(' ')}
              </span>
            </li>
          ))}
        </ol>
      </Section>
    </ScreenRoot>
  );
};
