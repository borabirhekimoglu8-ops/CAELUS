import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';
import type { BaseContext, BoardSection, BriefingItem } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { computeTierPricing } from '../../engines/commercial/pricing';
import { simulateCampaign } from '../../engines/commercial/campaign';
import { computeSegments, defaultSegmentWeights } from '../../engines/commercial/segments';
import { computeOnboard, defaultOnboardAssumptions } from '../../engines/commercial/onboard';
import {
  fmtLocalePct,
  localizeSegmentName,
  localizeTierName,
} from '../screenLocale';
import { commercialBaseFrom, REL_MODEL, REL_REFERENCE } from './shared';

const nf = (n: number, d = 0) =>
  n.toLocaleString(getActiveIntlLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });

export function commercialBoardSections(ctx: BaseContext): BoardSection[] {
  const now = ctx.now();
  const base = commercialBaseFrom(ctx);
  const prov = modelProvenance(
    pickLocaleText({
      tr: 'Ticari Fiyatlama ve Yan Gelir Motoru',
      en: 'Commercial Pricing & Ancillary Revenue Engine',
    }),
    now,
    REL_MODEL
  );

  // 1) 4-tier dynamic pricing table (live Excel formulas)
  const pricing = computeTierPricing({
    capacity: base.paxCapacity,
    baseFareEur: base.fareEur,
    tierCount: 4,
    elasticity: 1.15,
    expectedLoadFactorPct: base.loadPct,
    protection: true,
  });
  const annualRev = Math.round(pricing.totalRevenueEur * base.sailingsPerYear);
  const annualGain = Math.round(pricing.gainEur * base.sailingsPerYear);
  const pLast = pricing.tiers.length + 1;
  const pRows = pricing.tiers.map((t, i) => {
    const r = i + 2;
    const seat = Number(t.seats.toFixed(1));
    const price = Number(t.priceEur.toFixed(2));
    const rev = Number((price * seat).toFixed(2));
    return { t, r, seat, price, rev };
  });
  const totSeats = Number(pRows.reduce((a, x) => a + x.seat, 0).toFixed(1));
  const totRev = Number(pRows.reduce((a, x) => a + x.rev, 0).toFixed(2));

  const pricingSection: BoardSection = {
    id: 'commercial-dynamic-pricing',
    titleTr: pickLocaleText({
      tr: 'Dinamik fiyatlama kademeleri',
      en: 'Dynamic pricing tiers',
    }),
    summaryTr: pickLocaleText({
      tr: `4 kademeli tarife tek fiyatlı modele göre yıllık ${nf(annualGain)} € ek gelir (${nf(pricing.gainPct, 1)}%) öngörüyor.`,
      en: `4-tier dynamic pricing projects ${nf(annualGain)} € annual uplift (${nf(pricing.gainPct, 1)}%) versus single-fare pricing.`,
    }),
    kpis: [
      {
        labelTr: pickLocaleText({ tr: 'Ort. dinamik bilet', en: 'Avg. dynamic fare' }),
        valueText: `${nf(pricing.avgTicketEur, 2)} €`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Yıllık dinamik gelir', en: 'Annual dynamic revenue' }),
        valueText: `${nf(annualRev)} €`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Tek fiyata göre kazanım', en: 'Uplift vs. flat fare' }),
        valueText: `${nf(annualGain)} €`,
      },
    ],
    table: {
      headersTr: [
        pickLocaleText({ tr: 'Kademe', en: 'Tier' }),
        pickLocaleText({ tr: 'Bilet (€)', en: 'Fare (€)' }),
        pickLocaleText({ tr: 'Beklenen koltuk/sefer', en: 'Expected seats/sailing' }),
        pickLocaleText({ tr: 'Sefer geliri (€)', en: 'Sailing revenue (€)' }),
      ],
      rows: [
        ...pRows.map(({ t, r, seat, price, rev }) => [
          localizeTierName(t.nameTr),
          price,
          seat,
          { formula: `ROUND(B${r}*C${r},2)`, result: rev },
        ]),
        [
          pickLocaleText({ tr: 'Toplam (sefer başı)', en: 'Total (per sailing)' }),
          {
            formula: `IF(SUM(C2:C${pLast})=0,0,ROUND(SUM(D2:D${pLast})/SUM(C2:C${pLast}),2))`,
            result: totSeats === 0 ? 0 : Number((totRev / totSeats).toFixed(2)),
          },
          { formula: `SUM(C2:C${pLast})`, result: totSeats },
          { formula: `SUM(D2:D${pLast})`, result: totRev },
        ],
      ],
      numericColumns: [1, 2, 3],
      columnFormats: { 1: '#,##0.00', 2: '#,##0.0', 3: '#,##0.00' },
    },
    provenance: prov,
  };

  // 2) Passenger segmentation (live formulas: passengers * fare)
  const totalPax = ctx.commercial.totalAnnualPassengers;
  const seg = computeSegments({
    totalAnnualPassengers: totalPax,
    avgFareEur: base.fareEur,
    weights: defaultSegmentWeights(),
  });
  const sLast = seg.rows.length + 1;
  const sRows = seg.rows.map((row, i) => {
    const r = i + 2;
    const share = Number(row.sharePct.toFixed(1));
    const pax = Math.round(totalPax * (share / 100));
    const fare = Number(row.paidFareEur.toFixed(2));
    const rev = Math.round(pax * fare);
    return { row, r, share, pax, fare, rev };
  });

  const segSection: BoardSection = {
    id: 'commercial-segments',
    titleTr: pickLocaleText({ tr: 'Yolcu segmentasyonu', en: 'Passenger segmentation' }),
    summaryTr: pickLocaleText({
      tr: `${nf(totalPax)} yıllık yolcunun 7 segmentte gelir katkısı (yıllık ${nf(seg.revenueSumEur)} €).`,
      en: `Revenue mix of ${nf(totalPax)} annual passengers across 7 segments (${nf(seg.revenueSumEur)} €/yr).`,
    }),
    kpis: [
      { labelTr: pickLocaleText({ tr: 'Yıllık yolcu', en: 'Annual passengers' }), valueText: nf(totalPax) },
      {
        labelTr: pickLocaleText({ tr: 'Ort. ödeme istekliliği', en: 'Avg. willingness to pay' }),
        valueText: `${nf(seg.avgWtpEur, 2)} €`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Toplam segment geliri', en: 'Total segment revenue' }),
        valueText: `${nf(seg.revenueSumEur)} €`,
      },
    ],
    table: {
      headersTr: [
        pickLocaleText({ tr: 'Segment', en: 'Segment' }),
        pickLocaleText({ tr: 'Pay (%)', en: 'Share (%)' }),
        pickLocaleText({ tr: 'Yolcu', en: 'Passengers' }),
        pickLocaleText({ tr: 'Ort. bilet (€)', en: 'Avg. fare (€)' }),
        pickLocaleText({ tr: 'Gelir (€)', en: 'Revenue (€)' }),
      ],
      rows: [
        ...sRows.map(({ row, r, share, pax, fare, rev }) => [
          localizeSegmentName(row.id),
          share,
          pax,
          fare,
          { formula: `ROUND(C${r}*D${r},0)`, result: rev },
        ]),
        [
          pickLocaleText({ tr: 'Toplam', en: 'Total' }),
          {
            formula: `SUM(B2:B${sLast})`,
            result: Number(sRows.reduce((a, x) => a + x.share, 0).toFixed(1)),
          },
          { formula: `SUM(C2:C${sLast})`, result: sRows.reduce((a, x) => a + x.pax, 0) },
          '',
          { formula: `SUM(E2:E${sLast})`, result: sRows.reduce((a, x) => a + x.rev, 0) },
        ],
      ],
      numericColumns: [1, 2, 3, 4],
      columnFormats: { 1: '0.0', 2: '#,##0', 3: '#,##0.00', 4: '#,##0' },
    },
    provenance: modelProvenance(
      pickLocaleText({ tr: 'Yolcu Segmentasyon Modeli', en: 'Passenger Segmentation Model' }),
      now,
      REL_REFERENCE
    ),
  };

  // 3) Onboard ancillary revenue (RevPAX) table
  const onboard = computeOnboard({ passengers: totalPax, assumptions: defaultOnboardAssumptions() });
  const oLast = onboard.rows.length + 1;
  const oRows = onboard.rows.map((row, i) => {
    const r = i + 2;
    const rp =
      Math.round(((row.penetrationPct / 100) * row.basketEur * (row.grossMarginPct / 100)) * 100 + 1e-9) / 100;
    return { row, r, rp };
  });
  const onboardSection: BoardSection = {
    id: 'commercial-onboard-revpax',
    titleTr: pickLocaleText({
      tr: 'Gemi içi yan gelir (RevPAX)',
      en: 'Onboard ancillary revenue (RevPAX)',
    }),
    summaryTr: pickLocaleText({
      tr: `Yolcu başı net yan gelir ${nf(onboard.revPaxEur, 2)} €, yıllık net katkı ${nf(onboard.netTotalEur)} € (varsayım).`,
      en: `Net ancillary revenue ${nf(onboard.revPaxEur, 2)} € per passenger, annual net contribution ${nf(onboard.netTotalEur)} € (assumption).`,
    }),
    kpis: [
      {
        labelTr: pickLocaleText({ tr: 'RevPAX (net)', en: 'RevPAX (net)' }),
        valueText: `${nf(onboard.revPaxEur, 2)} €`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Yıllık net yan gelir', en: 'Annual net ancillary' }),
        valueText: `${nf(onboard.netTotalEur)} €`,
      },
    ],
    table: {
      headersTr: [
        pickLocaleText({ tr: 'Kalem', en: 'Category' }),
        pickLocaleText({ tr: 'Penetrasyon (%)', en: 'Penetration (%)' }),
        pickLocaleText({ tr: 'Sepet (€)', en: 'Basket (€)' }),
        pickLocaleText({ tr: 'Brüt marj (%)', en: 'Gross margin (%)' }),
        pickLocaleText({ tr: 'RevPAX (€)', en: 'RevPAX (€)' }),
      ],
      rows: [
        ...oRows.map(({ row, r, rp }) => [
          row.nameTr,
          row.penetrationPct,
          row.basketEur,
          row.grossMarginPct,
          { formula: `ROUND(B${r}/100*C${r}*D${r}/100,2)`, result: rp },
        ]),
        [
          pickLocaleText({ tr: 'Toplam RevPAX', en: 'Total RevPAX' }),
          '',
          '',
          '',
          {
            formula: `SUM(E2:E${oLast})`,
            result: Number(oRows.reduce((a, x) => a + x.rp, 0).toFixed(2)),
          },
        ],
      ],
      numericColumns: [1, 2, 3, 4],
      columnFormats: { 1: '0.0', 2: '#,##0.00', 3: '0.0', 4: '#,##0.00' },
    },
    provenance: modelProvenance(
      pickLocaleText({
        tr: 'Gemi İçi Yan Gelir Varsayımı',
        en: 'Onboard Ancillary Revenue Assumption',
      }),
      now,
      REL_REFERENCE
    ),
  };

  // 4) Campaign summary
  const camp = simulateCampaign({
    typeId: 'early',
    discountPct: 12,
    segmentSharePct: 30,
    elasticity: 1.4,
    capacity: base.paxCapacity,
    baseFareEur: base.fareEur,
    expectedLoadFactorPct: base.loadPct,
    variableCostPerPaxEur: Number((base.fareEur * 0.14).toFixed(2)),
  });
  const campSection: BoardSection = {
    id: 'commercial-campaign-sim',
    titleTr: pickLocaleText({
      tr: 'Erken rezervasyon kampanya simülasyonu',
      en: 'Early-booking campaign simulation',
    }),
    summaryTr: pickLocaleText({
      tr: `%12 indirimli erken rezervasyon kampanyasında sefer başı net marj etkisi ${nf(camp.marginEffectEur)} € (ek yolcu ${nf(camp.additionalPax, 1)}).`,
      en: `12% early-booking campaign yields ${nf(camp.marginEffectEur)} € net margin impact per sailing (+${nf(camp.additionalPax, 1)} incremental passengers).`,
    }),
    kpis: [
      {
        labelTr: pickLocaleText({ tr: 'Sefer başı ek yolcu', en: 'Incremental pax/sailing' }),
        valueText: nf(camp.additionalPax, 1),
      },
      {
        labelTr: pickLocaleText({ tr: 'Sefer başı marj etkisi', en: 'Margin impact/sailing' }),
        valueText: `${nf(camp.marginEffectEur)} €`,
      },
      {
        labelTr: pickLocaleText({ tr: 'İndirimli bilet', en: 'Discounted fare' }),
        valueText: `${nf(camp.discountedFareEur, 2)} €`,
      },
    ],
    provenance: prov,
  };

  return [pricingSection, segSection, onboardSection, campSection];
}

