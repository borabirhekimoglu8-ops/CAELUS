import React, { useMemo, useState } from 'react';
import { useFinding } from '../finding';
import { OPERATION_FINDINGS } from './findings';
import { pickLocaleText, useI18n, type CaelusLocale } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  NumberField,
  Note,
  Pill,
  ScreenRoot,
  Section,
  Segmented,
  SliderField,
} from '../../ui/primitives';
import { VERIFIED_MARITIME_PORTS } from '../../data/portsRegistry';
import {
  CRISIS_LABELS_TR,
  evaluateDiversion,
  positionAlong,
  SCORE_WEIGHTS,
  type CandidatePort,
  type CrisisType,
  type DiversionResult,
} from '../../engines/operations/diversion';
import type { CalcEvidence } from '../../platform/types';
import {
  fmtLocaleEur,
  localizeCrisisLabel,
  localizeEliminatedReasons,
} from '../screenLocale';
import { calcProvenance, CheckField, FormGrid, opsVesselOf } from './shared';
import { n0, n1, n2 } from './scenarios';

export function candidateEvidence(
  c: CandidatePort,
  res: DiversionResult,
  locale?: CaelusLocale
): CalcEvidence {
  const s = c.score;
  const i = res.input;
  return {
    titleTr: pickLocaleText(
      { tr: `${c.port.name} — skor hesabı`, en: `${c.port.name} — diversion score` },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: `Skor = ${SCORE_WEIGHTS.distance}×(1 − mesafe/menzil) + ${SCORE_WEIGHTS.depth}×min(1, derinlik payı/gerekli) + ${SCORE_WEIGHTS.size}×min(1, boy payı/gemi boyu) + ${SCORE_WEIGHTS.customs}×(24 saat gümrük)`,
        en: `Score = ${SCORE_WEIGHTS.distance}×(1 − dist/range) + ${SCORE_WEIGHTS.depth}×min(1, depth margin/req) + ${SCORE_WEIGHTS.size}×min(1, LOA margin/LOA) + ${SCORE_WEIGHTS.customs}×(24h customs)`,
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Konumdan mesafe', en: 'Distance from position' }, locale),
        value: Number(c.distanceFromPositionNm.toFixed(1)),
        unit: 'NM',
      },
      { labelTr: pickLocaleText({ tr: 'Menzil', en: 'Max range' }, locale), value: i.maxRangeNm, unit: 'NM' },
      {
        labelTr: pickLocaleText(
          { tr: 'Gerekli derinlik (draft + emniyet payı)', en: 'Required depth (draft + UKC)' },
          locale
        ),
        value: Number(c.requiredDepthM.toFixed(2)),
        unit: 'm',
      },
      {
        labelTr: pickLocaleText({ tr: 'Derinlik payı', en: 'Depth margin' }, locale),
        value: Number(c.depthMarginM.toFixed(2)),
        unit: 'm',
      },
      {
        labelTr: pickLocaleText({ tr: 'Boy payı', en: 'LOA margin' }, locale),
        value: Number(c.loaMarginM.toFixed(1)),
        unit: 'm',
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Mesafe puanı', en: 'Distance score' }, locale),
        expression: `${SCORE_WEIGHTS.distance} × (1 − ${n1(c.distanceFromPositionNm, locale)}/${n1(i.maxRangeNm, locale)})`,
        value: n1(s.distance, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Derinlik puanı', en: 'Depth score' }, locale),
        expression: pickLocaleText(
          {
            tr: `${SCORE_WEIGHTS.depth} × min(1, pay/gerekli)`,
            en: `${SCORE_WEIGHTS.depth} × min(1, margin/req)`,
          },
          locale
        ),
        value: n1(s.depth, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Boy puanı', en: 'LOA score' }, locale),
        expression: pickLocaleText(
          {
            tr: `${SCORE_WEIGHTS.size} × min(1, pay/boy)`,
            en: `${SCORE_WEIGHTS.size} × min(1, margin/LOA)`,
          },
          locale
        ),
        value: n1(s.size, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Gümrük puanı', en: 'Customs score' }, locale),
        expression: c.port.customs24h === null
          ? pickLocaleText({ tr: 'Gümrük saatleri bilinmiyor', en: 'Customs hours unknown' }, locale)
          : c.port.customs24h
          ? pickLocaleText({ tr: '24 saat hizmet var', en: '24h customs available' }, locale)
          : pickLocaleText({ tr: '24 saat hizmet yok', en: 'No 24h customs' }, locale),
        value: n1(s.customs, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Ek mesafe', en: 'Extra distance' }, locale),
        expression: pickLocaleText(
          { tr: 'alternatif − planlanan varış', en: 'alternate − planned destination' },
          locale
        ),
        value: `${n1(c.extraNm, locale)} NM`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Ek yakıt', en: 'Extra fuel' }, locale),
        expression: pickLocaleText(
          { tr: 'ek mesafe / hız × saatlik tüketim', en: 'extra NM / speed × hourly burn' },
          locale
        ),
        value: `${n0(c.extraFuelKg, locale)} kg`,
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Toplam skor (0–100)', en: 'Total score (0–100)' }, locale),
    resultValue: n1(s.total, locale),
    basisTr: pickLocaleText(
      {
        tr: 'Mesafeler kuş uçuşudur (kara geçişi denetlenmez); liman derinlik/boy verisi depodaki doğrulanmış liman kaydındandır. Ağırlıklar CAELUS varsayımıdır.',
        en: 'Great-circle distances (land obstructions not checked); port depth/LOA limits come from the verified port registry. Score weights are CAELUS assumptions.',
      },
      locale
    ),
  };
}

export const DiversionScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useBaseCaelus();
  const now = ctx.now();
  const vessel = opsVesselOf(ctx, locale);
  const origin = ctx.originPort ?? ctx.route?.origin ?? VERIFIED_MARITIME_PORTS[0];
  const destination = ctx.destinationPort ?? ctx.route?.destination ?? VERIFIED_MARITIME_PORTS[1];

  const [crisis, setCrisis] = useState<CrisisType>('closure');
  const [progress, setProgress] = useState(50);
  const [stormFactor, setStormFactor] = useState(60);
  const [maxRange, setMaxRange] = useState(120);
  const [ukc, setUkc] = useState(ctx.evalBundle?.safety?.requiredMinUkcMeters ?? 1.2);
  const [customs24h, setCustoms24h] = useState(false);
  const [schengen, setSchengen] = useState(false);
  const [fuelTon, setFuelTon] = useState(20);
  const [reserve, setReserve] = useState(20);
  const [showAll, setShowAll] = useState(false);

  const crisisOptions = (Object.keys(CRISIS_LABELS_TR) as CrisisType[]).map((k) => ({
    value: k,
    labelTr: localizeCrisisLabel(k, locale),
  }));

  const position = useMemo(
    () => positionAlong(origin, destination, progress),
    [origin, destination, progress]
  );

  const res = useMemo(
    () =>
      evaluateDiversion({
        crisis,
        affectedUnlocode: destination.unlocode,
        position,
        plannedDestination: destination,
        vessel: {
          loaMeters: vessel.vessel.loaMeters,
          draftMeters: vessel.vessel.draftMeters,
          fuelBurnKgPerHourAtService: vessel.vessel.fuelBurnKgPerHourAtService,
        },
        ukcMeters: ukc,
        speedKnots: ctx.params.speedKnots,
        stormSpeedFactor: stormFactor / 100,
        fuelPriceEurPerTon: ctx.params.fuelPriceEurPerTon,
        requireCustoms24h: customs24h,
        requireSchengenGate: schengen,
        maxRangeNm: maxRange,
        remainingFuelTon: fuelTon,
        fuelReservePct: reserve,
        ports: VERIFIED_MARITIME_PORTS,
      }),
    [
      crisis,
      destination,
      position,
      vessel,
      ukc,
      ctx.params.speedKnots,
      ctx.params.fuelPriceEurPerTon,
      stormFactor,
      customs24h,
      schengen,
      maxRange,
      fuelTon,
      reserve,
    ]
  );

  const provenance = calcProvenance(
    pickLocaleText({ tr: 'CAELUS alternatif liman skoru', en: 'CAELUS diversion port scoring' }, locale),
    now,
    72
  );
  const best = res.ranked[0];
  const top = res.ranked.slice(0, 5);
  const say = OPERATION_FINDINGS[locale].diversion;
  useFinding(
    best
      ? {
          title: say.best(best.port.name),
          lead:
            best.extraNm < 0
              ? say.closer(
                  destination.name,
                  n1(Math.abs(best.extraNm), locale),
                  n0(Math.abs(best.extraMin), locale)
                )
              : say.extra(
                  destination.name,
                  n1(best.extraNm, locale),
                  n0(Math.max(0, best.extraMin), locale)
                ),
        }
      : { title: say.none, lead: say.noneLead }
  );
  const eliminated = showAll ? res.eliminated : res.eliminated.slice(0, 8);

  return (
    <ScreenRoot testId="screen-diversion">
      <Section
        title={t('screens.diversion.title')}
        subtitle={`${origin.name} → ${destination.name} · ${vessel.labelTr}`}
      >
        {vessel.isDefault ? (
          <Note>
            {pickLocaleText(
              {
                tr: 'Gemi seçilmedi — gemiye bağlı ölçüler için IMO sicilinden bir gemi seçin.',
                en: 'No vessel selected — choose a vessel from the IMO registry for ship-specific figures.',
                el: 'Δεν επιλέχθηκε πλοίο — επιλέξτε πλοίο από το μητρώο IMO για στοιχεία πλοίου.',
                fr: 'Aucun navire sélectionné — choisissez un navire dans le registre IMO pour les mesures propres au navire.',
              },
              locale
            )}
          </Note>
        ) : null}
        <Segmented<CrisisType>
          label={pickLocaleText({ tr: 'Kriz tipi', en: 'Crisis scenario' }, locale)}
          value={crisis}
          options={crisisOptions}
          onChange={setCrisis}
        />
        <Note>
          {t('screens.diversion.affectedPort', { port: destination.name, code: destination.unlocode })}
        </Note>
        <FormGrid>
          <SliderField
            label={pickLocaleText(
              { tr: 'Gemi konumu (rota boyunca)', en: 'Vessel position (along route)' },
              locale
            )}
            value={progress}
            min={0}
            max={100}
            unit="%"
            onChange={setProgress}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Azami sapma menzili (NM)', en: 'Max diversion range (NM)' }, locale)}
            value={maxRange}
            min={10}
            max={1000}
            onChange={setMaxRange}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Emniyet payı (m)', en: 'Required UKC (m)' }, locale)}
            value={ukc}
            min={0}
            max={5}
            step={0.1}
            onChange={setUkc}
          />
          {crisis === 'storm' ? (
            <SliderField
              label={pickLocaleText({ tr: 'Fırtınada hız çarpanı', en: 'Storm speed factor' }, locale)}
              value={stormFactor}
              min={20}
              max={100}
              unit="%"
              onChange={setStormFactor}
            />
          ) : (
            <div />
          )}
          {crisis === 'bunkering' ? (
            <>
              <NumberField
                label={pickLocaleText({ tr: 'Kalan yakıt (ton)', en: 'Remaining fuel (t)' }, locale)}
                value={fuelTon}
                min={0}
                max={5000}
                onChange={setFuelTon}
              />
              <NumberField
                label={pickLocaleText({ tr: 'Yedek yakıt payı (%)', en: 'Fuel reserve (%)' }, locale)}
                value={reserve}
                min={0}
                max={90}
                onChange={setReserve}
              />
            </>
          ) : null}
        </FormGrid>
        <CheckField
          label={pickLocaleText({ tr: '24 saat gümrük zorunlu', en: 'Require 24h customs' }, locale)}
          checked={customs24h}
          onChange={setCustoms24h}
          testId="div-customs"
        />
        <CheckField
          label={pickLocaleText({ tr: 'Schengen kapısı zorunlu', en: 'Require Schengen gate' }, locale)}
          checked={schengen}
          onChange={setSchengen}
          testId="div-schengen"
        />
      </Section>

      <div className="cx-stack-sm" aria-live="polite" data-testid="diversion-result">
        <Kpis
          items={[
            {
              labelTr: pickLocaleText(
                { tr: 'Planlanan varışa kalan', en: 'Remaining to planned dest.' },
                locale
              ),
              value: `${n0(res.plannedRemainingNm, locale)} NM`,
            },
            {
              labelTr: pickLocaleText({ tr: 'Uygun alternatif', en: 'Viable alternates' }, locale),
              value: n0(res.ranked.length, locale),
            },
            {
              labelTr: pickLocaleText({ tr: 'Elenen liman', en: 'Eliminated ports' }, locale),
              value: n0(res.eliminated.length, locale),
            },
          ]}
        />
        {best ? (
          <div data-testid="diversion-best">
            <Pill tone="ok">{t('screens.diversion.recommendationBadge')}</Pill>{' '}
            <strong>
              {best.port.name} ({best.port.unlocode})
            </strong>{' '}
            <span className="cx-note cx-num">
              {t('screens.diversion.candidateMeta', {
                score: n1(best.score.total, locale),
                extraNm: n1(best.extraNm, locale),
                extraMin: n0(best.extraMin, locale),
                extraFuel: fmtLocaleEur(best.extraFuelEur, locale),
              })}
            </span>
          </div>
        ) : (
          <div role="alert" data-testid="diversion-none">
            <Pill tone="risk">{t('screens.diversion.noCandidateTitle')}</Pill>{' '}
            <span className="cx-note">{t('screens.diversion.noCandidateBody')}</span>
          </div>
        )}
        <FreshnessBadge provenance={provenance} />
      </div>

      <Section
        title={t('screens.diversion.rankedTitle')}
        subtitle={pickLocaleText(
          { tr: 'En iyi 5 liman — skor 0–100', en: 'Top 5 ports — score 0–100' },
          locale
        )}
      >
        {top.length === 0 ? (
          <Note>{t('screens.diversion.noCandidates')}</Note>
        ) : (
          <DataTable<CandidatePort>
            testId="diversion-table"
            caption={pickLocaleText({ tr: 'Alternatif limanlar', en: 'Alternate ports' }, locale)}
            rows={top}
            rowKey={(c) => c.port.unlocode}
            rowProvenance={() => provenance}
            rowEvidence={(c) => candidateEvidence(c, res, locale)}
            columns={[
              {
                key: 'p',
                headerTr: pickLocaleText({ tr: 'Liman', en: 'Port' }, locale),
                widthPct: 40,
                render: (c) => (
                  <div style={{ overflowWrap: 'anywhere' }}>
                    <strong>{c.port.name}</strong>
                    <div className="cx-note">{`${c.port.country} · ${c.port.unlocode}`}</div>
                  </div>
                ),
              },
              {
                key: 's',
                headerTr: pickLocaleText({ tr: 'Skor', en: 'Score' }, locale),
                numeric: true,
                widthPct: 16,
                render: (c) => <span className="cx-num">{n1(c.score.total, locale)}</span>,
              },
              {
                key: 'e',
                headerTr: pickLocaleText({ tr: 'Ek süre', en: 'Extra time' }, locale),
                numeric: true,
                widthPct: 20,
                render: (c) => (
                  <span className="cx-num">
                    {t('screens.diversion.minutesUnit', { min: n0(c.extraMin, locale) })}
                  </span>
                ),
              },
              {
                key: 'f',
                headerTr: pickLocaleText({ tr: 'Ek yakıt', en: 'Extra fuel' }, locale),
                numeric: true,
                widthPct: 24,
                render: (c) => <span className="cx-num">{fmtLocaleEur(c.extraFuelEur, locale)}</span>,
              },
            ]}
          />
        )}
      </Section>

      <Section
        title={t('screens.diversion.rejectedTitle')}
        subtitle={pickLocaleText(
          {
            tr: `${res.eliminated.length} liman elendi — en yakın olanlar önce`,
            en: `${res.eliminated.length} port(s) eliminated — nearest first`,
          },
          locale
        )}
      >
        <ul data-testid="eliminated-list" style={{ margin: 0, paddingLeft: 18, overflowWrap: 'anywhere' }}>
          {eliminated.map((e) => (
            <li key={e.port.unlocode}>
              <strong>{e.port.name}</strong>{' '}
              <span className="cx-note">
                {`(${e.port.unlocode} · ${t('screens.diversion.distanceNmUnit', {
                  nm: n1(e.distanceFromPositionNm, locale),
                })})`}
              </span>
              <div className="cx-note">{localizeEliminatedReasons(e, res, locale).join(' · ')}</div>
            </li>
          ))}
        </ul>
        {res.eliminated.length > 8 ? (
          <div className="cx-row">
            <button
              type="button"
              className="cx-btn"
              data-testid="toggle-eliminated"
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll
                ? pickLocaleText({ tr: 'Daha az göster', en: 'Show fewer' }, locale)
                : pickLocaleText(
                    {
                      tr: `Tümünü göster (${res.eliminated.length})`,
                      en: `Show all (${res.eliminated.length})`,
                    },
                    locale
                  )}
            </button>
          </div>
        ) : null}
        <Note>{t('screens.diversion.depthFootnote', { reqDepth: n2(res.requiredDepthM, locale) })}</Note>
      </Section>
    </ScreenRoot>
  );
};
