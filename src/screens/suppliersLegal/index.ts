import type { BaseContext, BoardSection, BriefingItem, ScreenGroup } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { QuotesScreen } from './QuotesScreen';
import { AuthoritiesScreen } from './AuthoritiesScreen';
import { LegalDeskScreen } from './LegalDeskScreen';
import {
  DEFAULT_SAMPLE_SCORECARD,
  compareSupplierQuotes,
  defaultSampleQuotes,
  evaluateSupplierScorecard,
  SCORECARD_LABEL_TR,
} from '../../engines/suppliersLegal/quotes';

const nf = (n: number, d = 0) =>
  n.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });

function suppliersBoardSections(ctx: BaseContext): BoardSection[] {
  const now = ctx.now();
  const quotes = defaultSampleQuotes('bunkering');
  const prov = modelProvenance('Yerel Tedarikçi Kasası (USER_VAULT)', now, quotes.length > 0 ? 90 : 40);
  const comp = compareSupplierQuotes({
    quotes,
    weights: { price: 45, leadTime: 20, quality: 25, terms: 10 },
    eurTryRate: 38,
  });

  const rows = comp.rows;
  const lastR = Math.max(2, rows.length + 1);
  const quoteSection: BoardSection = {
    id: 'suppliers-quote-comparison',
    titleTr: 'Tedarikçi teklif kıyaslama (yakıt)',
    summaryTr:
      rows.length > 0
        ? `En yüksek skorlu teklif: ${comp.bestQuote?.labelTr ?? '—'} (en pahalıya göre ${nf(comp.savingsVsHighestEur)} € tasarruf).`
        : 'Yerel tedarikçi kasasında henüz yakıt teklifi kaydı bulunmuyor (MISSING_USER_DATA).',
    kpis: [
      { labelTr: 'En iyi teklif (€)', valueText: `${nf(comp.bestQuote?.amountEur ?? 0)} €` },
      { labelTr: 'En pahalıya tasarruf', valueText: `${nf(comp.savingsVsHighestEur)} €` },
    ],
    table: {
      headersTr: ['Teklif', 'Tutar (€)', 'Fiyat skoru', 'Kalite skoru', 'Ağırlıklı skor'],
      rows:
        rows.length > 0
          ? [
              ...rows.map((q, i) => {
                const r = i + 2;
                const simpleScore = Number((q.priceNorm * 0.55 + q.qualityNorm * 0.45).toFixed(1));
                return [
                  q.labelTr,
                  q.amountEur,
                  q.priceNorm,
                  q.qualityNorm,
                  { formula: `ROUND(C${r}*0.55+D${r}*0.45,1)`, result: simpleScore },
                ];
              }),
              [
                'En pahalı − En ucuz farkı',
                { formula: `ROUND(MAX(B2:B${lastR})-MIN(B2:B${lastR}),2)`, result: Number((comp.highestEur - comp.lowestEur).toFixed(2)) },
                '',
                '',
                '',
              ],
            ]
          : [['Kasa kaydı bekleniyor', 0, 0, 0, { formula: 'ROUND(C2*0.55+D2*0.45,1)', result: 0 }]],
      numericColumns: [1, 2, 3, 4],
      columnFormats: { 1: '#,##0.00', 2: '0.0', 3: '0.0', 4: '0.0' },
    },
    provenance: prov,
  };

  const card = evaluateSupplierScorecard(DEFAULT_SAMPLE_SCORECARD);
  const cardSection: BoardSection = {
    id: 'suppliers-scorecard',
    titleTr: 'Tedarikçi performans karnesi',
    summaryTr: `${card.filter((c) => c.status === 'risky').length} riskli tedarikçi; ortalama karne ${nf(
      card.reduce((a, c) => a + c.score, 0) / Math.max(1, card.length),
      1
    )}/100.`,
    kpis: [
      { labelTr: 'Güçlü', valueText: String(card.filter((c) => c.status === 'strong').length) },
      { labelTr: 'İzlemede', valueText: String(card.filter((c) => c.status === 'watch').length) },
      { labelTr: 'Riskli', valueText: String(card.filter((c) => c.status === 'risky').length) },
    ],
    table: {
      headersTr: ['Tedarikçi', 'Zamanında (%)', 'Kalite (%)', 'Skor', 'Durum'],
      rows: card.map((c) => [c.labelTr, c.onTimeDeliveryPct, c.qualityPct, c.score, SCORECARD_LABEL_TR[c.status]]),
      numericColumns: [1, 2, 3],
    },
    provenance: prov,
  };

  return [quoteSection, cardSection];
}

function suppliersBriefingItems(ctx: BaseContext): BriefingItem[] {
  const now = ctx.now();
  const risky = evaluateSupplierScorecard(DEFAULT_SAMPLE_SCORECARD).filter((s) => s.status === 'risky');
  if (risky.length === 0) return [];
  return [
    {
      id: 'suppliers-risky-vendor',
      severity: 'attention',
      titleTr: `${risky.length} tedarikçi performans karnesinde riskli eşikte (<60)`,
      detailTr: `${risky[0].labelTr}: ${risky[0].score}/100 puan (${risky[0].incidentCount} olay). Alternatif teklifleri gözden geçirin.`,
      target: { moduleId: 'suppliers_legal', screenId: 'quotes' },
      roles: ['compliance_class', 'executive'],
      provenance: modelProvenance('Yerel Tedarikçi Karne Kasası (USER_VAULT)', now, 90),
    },
  ];
}

export const SUPPLIERS_LEGAL_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'suppliers_legal',
      screens: [
        {
          id: 'quotes',
          titleTr: 'Tedarikçi Teklif Kıyaslama ve Performans Karnesi',
          tabLabelTr: 'Teklif ve Karne',
          focusRoles: ['executive', 'compliance_class'],
          component: QuotesScreen,
        },
        {
          id: 'authorities',
          titleTr: 'Liman Otoriteleri Dizini (TR / GR)',
          tabLabelTr: 'Otoriteler',
          focusRoles: ['compliance_class', 'operations_captain'],
          component: AuthoritiesScreen,
        },
        {
          id: 'desk',
          titleTr: '4 Dilde Resmi Yazışma ve Hukuki Yanıt Masası',
          tabLabelTr: 'Yazışma Masası',
          focusRoles: ['compliance_class', 'executive'],
          component: LegalDeskScreen,
        },
      ],
    },
  ],
  boardSections: suppliersBoardSections,
  briefingItems: suppliersBriefingItems,
};
