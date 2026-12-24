import React, { useEffect, useMemo, useState } from 'react';
import { useFinding } from '../finding';
import { OPERATION_FINDINGS } from './findings';
import { pickLocaleText, useI18n, type CaelusLocale } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  NumberField,
  Pill,
  ScreenRoot,
  Section,
  SliderField,
} from '../../ui/primitives';
import {
  computeFinalAccount,
  type ChargeId,
  type ChargeLine,
  type FinalAccount,
  type VarianceLine,
} from '../../engines/operations/portCharges';
import type { CalcEvidence } from '../../platform/types';
import {
  fmtLocaleEur,
  fmtLocalePct,
  fmtLocaleSignedEur,
  localizeChargeLine,
  localizeOpsVesselLabel,
  localizeReferenceTariffLabel,
} from '../screenLocale';
import { FormGrid, OptionalNumberField, referenceTariffProvenance } from './shared';
import { defaultPdaParams, n0, n1, runPda, type PdaParams } from './scenarios';

const parseAmount = (t: string | undefined): number | null => {
  if (t === undefined || t.trim() === '') return null;
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  const m = Number(t.replace(',', '.'));
  if (/,/.test(t)) return Number.isFinite(n) ? n : null;
  return Number.isFinite(m) ? m : null;
};

export function lineEvidence(
  l: ChargeLine,
  v: VarianceLine | undefined,
  locale?: CaelusLocale
): CalcEvidence {
  const c = l.coefficients;
  const loc = localizeChargeLine(l, locale);
  const refLabel = localizeReferenceTariffLabel(locale);
  return {
    titleTr: pickLocaleText(
      { tr: `${loc.label} — proforma hesabı`, en: `${loc.label} — proforma calculation` },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Tutar = Sabit + (GT × GT çarpanı × €/GT) + (Birim sayısı × €/birim)',
        en: 'Amount = Fixed + (GT × GT factor × €/GT) + (Units × €/unit)',
      },
      locale
    ),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Gros tonaj (GT)', en: 'Gross tonnage (GT)' }, locale), value: l.grossTonnage },
      { labelTr: pickLocaleText({ tr: 'Sabit', en: 'Fixed' }, locale), value: c.fixedEur, unit: '€' },
      { labelTr: pickLocaleText({ tr: 'GT çarpanı', en: 'GT factor' }, locale), value: c.gtFactor },
      { labelTr: '€/GT', value: c.perGtEur, unit: '€' },
      {
        labelTr: pickLocaleText(
          { tr: `Birim sayısı (${loc.unitLabel})`, en: `Units (${loc.unitLabel})` },
          locale
        ),
        value: c.units,
      },
      {
        labelTr: pickLocaleText({ tr: '€/birim', en: '€/unit' }, locale),
        value: c.perUnitEur,
        unit: '€',
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'GT payı', en: 'GT component' }, locale),
        expression: pickLocaleText({ tr: 'GT × çarpan × €/GT', en: 'GT × factor × €/GT' }, locale),
        value: `${n1(l.gtPart, locale)} €`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Birim payı', en: 'Unit component' }, locale),
        expression: pickLocaleText({ tr: 'birim × €/birim', en: 'units × €/unit' }, locale),
        value: `${n1(l.unitPart, locale)} €`,
      },
      ...(v && v.fdaEur !== null
        ? [
            {
              labelTr: pickLocaleText({ tr: 'Gerçekleşen (FDA)', en: 'Actual (FDA)' }, locale),
              expression: pickLocaleText({ tr: 'girilen', en: 'entered' }, locale),
              value: `${n1(v.fdaEur, locale)} €`,
            },
          ]
        : []),
      ...(v && v.varianceEur !== null
        ? [
            {
              labelTr: pickLocaleText({ tr: 'Varyans', en: 'Variance' }, locale),
              expression: 'FDA − PDA',
              value: `${n1(v.varianceEur, locale)} €`,
            },
          ]
        : []),
    ],
    resultLabelTr: pickLocaleText({ tr: 'Kalem tutarı (PDA)', en: 'Line amount (PDA)' }, locale),
    resultValue: `${n1(l.amountEur, locale)} €`,
    basisTr: `${refLabel}. ${loc.note}`,
  };
}

