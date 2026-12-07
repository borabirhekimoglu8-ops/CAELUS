import React, { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import {
  DataTable,
  FreshnessBadge,
  fmtEur,
  fmtSignedEur,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
  SliderField,
} from '../../ui/primitives';
import {
  computeFinalAccount,
  REFERENCE_TARIFF_LABEL_TR,
  type ChargeId,
  type ChargeLine,
  type FinalAccount,
  type VarianceLine,
} from '../../engines/operations/portCharges';
import type { CalcEvidence } from '../../platform/types';
import { FormGrid, OptionalNumberField, referenceTariffProvenance } from './shared';
import { defaultPdaParams, n0, n1, runPda, type PdaParams } from './scenarios';
import { NumberField } from '../../ui/primitives';

const parseAmount = (t: string | undefined): number | null => {
  if (t === undefined || t.trim() === '') return null;
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  const m = Number(t.replace(',', '.'));
  // "1.250,50" (tr) ya da "1250.5" (nokta ondalık) biçimlerini kabul et.
  if (/,/.test(t)) return Number.isFinite(n) ? n : null;
  return Number.isFinite(m) ? m : null;
};

export function lineEvidence(l: ChargeLine, v: VarianceLine | undefined): CalcEvidence {
  const c = l.coefficients;
  return {
    titleTr: `${l.labelTr} — proforma hesabı`,
    formulaTr: 'Tutar = Sabit + (GT × GT çarpanı × €/GT) + (Birim sayısı × €/birim)',
    inputs: [
      { labelTr: 'Gros tonaj (GT)', value: l.grossTonnage },
      { labelTr: 'Sabit', value: c.fixedEur, unit: '€' },
      { labelTr: 'GT çarpanı', value: c.gtFactor },
      { labelTr: '€/GT', value: c.perGtEur, unit: '€' },
      { labelTr: `Birim sayısı (${c.unitLabelTr})`, value: c.units },
      { labelTr: '€/birim', value: c.perUnitEur, unit: '€' },
    ],
    steps: [
      { labelTr: 'GT payı', expression: 'GT × çarpan × €/GT', value: `${n1(l.gtPart)} €` },
      { labelTr: 'Birim payı', expression: 'birim × €/birim', value: `${n1(l.unitPart)} €` },
      ...(v && v.fdaEur !== null
        ? [{ labelTr: 'Gerçekleşen (FDA)', expression: 'girilen', value: `${n1(v.fdaEur)} €` }]
        : []),
      ...(v && v.varianceEur !== null
        ? [{ labelTr: 'Varyans', expression: 'FDA − PDA', value: `${n1(v.varianceEur)} €` }]
        : []),
    ],
    resultLabelTr: 'Kalem tutarı (PDA)',
    resultValue: `${n1(l.amountEur)} €`,
    basisTr: `${REFERENCE_TARIFF_LABEL_TR}. ${c.noteTr}`,
  };
}

export const PdaFdaScreen: React.FC = () => {
  const { t: tr } = useI18n();
  const ctx = useCaelus();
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

  const refProv = referenceTariffProvenance();
  const totalEvidence: CalcEvidence = {
    titleTr: 'PDA toplamı ve varyans',
    formulaTr: 'PDA = Σ kalem tutarları · Varyans = FDA − PDA (yalnızca FDA girilen kalemler)',
    inputs: [
      { labelTr: 'Gros tonaj (GT)', value: run.proforma.grossTonnage },
      { labelTr: 'Tarife ölçeği', value: p.tariffScalePct, unit: '%' },
      { labelTr: 'FDA girilen kalem', value: `${fa.enteredCount} / ${fa.totalLines}` },
    ],
    steps: [
      { labelTr: 'PDA toplamı', expression: 'Σ kalem', value: `${n1(fa.pdaTotalEur)} €` },
      { labelTr: 'Karşılaştırılan PDA', expression: 'girilen kalemlerin PDA toplamı', value: `${n1(fa.pdaComparableEur)} €` },
      { labelTr: 'FDA toplamı', expression: 'Σ girilen FDA', value: `${n1(fa.fdaTotalEur)} €` },
    ],
    resultLabelTr: 'Varyans',
    resultValue: fa.enteredCount === 0 ? 'FDA girilmedi' : `${n1(fa.varianceTotalEur)} €`,
    basisTr: REFERENCE_TARIFF_LABEL_TR,
  };

  const setActual = (id: ChargeId, t: string) => setActualText((prev) => ({ ...prev, [id]: t }));

  return (
    <ScreenRoot testId="screen-pda_fda">
      <Section
        title={tr('screens.pdaFda.title')}
        subtitle={`${run.vessel.labelTr} · ${n0(run.proforma.grossTonnage)} GT · ${n0(run.paxOnBoard)} yolcu`}
      >
        <div data-testid="tariff-label">
          <Pill tone="warn">{REFERENCE_TARIFF_LABEL_TR}</Pill>
        </div>
        <Note>
          {tr('screens.pdaFda.tariffNote')}
        </Note>
        <FormGrid>
          <SliderField
            label="Tarife ölçeği"
            value={p.tariffScalePct}
            min={50}
            max={250}
            step={5}
            unit="%"
            onChange={(v) => setP((s) => ({ ...s, tariffScalePct: v }))}
          />
          <SliderField
            label="Doluluk"
            value={p.loadFactorPct}
            min={0}
            max={100}
            unit="%"
            onChange={(v) => setP((s) => ({ ...s, loadFactorPct: v }))}
          />
          <NumberField
            label="Rıhtımda kalış (dk)"
            value={p.stayMin}
            min={1}
            max={2880}
            onChange={(v) => setP((s) => ({ ...s, stayMin: v }))}
          />
          <OptionalNumberField
            label="EUR/TRY kuru (kendi kurunuz)"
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
            { labelTr: 'PDA toplamı', value: fmtEur(fa.pdaTotalEur), sub: fa.pdaTotalTry === null ? 'kur girilmedi' : `${n0(fa.pdaTotalTry)} ₺` },
            {
              labelTr: 'FDA (girilen)',
              value: fa.enteredCount === 0 ? '—' : fmtEur(fa.fdaTotalEur),
              sub: `${fa.enteredCount}/${fa.totalLines} kalem`,
            },
            {
              labelTr: 'Varyans',
              value: fa.enteredCount === 0 ? '—' : fmtSignedEur(fa.varianceTotalEur),
              sub: fa.variancePctTotal === null ? 'FDA girilmedi' : `%${n1(fa.variancePctTotal)}`,
            },
          ]}
        />
        {fa.enteredCount > 0 && !fa.complete ? (
          <Note>{tr('screens.pdaFda.partialCompare', { count: fa.enteredCount })}</Note>
        ) : null}
        <FreshnessBadge provenance={refProv} evidence={totalEvidence} />
      </div>

      <Section title={tr('screens.pdaFda.itemsTitle')} subtitle="Gerçekleşen (FDA) tutarı girin; varyans anında hesaplanır.">
        <DataTable<ChargeLine>
          testId="pda-table"
          caption="PDA kalemleri"
          rows={run.proforma.lines}
          rowKey={(l) => l.id}
          rowProvenance={() => refProv}
          rowEvidence={(l) => lineEvidence(l, varOf(l.id))}
          columns={[
            {
              key: 'k',
              headerTr: 'Kalem',
              widthPct: 32,
              render: (l) => (
                <div style={{ overflowWrap: 'anywhere' }}>
                  <strong>{l.labelTr}</strong>
                  <div className="cx-note">{l.formulaTr}</div>
                </div>
              ),
            },
            {
              key: 'pda',
              headerTr: 'PDA (€)',
              numeric: true,
              widthPct: 20,
              render: (l) => <span className="cx-num" data-testid={`pda-${l.id}`}>{n0(l.amountEur)}</span>,
            },
            {
              key: 'fda',
              headerTr: 'FDA (€)',
              numeric: true,
              widthPct: 26,
              render: (l) => (
                <input
                  type="text"
                  inputMode="decimal"
                  data-testid={`fda-${l.id}`}
                  aria-label={`${l.labelTr} — gerçekleşen tutar (€)`}
                  value={actualText[l.id] ?? ''}
                  placeholder="—"
                  onChange={(e) => setActual(l.id, e.target.value)}
                  style={{ width: '100%', minWidth: 0, textAlign: 'right' }}
                />
              ),
            },
            {
              key: 'var',
              headerTr: 'Fark (€)',
              numeric: true,
              widthPct: 22,
              render: (l) => {
                const v = varOf(l.id);
                return (
                  <span className="cx-num" data-testid={`var-${l.id}`}>
                    {v && v.varianceEur !== null ? fmtSignedEur(v.varianceEur) : '—'}
                    {v && v.variancePct !== null ? (
                      <div className="cx-note">%{n1(v.variancePct)}</div>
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
                <strong>{n0(fa.pdaTotalEur)}</strong>
              </td>
              <td className="num cx-num">{fa.enteredCount === 0 ? '—' : n0(fa.fdaTotalEur)}</td>
              <td className="num cx-num">{fa.enteredCount === 0 ? '—' : fmtSignedEur(fa.varianceTotalEur)}</td>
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
                amount: n0(fa.pdaTotalTry ?? 0),
                rate: fa.eurTry.toLocaleString('tr-TR'),
              })}
            </div>
            {fa.enteredCount > 0 ? (
              <div className="cx-num">{tr('screens.pdaFda.fdaTryLine', { amount: n0(fa.fdaTotalTry ?? 0) })}</div>
            ) : null}
          </div>
        )}
      </Section>
    </ScreenRoot>
  );
};
