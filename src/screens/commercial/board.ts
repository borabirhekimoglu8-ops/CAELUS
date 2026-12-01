import type { BaseContext, BoardSection, BriefingItem } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { computeTierPricing } from '../../engines/commercial/pricing';
import { simulateCampaign } from '../../engines/commercial/campaign';
import { computeSegments, defaultSegmentWeights } from '../../engines/commercial/segments';
import { computeOnboard, defaultOnboardAssumptions } from '../../engines/commercial/onboard';
import { commercialBaseFrom, REL_MODEL, REL_REFERENCE } from './shared';

const nf = (n: number, d = 0) =>
  n.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });

export function commercialBoardSections(ctx: BaseContext): BoardSection[] {
  const now = ctx.now();
  const base = commercialBaseFrom(ctx);
  const prov = modelProvenance('Ticari Fiyatlama ve Yan Gelir Motoru', now, REL_MODEL);

  // 1) 4 kademeli dinamik fiyatlama tablosu (formüllü)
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
    titleTr: 'Dinamik fiyatlama kademeleri',
    summaryTr: `4 kademeli tarife tek fiyatlı modele göre yıllık ${nf(annualGain)} € ek gelir (${nf(pricing.gainPct, 1)}%) öngörüyor.`,
    kpis: [
      { labelTr: 'Ort. dinamik bilet', valueText: `${nf(pricing.avgTicketEur, 2)} €` },
      { labelTr: 'Yıllık dinamik gelir', valueText: `${nf(annualRev)} €` },
      { labelTr: 'Tek fiyata göre kazanım', valueText: `${nf(annualGain)} €` },
    ],
    table: {
      headersTr: ['Kademe', 'Bilet (€)', 'Beklenen koltuk/sefer', 'Sefer geliri (€)'],
      rows: [
        ...pRows.map(({ t, r, seat, price, rev }) => [
          t.nameTr,
          price,
          seat,
          { formula: `ROUND(B${r}*C${r},2)`, result: rev },
        ]),
        [
          'Toplam (sefer başı)',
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

  // 2) Yolcu segmentasyonu (formüllü: yolcu × bilet)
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
    titleTr: 'Yolcu segmentasyonu',
    summaryTr: `${nf(totalPax)} yıllık yolcunun 7 segmentte gelir katkısı (yıllık ${nf(seg.revenueSumEur)} €).`,
    kpis: [
      { labelTr: 'Yıllık yolcu', valueText: nf(totalPax) },
      { labelTr: 'Ort. ödeme istekliliği', valueText: `${nf(seg.avgWtpEur, 2)} €` },
      { labelTr: 'Toplam segment geliri', valueText: `${nf(seg.revenueSumEur)} €` },
    ],
    table: {
      headersTr: ['Segment', 'Pay (%)', 'Yolcu', 'Ort. bilet (€)', 'Gelir (€)'],
      rows: [
        ...sRows.map(({ row, r, share, pax, fare, rev }) => [
          row.nameTr,
          share,
          pax,
          fare,
          { formula: `ROUND(C${r}*D${r},0)`, result: rev },
        ]),
        [
          'Toplam',
          { formula: `SUM(B2:B${sLast})`, result: Number(sRows.reduce((a, x) => a + x.share, 0).toFixed(1)) },
          { formula: `SUM(C2:C${sLast})`, result: sRows.reduce((a, x) => a + x.pax, 0) },
          '',
          { formula: `SUM(E2:E${sLast})`, result: sRows.reduce((a, x) => a + x.rev, 0) },
        ],
      ],
      numericColumns: [1, 2, 3, 4],
      columnFormats: { 1: '0.0', 2: '#,##0', 3: '#,##0.00', 4: '#,##0' },
    },
    provenance: modelProvenance('Yolcu Segmentasyon Modeli', now, REL_REFERENCE),
  };

  // 3) Gemi içi yan gelir (RevPAX) tablosu — formüllü
  const onboard = computeOnboard({ passengers: totalPax, assumptions: defaultOnboardAssumptions() });
  const oLast = onboard.rows.length + 1;
  const oRows = onboard.rows.map((row, i) => {
    const r = i + 2;
    const rp = Math.round(((row.penetrationPct / 100) * row.basketEur * (row.grossMarginPct / 100)) * 100 + 1e-9) / 100;
    return { row, r, rp };
  });
  const onboardSection: BoardSection = {
    id: 'commercial-onboard-revpax',
    titleTr: 'Gemi içi yan gelir (RevPAX)',
    summaryTr: `Yolcu başı net yan gelir ${nf(onboard.revPaxEur, 2)} €, yıllık net katkı ${nf(onboard.netTotalEur)} € (varsayım).`,
    kpis: [
      { labelTr: 'RevPAX (net)', valueText: `${nf(onboard.revPaxEur, 2)} €` },
      { labelTr: 'Yıllık net yan gelir', valueText: `${nf(onboard.netTotalEur)} €` },
    ],
    table: {
      headersTr: ['Kalem', 'Penetrasyon (%)', 'Sepet (€)', 'Brüt marj (%)', 'RevPAX (€)'],
      rows: [
        ...oRows.map(({ row, r, rp }) => [
          row.nameTr,
          row.penetrationPct,
          row.basketEur,
          row.grossMarginPct,
          { formula: `ROUND(B${r}/100*C${r}*D${r}/100,2)`, result: rp },
        ]),
        [
          'Toplam RevPAX',
          '',
          '',
          '',
          { formula: `SUM(E2:E${oLast})`, result: Number(oRows.reduce((a, x) => a + x.rp, 0).toFixed(2)) },
        ],
      ],
      numericColumns: [1, 2, 3, 4],
      columnFormats: { 1: '0.0', 2: '#,##0.00', 3: '0.0', 4: '#,##0.00' },
    },
    provenance: modelProvenance('Gemi İçi Yan Gelir Varsayımı', now, REL_REFERENCE),
  };

  // 4) Kampanya özeti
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
    titleTr: 'Erken rezervasyon kampanya simülasyonu',
    summaryTr: `%12 indirimli erken rezervasyon kampanyasında sefer başı net marj etkisi ${nf(camp.marginEffectEur)} € (ek yolcu ${nf(camp.additionalPax, 1)}).`,
    kpis: [
      { labelTr: 'Sefer başı ek yolcu', valueText: nf(camp.additionalPax, 1) },
      { labelTr: 'Sefer başı marj etkisi', valueText: `${nf(camp.marginEffectEur)} €` },
      { labelTr: 'İndirimli bilet', valueText: `${nf(camp.discountedFareEur, 2)} €` },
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
          ? `Beklenen doluluk başa-başın ${Math.abs(gap)} puan altında`
          : `Doluluk güvenlik marjı dar (${gap} puan)`,
      detailTr: `Beklenen %${ctx.params.expectedLoadFactorPct} vs başa-baş %${opt.breakevenLoadFactorPct}. Dinamik fiyatlama veya kampanya simülasyonunu inceleyin.`,
      target: { moduleId: 'commercial_class', screenId: 'pricing' },
      roles: ['executive'],
      provenance: modelProvenance('Ticari Kârlılık Takibi', now, REL_MODEL),
    });
  }
  if (ctx.params.windKnots >= 22) {
    items.push({
      id: 'commercial-wind-stress',
      severity: 'attention',
      titleTr: `Yüksek rüzgâr (${ctx.params.windKnots} kn) sefer marjını zorluyor`,
      detailTr: 'What-If senaryo kaydırıcılarında hız ve yakıt hassasiyetini kontrol edin.',
      target: { moduleId: 'route_safety', screenId: 'whatif' },
      roles: ['executive', 'operations_captain'],
      provenance: modelProvenance('What-If Stres Takibi', now, REL_MODEL),
    });
  }
  return items.slice(0, 2);
}