export const PdaFdaScreen: React.FC = () => {
  const { t: tr, locale, intlLocale } = useI18n();
  const ctx = useBaseCaelus();
  const [p, setP] = useState<PdaParams>(() => defaultPdaParams(ctx));
  const [actualText, setActualText] = useState<Partial<Record<ChargeId, string>>>({});
  const [rate, setRate] = useState<number | null>(null);

  useEffect(() => {
    setP(defaultPdaParams(ctx));
  }, [ctx.vessel?.imo, ctx.route?.origin.unlocode, ctx.route?.destination.unlocode]);

  const run = useMemo(() => runPda(ctx, p), [ctx, p]);
  const actuals = useMemo(() => {
    const out: Partial<Record<ChargeId, number | null>> = {};
    (Object.keys(actualText) as ChargeId[]).forEach((k) => {
      out[k] = parseAmount(actualText[k]);
    });
    return out;
  }, [actualText]);
  const fa: FinalAccount = useMemo(
    () => computeFinalAccount(run.proforma, actuals, rate),
    [run.proforma, actuals, rate]
  );
  const varOf = (id: ChargeId) => fa.lines.find((x) => x.id === id);

  const refProv = referenceTariffProvenance(locale);
  const refLabel = localizeReferenceTariffLabel(locale);
  const vesselLabel = localizeOpsVesselLabel(run.vessel, locale);
  const say = OPERATION_FINDINGS[locale].pda;
  const entered = `${fa.enteredCount} / ${fa.totalLines}`;
  const gap = fmtLocaleEur(Math.abs(fa.varianceTotalEur), locale);
  useFinding(
    run.vessel.isDefault
      ? { title: say.noShip, lead: say.noShipLead }
      : { title: say.cost(fmtLocaleEur(fa.pdaTotalEur, locale)), lead: fa.enteredCount === 0 ? say.estimate : fa.varianceTotalEur > 0 ? say.over(gap, entered) : say.under(gap, entered) }
  );
  const totalEvidence: CalcEvidence = {
    titleTr: pickLocaleText({ tr: 'PDA toplamı ve varyans', en: 'PDA total & variance' }, locale),
    formulaTr: pickLocaleText(
      {
        tr: 'PDA = Σ kalem tutarları · Varyans = FDA − PDA (yalnızca FDA girilen kalemler)',
        en: 'PDA = Σ line amounts · Variance = FDA − PDA (for lines with FDA entered)',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Gros tonaj (GT)', en: 'Gross tonnage (GT)' }, locale),
        value: run.proforma.grossTonnage,
      },
      {
        labelTr: pickLocaleText({ tr: 'Tarife ölçeği', en: 'Tariff scale' }, locale),
        value: p.tariffScalePct,
        unit: '%',
      },
      {
        labelTr: pickLocaleText({ tr: 'FDA girilen kalem', en: 'Lines with FDA entered' }, locale),
        value: `${fa.enteredCount} / ${fa.totalLines}`,
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'PDA toplamı', en: 'Total PDA' }, locale),
        expression: pickLocaleText({ tr: 'Σ kalem', en: 'Σ lines' }, locale),
        value: `${n1(fa.pdaTotalEur, locale)} €`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Karşılaştırılan PDA', en: 'Comparable PDA' }, locale),
        expression: pickLocaleText(
          { tr: 'girilen kalemlerin PDA toplamı', en: 'PDA sum of entered lines' },
          locale
        ),
        value: `${n1(fa.pdaComparableEur, locale)} €`,
      },
      {
        labelTr: pickLocaleText({ tr: 'FDA toplamı', en: 'Total FDA' }, locale),
        expression: pickLocaleText({ tr: 'Σ girilen FDA', en: 'Σ entered FDA' }, locale),
        value: `${n1(fa.fdaTotalEur, locale)} €`,
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Varyans', en: 'Variance' }, locale),
    resultValue:
      fa.enteredCount === 0
        ? pickLocaleText({ tr: 'FDA girilmedi', en: 'No FDA entered' }, locale)
        : `${n1(fa.varianceTotalEur, locale)} €`,
    basisTr: refLabel,
  };

  const setActual = (id: ChargeId, val: string) => setActualText((prev) => ({ ...prev, [id]: val }));

  return (
    <ScreenRoot testId="screen-pda_fda">
      <Section
        title={tr('screens.pdaFda.title')}
        subtitle={pickLocaleText(
          {
            tr: `${vesselLabel} · ${n0(run.proforma.grossTonnage, 'tr')} GT · ${n0(run.paxOnBoard, 'tr')} yolcu`,
            en: `${vesselLabel} · ${n0(run.proforma.grossTonnage, 'en')} GT · ${n0(run.paxOnBoard, 'en')} pax`,
          },
          locale
        )}
      >
        <div data-testid="tariff-label">
          <Pill tone="warn">{refLabel}</Pill>
        </div>
        <Note>{tr('screens.pdaFda.tariffNote')}</Note>
        <FormGrid>
          <SliderField
            label={pickLocaleText({ tr: 'Tarife ölçeği', en: 'Tariff scale' }, locale)}
            value={p.tariffScalePct}
            min={50}
            max={250}
            step={5}
            unit="%"
            onChange={(v) => setP((s) => ({ ...s, tariffScalePct: v }))}
          />
          <SliderField
            label={pickLocaleText({ tr: 'Doluluk', en: 'Load factor' }, locale)}
            value={p.loadFactorPct}
            min={0}
            max={100}
            unit="%"
            onChange={(v) => setP((s) => ({ ...s, loadFactorPct: v }))}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Rıhtımda kalış (dk)', en: 'Berth stay (min)' }, locale)}
            value={p.stayMin}
            min={1}
            max={2880}
            onChange={(v) => setP((s) => ({ ...s, stayMin: v }))}
          />
          <OptionalNumberField
            label={pickLocaleText(
              { tr: 'EUR/TRY kuru (kendi kurunuz)', en: 'EUR/TRY FX rate (your rate)' },
              locale
            )}
            value={rate}
            onChange={setRate}
            placeholder={tr('screens.pdaFda.ratePlaceholder')}
            testId="eurtry-rate"
          />
        </FormGrid>
      </Section>

      <div className="cx-stack-sm" aria-live="polite">
        <Kpis
          testId="pda-kpis"
          items={[
            {
              labelTr: pickLocaleText({ tr: 'PDA toplamı', en: 'Total PDA' }, locale),
              value: fmtLocaleEur(fa.pdaTotalEur, locale),
              sub:
                fa.pdaTotalTry === null
                  ? pickLocaleText({ tr: 'kur girilmedi', en: 'no FX rate entered' }, locale)
                  : `${n0(fa.pdaTotalTry, locale)} ₺`,
            },
            {
              labelTr: pickLocaleText({ tr: 'FDA (girilen)', en: 'FDA (entered)' }, locale),
              value: fa.enteredCount === 0 ? '—' : fmtLocaleEur(fa.fdaTotalEur, locale),
              sub: pickLocaleText(
                {
                  tr: `${fa.enteredCount}/${fa.totalLines} kalem`,
                  en: `${fa.enteredCount}/${fa.totalLines} items`,
                },
                locale
              ),
            },
            {
              labelTr: pickLocaleText({ tr: 'Varyans', en: 'Variance' }, locale),
              value: fa.enteredCount === 0 ? '—' : fmtLocaleSignedEur(fa.varianceTotalEur, locale),
              sub:
                fa.variancePctTotal === null
                  ? pickLocaleText({ tr: 'FDA girilmedi', en: 'No FDA entered' }, locale)
                  : fmtLocalePct(fa.variancePctTotal, 1, locale),
            },
          ]}
        />
        {fa.enteredCount > 0 && !fa.complete ? (
          <Note>{tr('screens.pdaFda.partialCompare', { count: fa.enteredCount })}</Note>
        ) : null}
        <FreshnessBadge provenance={refProv} evidence={totalEvidence} />
      </div>

      <Section
        title={tr('screens.pdaFda.itemsTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Gerçekleşen (FDA) tutarı girin; varyans anında hesaplanır.',
            en: 'Enter actual (FDA) disbursement figures to calculate live variances.',
          },
          locale
        )}
      >
        <DataTable<ChargeLine>
          testId="pda-table"
          caption={pickLocaleText({ tr: 'PDA kalemleri', en: 'PDA charge items' }, locale)}
          rows={run.proforma.lines}
          rowKey={(l) => l.id}
          rowProvenance={() => refProv}
          rowEvidence={(l) => lineEvidence(l, varOf(l.id), locale)}
          columns={[
            {
              key: 'k',
              headerTr: pickLocaleText({ tr: 'Kalem', en: 'Item' }, locale),
              widthPct: 32,
              render: (l) => {
                const loc = localizeChargeLine(l, locale);
                return (
                  <div style={{ overflowWrap: 'anywhere' }}>
                    <strong>{loc.label}</strong>
                    <div className="cx-note">{loc.formula}</div>
                  </div>
                );
              },
            },
            {
              key: 'pda',
              headerTr: 'PDA (€)',
              numeric: true,
              widthPct: 20,
              render: (l) => (
                <span className="cx-num" data-testid={`pda-${l.id}`}>
                  {n0(l.amountEur, locale)}
                </span>
              ),
            },
            {
              key: 'fda',
              headerTr: 'FDA (€)',
              numeric: true,
              widthPct: 26,
              render: (l) => {
                const loc = localizeChargeLine(l, locale);
                return (
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid={`fda-${l.id}`}
                    aria-label={pickLocaleText(
                      {
                        tr: `${loc.label} — gerçekleşen tutar (€)`,
                        en: `${loc.label} — actual amount (€)`,
                      },
                      locale
                    )}
                    value={actualText[l.id] ?? ''}
                    placeholder="—"
                    onChange={(e) => setActual(l.id, e.target.value)}
                    style={{ width: '100%', minWidth: 0, textAlign: 'right' }}
                  />
                );
              },
            },
            {
              key: 'var',
              headerTr: pickLocaleText({ tr: 'Fark (€)', en: 'Diff (€)' }, locale),
              numeric: true,
              widthPct: 22,
              render: (l) => {
                const v = varOf(l.id);
                return (
                  <span className="cx-num" data-testid={`var-${l.id}`}>
                    {v && v.varianceEur !== null ? fmtLocaleSignedEur(v.varianceEur, locale) : '—'}
                    {v && v.variancePct !== null ? (
                      <div className="cx-note">{fmtLocalePct(v.variancePct, 1, locale)}</div>
                    ) : null}
                  </span>
                );
              },
            },
          ]}
          footer={
            <tr>
              <td>
                <strong>{tr('screens.pdaFda.totalPda')}</strong>
              </td>
              <td className="num cx-num" data-testid="pda-total">
                <strong>{n0(fa.pdaTotalEur, locale)}</strong>
              </td>
              <td className="num cx-num">
                {fa.enteredCount === 0 ? '—' : n0(fa.fdaTotalEur, locale)}
              </td>
              <td className="num cx-num">
                {fa.enteredCount === 0 ? '—' : fmtLocaleSignedEur(fa.varianceTotalEur, locale)}
              </td>
            </tr>
          }
        />
      </Section>

      <Section title={tr('screens.pdaFda.tryTitle')}>
        {fa.eurTry === null ? (
          <Note>{tr('screens.pdaFda.noRateNote')}</Note>
        ) : (
          <div className="cx-stack-sm" data-testid="try-block">
            <div className="cx-num">
              {tr('screens.pdaFda.pdaTryLine', {
                amount: n0(fa.pdaTotalTry ?? 0, locale),
                rate: fa.eurTry.toLocaleString(intlLocale),
              })}
            </div>
            {fa.enteredCount > 0 ? (
              <div className="cx-num">
                {tr('screens.pdaFda.fdaTryLine', { amount: n0(fa.fdaTotalTry ?? 0, locale) })}
              </div>
            ) : null}
          </div>
        )}
      </Section>
    </ScreenRoot>
  );
};
