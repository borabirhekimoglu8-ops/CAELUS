import type { BaseContext, BoardSection, SheetCell } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import {
  LAYTIME_ASSUMPTION_TR,
  computeLaytime,
  fmtUsd,
  formatDuration,
  round2,
  round4,
  MIN_PER_DAY,
  type LaytimeInput,
} from './laytime';
import { LAYTIME_DEFAULT_SCENARIO } from './scenario';

export { LAYTIME_DEFAULT_SCENARIO };

const days4 = (min: number): number => round4(min / MIN_PER_DAY);

/**
 * Kurul bölümü: varsayılan ÖRNEK senaryonun üç gün esasına göre karşılaştırması.
 * Net sütunu canlı formüldür: ROUND(MAX(0,C−B)*D − MAX(0,B−C)*E, 2); satır no = rowIndex + 2.
 */
export function laytimeBoardSection(ctx: BaseContext): BoardSection {
  const now = ctx.now();
  const nowIso = now.toISOString().slice(0, 16);
  const base: LaytimeInput = {
    ...LAYTIME_DEFAULT_SCENARIO,
    claim: LAYTIME_DEFAULT_SCENARIO.claim
      ? { ...LAYTIME_DEFAULT_SCENARIO.claim, evaluationIso: nowIso }
      : null,
  };
  const variants: { labelTr: string; input: LaytimeInput }[] = [
    { labelTr: 'SHINC', input: { ...base, basis: 'SHINC', weatherWorking: false } },
    { labelTr: 'SHEX', input: { ...base, basis: 'SHEX', weatherWorking: false } },
    { labelTr: 'SHEX + WWD', input: { ...base, basis: 'SHEX', weatherWorking: true } },
  ];
  const results = variants.map((v) => ({ ...v, r: computeLaytime(v.input) }));

  const rows: SheetCell[][] = results.map(({ labelTr, r }, idx) => {
    const row = idx + 2;
    const allowed = days4(r.allowedMin);
    const counted = days4(r.countedMin);
    const dRate = r.demurrageRateUsdPerDay;
    const sRate = r.despatchRateUsdPerDay;
    const net = round2(Math.max(0, counted - allowed) * dRate - Math.max(0, allowed - counted) * sRate);
    return [
      labelTr,
      allowed,
      counted,
      dRate,
      sRate,
      {
        formula: `ROUND(MAX(0,C${row}-B${row})*D${row}-MAX(0,B${row}-C${row})*E${row},2)`,
        result: net,
      },
    ];
  });

  const main = results[2].r;
  const tb = main.timeBar;
  return {
    id: 'laytime_summary',
    titleTr: 'Laytime ve Demurrage özeti',
    summaryTr: `Örnek senaryoda (${LAYTIME_ASSUMPTION_TR.toLowerCase()}) SHEX + WWD esasına göre net tutar ${fmtUsd(main.netUsd)}; demurrage süresi ${formatDuration(main.demurrageMin)}. Referans hesap — charter-party hükümlerine göre doğrulanmalı.`,
    kpis: [
      { labelTr: 'Net tutar (SHEX + WWD)', valueText: fmtUsd(main.netUsd) },
      { labelTr: 'Demurrage süresi', valueText: formatDuration(main.demurrageMin) },
      { labelTr: 'Talep süresi', valueText: tb ? tb.messageTr : '—' },
    ],
    table: {
      headersTr: [
        'Gün esası',
        'İzin verilen (gün)',
        'Sayılan (gün)',
        'Demurrage ($/gün)',
        'Despatch ($/gün)',
        'Net (USD)',
      ],
      rows,
      numericColumns: [1, 2, 3, 4, 5],
      columnFormats: { 1: '0.0000', 2: '0.0000', 3: '#,##0', 4: '#,##0', 5: '#,##0.00' },
    },
    provenance: modelProvenance(`Laytime örnek senaryo — ${LAYTIME_ASSUMPTION_TR}`, now, 60),
  };
}
