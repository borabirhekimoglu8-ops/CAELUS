/**
 * PDA (Proforma Disbursement Account) / FDA (Final Disbursement Account) — saf, deterministik.
 *
 * Kalem tutarı = Sabit + (GT × GT çarpanı × €/GT) + (Birim sayısı × €/birim)
 *
 * ÖNEMLİ: Buradaki katsayılar RESMİ TARİFE DEĞİLDİR. "Referans tarife" olarak etiketlenmiş,
 * düzenlenebilir başlangıç değerleridir; gerçek liman tarifesiyle değiştirilmelidir.
 */

import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';

export const REFERENCE_TARIFF_LABEL_TR = 'Reference tariff — replace with official port tariff';
/** Referans tablonun tarihi (kayıt tazeliği için). */
export const REFERENCE_TARIFF_AS_OF_ISO = '2026-11-01T00:00:00Z';

export type ChargeId =
  | 'port_tonnage'
  | 'pilotage'
  | 'towage'
  | 'mooring'
  | 'berth'
  | 'agency'
  | 'passport_visa'
  | 'waste'
  | 'passenger_fee';

export interface ChargeCoefficients {
  id: ChargeId;
  labelTr: string;
  fixedEur: number;
  /** €/GT (GT çarpanıyla birlikte uygulanır). */
  perGtEur: number;
  /** GT çarpanı: ör. rıhtım için faturalanan saat sayısı. */
  gtFactor: number;
  perUnitEur: number;
  units: number;
  unitLabelTr: string;
  /** Kalemin ne olduğunu açıklayan kısa not. */
  noteTr: string;
}

export interface ProformaContext {
  grossTonnage: number;
  paxOnBoard: number;
  /** Rıhtımda kalış (dk) — saat başı faturalama için yukarı yuvarlanır. */
  stayMin: number;
}