export function commercialBriefingItems(ctx: BaseContext): BriefingItem[] {
  const now = ctx.now();
  const items: BriefingItem[] = [];
  const opt = ctx.evalBundle?.optimization;
  if (opt && ctx.params.expectedLoadFactorPct < opt.breakevenLoadFactorPct + 8) {
    const gap = Number((ctx.params.expectedLoadFactorPct - opt.breakevenLoadFactorPct).toFixed(1));
    items.push({
      id: 'commercial-load-margin',
      severity: gap < 0 ? 'critical' : 'attention',
      titleTr:
        gap < 0
          ? pickLocaleText({
              tr: `Beklenen doluluk başa-başın ${Math.abs(gap)} puan altında`,
              en: `Expected load factor is ${Math.abs(gap)} pts below break-even`,
            })
          : pickLocaleText({
              tr: `Doluluk güvenlik marjı dar (${gap} puan)`,
              en: `Narrow load-factor safety margin (${gap} pts)`,
            }),
      detailTr: pickLocaleText({
        tr: `Beklenen ${fmtLocalePct(ctx.params.expectedLoadFactorPct, 0, 'tr')} vs başa-baş ${fmtLocalePct(opt.breakevenLoadFactorPct, 1, 'tr')}. Dinamik fiyatlama veya kampanya simülasyonunu inceleyin.`,
        en: `Expected ${fmtLocalePct(ctx.params.expectedLoadFactorPct, 0, 'en')} vs. break-even ${fmtLocalePct(opt.breakevenLoadFactorPct, 1, 'en')}. Review dynamic pricing or campaign simulation.`,
      }),
      target: { moduleId: 'commercial_class', screenId: 'pricing' },
      roles: ['executive'],
      provenance: modelProvenance(
        pickLocaleText({ tr: 'Ticari Kârlılık Takibi', en: 'Commercial Margin Monitor' }),
        now,
        REL_MODEL
      ),
    });
  }
  if (ctx.params.windKnots >= 22) {
    items.push({
      id: 'commercial-wind-stress',
      severity: 'attention',
      titleTr: pickLocaleText({
        tr: `Yüksek rüzgâr (${ctx.params.windKnots} kn) sefer marjını zorluyor`,
        en: `High wind (${ctx.params.windKnots} kn) straining sailing margin`,
      }),
      detailTr: pickLocaleText({
        tr: 'What-If senaryo kaydırıcılarında hız ve yakıt hassasiyetini kontrol edin.',
        en: 'Review speed and fuel sensitivity in the What-If scenario sliders.',
      }),
      target: { moduleId: 'route_safety', screenId: 'whatif' },
      roles: ['executive', 'operations_captain'],
      provenance: modelProvenance(
        pickLocaleText({ tr: 'What-If Stres Takibi', en: 'What-If Stress Monitor' }),
        now,
        REL_MODEL
      ),
    });
  }
  return items.slice(0, 2);
}