/** Referans katsayılar (bağlama göre birim sayıları türetilir). */
export function defaultChargeCoefficients(ctx: ProformaContext): ChargeCoefficients[] {
  const gt = Math.max(0, ctx.grossTonnage);
  const tugs = gt < 500 ? 0 : gt < 5000 ? 1 : 2;
  const billedHours = Math.max(1, Math.ceil(Math.max(0, ctx.stayMin) / 60));
  return [
    {
      id: 'port_tonnage',
      labelTr: pickLocaleText({ tr: 'Liman / tonaj resmi', en: 'Port & tonnage dues' }),
      fixedEur: 0,
      perGtEur: 0.1,
      gtFactor: 1,
      perUnitEur: 0,
      units: 0,
      unitLabelTr: '—',
      noteTr: pickLocaleText({
        tr: 'Gros tonaj üzerinden uğrak başına.',
        en: 'Per port call based on gross tonnage.',
      }),
    },
    {
      id: 'pilotage',
      labelTr: pickLocaleText({ tr: 'Pilotaj', en: 'Pilotage' }),
      fixedEur: 0,
      perGtEur: 0.02,
      gtFactor: 1,
      perUnitEur: 45,
      units: 2,
      unitLabelTr: pickLocaleText({ tr: 'işlem (giriş + çıkış)', en: 'moves (in + out)' }),
      noteTr: pickLocaleText({
        tr: 'Giriş ve çıkış için iki pilotaj işlemi.',
        en: 'Two pilotage movements for arrival and departure.',
      }),
    },
    {
      id: 'towage',
      labelTr: pickLocaleText({ tr: 'Römorkör', en: 'Towage' }),
      fixedEur: 0,
      perGtEur: 0,
      gtFactor: 1,
      perUnitEur: 160,
      units: tugs,
      unitLabelTr: pickLocaleText({ tr: 'römorkör', en: 'tug(s)' }),
      noteTr: pickLocaleText({
        tr: 'Varsayılan römorkör sayısı GT sınırına göre (<500: 0, <5.000: 1, diğer: 2) — düzenleyin.',
        en: 'Default tug count by GT band (<500: 0, <5,000: 1, else: 2) — edit as required.',
      }),
    },
    {
      id: 'mooring',
      labelTr: pickLocaleText({ tr: 'Palamar / halat', en: 'Mooring / linesmen' }),
      fixedEur: 0,
      perGtEur: 0.005,
      gtFactor: 1,
      perUnitEur: 30,
      units: 2,
      unitLabelTr: pickLocaleText({ tr: 'işlem (alma + çözme)', en: 'ops (moor + unmoor)' }),
      noteTr: pickLocaleText({ tr: 'Palamar alma ve çözme.', en: 'Mooring and unmooring.' }),
    },
    {
      id: 'berth',
      labelTr: pickLocaleText({ tr: 'Rıhtım', en: 'Berthage / wharfage' }),
      fixedEur: 0,
      perGtEur: 0.0035,
      gtFactor: billedHours,
      perUnitEur: 0,
      units: 0,
      unitLabelTr: '—',
      noteTr: pickLocaleText({
        tr: 'GT × faturalanan saat × €/GT-saat. Kalış yukarı yuvarlanır (en az 1 saat).',
        en: 'GT × billed hours × €/GT-hr. Stay is rounded up (minimum 1 hour).',
      }),
    },
    {
      id: 'agency',
      labelTr: pickLocaleText({ tr: 'Acente', en: 'Agency fee' }),
      fixedEur: 120,
      perGtEur: 0.02,
      gtFactor: 1,
      perUnitEur: 0,
      units: 0,
      unitLabelTr: '—',
      noteTr: pickLocaleText({
        tr: 'Sabit hizmet bedeli + GT bazlı pay.',
        en: 'Fixed agency fee + GT-based component.',
      }),
    },
    {
      id: 'passport_visa',
      labelTr: pickLocaleText({ tr: 'Pasaport / vize hizmeti', en: 'Passport / visa clearance' }),
      fixedEur: 0,
      perGtEur: 0,
      gtFactor: 1,
      perUnitEur: 0.4,
      units: Math.max(0, Math.round(ctx.paxOnBoard)),
      unitLabelTr: pickLocaleText({ tr: 'yolcu', en: 'pax' }),
      noteTr: pickLocaleText({
        tr: 'Yolcu başına sınır kontrol hizmeti.',
        en: 'Border clearance handling per passenger.',
      }),
    },
    {
      id: 'waste',
      labelTr: pickLocaleText({ tr: 'Atık', en: 'Waste reception' }),
      fixedEur: 40,
      perGtEur: 0,
      gtFactor: 1,
      perUnitEur: 0,
      units: 0,
      unitLabelTr: '—',
      noteTr: pickLocaleText({
        tr: 'Uğrak başına sabit atık teslim bedeli.',
        en: 'Fixed MARPOL waste reception fee per call.',
      }),
    },
    {
      id: 'passenger_fee',
      labelTr: pickLocaleText({ tr: 'Yolcu ücreti', en: 'Passenger terminal fee' }),
      fixedEur: 0,
      perGtEur: 0,
      gtFactor: 1,
      perUnitEur: 1.2,
      units: Math.max(0, Math.round(ctx.paxOnBoard)),
      unitLabelTr: pickLocaleText({ tr: 'yolcu', en: 'pax' }),
      noteTr: pickLocaleText({
        tr: 'Yolcu başına liman yolcu ücreti.',
        en: 'Port passenger terminal fee per passenger.',
      }),
    },
  ];
}

export interface ChargeLine {
  id: ChargeId;
  labelTr: string;
  coefficients: ChargeCoefficients;
  grossTonnage: number;
  /** Faturalanan GT = GT × GT çarpanı. */
  billedGt: number;
  gtPart: number;
  unitPart: number;
  fixedPart: number;
  amountEur: number;
  /** İnsan okunur, sayıları yerine konmuş formül. */
  formulaTr: string;
}

export interface Proforma {
  grossTonnage: number;
  lines: ChargeLine[];
  totalEur: number;
}

function n(x: number): string {
  return x.toLocaleString(getActiveIntlLocale(), { maximumFractionDigits: 4 });
}

export function computeChargeLine(c: ChargeCoefficients, grossTonnage: number): ChargeLine {
  const gt = Math.max(0, grossTonnage);
  const billedGt = gt * c.gtFactor;
  const gtPart = billedGt * c.perGtEur;
  const unitPart = c.units * c.perUnitEur;
  // Exact order matches Board Pack Excel formula (B + C*D*E + F*G).
  const amountEur = c.fixedEur + gt * c.gtFactor * c.perGtEur + c.units * c.perUnitEur;
  const parts: string[] = [];
  if (c.fixedEur) {
    parts.push(`${n(c.fixedEur)} ${pickLocaleText({ tr: 'sabit', en: 'fixed' })}`);
  }
  if (c.perGtEur) parts.push(`${n(gt)} GT${c.gtFactor !== 1 ? ` × ${n(c.gtFactor)}` : ''} × ${n(c.perGtEur)} €/GT`);
  if (c.perUnitEur && c.units) parts.push(`${n(c.units)} ${c.unitLabelTr} × ${n(c.perUnitEur)} €`);
  return {
    id: c.id,
    labelTr: c.labelTr,
    coefficients: c,
    grossTonnage: gt,
    billedGt,
    gtPart,
    unitPart,
    fixedPart: c.fixedEur,
    amountEur,
    formulaTr: parts.length
      ? `${parts.join(' + ')} = ${n(amountEur)} €`
      : pickLocaleText({ tr: 'Tutar yok = 0 €', en: 'No charge = 0 €' }),
  };
}

export function computeProforma(
  grossTonnage: number,
  coefficients: readonly ChargeCoefficients[]
): Proforma {
  const lines = coefficients.map((c) => computeChargeLine(c, grossTonnage));
  const totalEur = lines.reduce((s, l) => s + l.amountEur, 0);
  return { grossTonnage: Math.max(0, grossTonnage), lines, totalEur };
}

/* -------------------------------------------------------------------------- */
/*  FDA — gerçekleşen ve varyans                                              */
/* -------------------------------------------------------------------------- */

export interface VarianceLine {
  id: ChargeId;
  labelTr: string;
  pdaEur: number;
  /** null: gerçekleşen girilmedi. */
  fdaEur: number | null;
  varianceEur: number | null;
  /** (FDA − PDA) / PDA × 100; PDA 0 ise null. */
  variancePct: number | null;
}

export interface FinalAccount {
  lines: VarianceLine[];
  enteredCount: number;
  totalLines: number;
  pdaTotalEur: number;
  /** Yalnızca gerçekleşen girilen kalemlerin PDA toplamı (karşılaştırma tabanı). */
  pdaComparableEur: number;
  fdaTotalEur: number;
  varianceTotalEur: number;
  variancePctTotal: number | null;
  /** Tüm kalemler girilmişse true; aksi hâlde kısmi karşılaştırma. */
  complete: boolean;
  eurTry: number | null;
  fdaTotalTry: number | null;
  pdaTotalTry: number | null;
}

export function computeFinalAccount(
  proforma: Proforma,
  actuals: Partial<Record<ChargeId, number | null>>,
  eurTry?: number | null
): FinalAccount {
  const lines: VarianceLine[] = proforma.lines.map((l) => {
    const a = actuals[l.id];
    const has = typeof a === 'number' && Number.isFinite(a);
    const fda = has ? (a as number) : null;
    const v = fda === null ? null : fda - l.amountEur;
    return {
      id: l.id,
      labelTr: l.labelTr,
      pdaEur: l.amountEur,
      fdaEur: fda,
      varianceEur: v,
      variancePct: v === null || l.amountEur === 0 ? null : (v / l.amountEur) * 100,
    };
  });
  const entered = lines.filter((l) => l.fdaEur !== null);
  const pdaComparable = entered.reduce((s, l) => s + l.pdaEur, 0);
  const fdaTotal = entered.reduce((s, l) => s + (l.fdaEur as number), 0);
  const varianceTotal = fdaTotal - pdaComparable;
  const rate = typeof eurTry === 'number' && Number.isFinite(eurTry) && eurTry > 0 ? eurTry : null;
  return {
    lines,
    enteredCount: entered.length,
    totalLines: lines.length,
    pdaTotalEur: proforma.totalEur,
    pdaComparableEur: pdaComparable,
    fdaTotalEur: fdaTotal,
    varianceTotalEur: varianceTotal,
    variancePctTotal: pdaComparable === 0 ? null : (varianceTotal / pdaComparable) * 100,
    complete: entered.length === lines.length,
    eurTry: rate,
    fdaTotalTry: rate === null ? null : fdaTotal * rate,
    pdaTotalTry: rate === null ? null : proforma.totalEur * rate,
  };
}
