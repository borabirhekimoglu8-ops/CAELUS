import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';
import type { BaseContext, BoardSection, BriefingItem, ScreenGroup } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { localizeScorecardStatus, makeLocalizedScreen } from '../screenLocale';
import { QuotesScreen } from './QuotesScreen';
import { AuthoritiesScreen } from './AuthoritiesScreen';
import { LegalDeskScreen } from './LegalDeskScreen';
import {
  DEFAULT_SAMPLE_SCORECARD,
  compareSupplierQuotes,
  defaultSampleQuotes,
  evaluateSupplierScorecard,
} from '../../engines/suppliersLegal/quotes';

const nf = (n: number, d = 0) =>
  n.toLocaleString(getActiveIntlLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });

function suppliersBoardSections(ctx: BaseContext): BoardSection[] {
  const now = ctx.now();
  const quotes = defaultSampleQuotes('bunkering');
  const prov = modelProvenance(
    pickLocaleText({
      tr: 'Yerel Tedarikçi Kasası (USER_VAULT)',
      en: 'Local Supplier Vault (USER_VAULT)',
    }),
    now,
    quotes.length > 0 ? 90 : 40
  );
  const comp = compareSupplierQuotes({
    quotes,
    weights: { price: 45, leadTime: 20, quality: 25, terms: 10 },
    eurTryRate: 38,
  });

  const rows = comp.rows;
  const lastR = Math.max(2, rows.length + 1);
  const quoteSection: BoardSection = {
    id: 'suppliers-quote-comparison',
    titleTr: pickLocaleText({
      tr: 'Tedarikçi teklif kıyaslama (yakıt)',
      en: 'Supplier quote comparison (bunkering)',
    }),
    summaryTr:
      rows.length > 0
        ? pickLocaleText({
            tr: `En yüksek skorlu teklif: ${comp.bestQuote?.labelTr ?? '—'} (en pahalıya göre ${nf(comp.savingsVsHighestEur)} € tasarruf).`,
            en: `Top-ranked quote: ${comp.bestQuote?.labelTr ?? '—'} (${nf(comp.savingsVsHighestEur)} € savings vs. highest bid).`,
          })
        : pickLocaleText({
            tr: 'Yerel tedarikçi kasasında henüz yakıt teklifi kaydı bulunmuyor (MISSING_USER_DATA).',
            en: 'No bunkering quotes recorded in local supplier vault yet (MISSING_USER_DATA).',
          }),
    kpis: [
      {
        labelTr: pickLocaleText({ tr: 'En iyi teklif (€)', en: 'Best quote (€)' }),
        valueText: `${nf(comp.bestQuote?.amountEur ?? 0)} €`,
      },
      {
        labelTr: pickLocaleText({ tr: 'En pahalıya tasarruf', en: 'Savings vs. highest' }),
        valueText: `${nf(comp.savingsVsHighestEur)} €`,
      },
    ],
    table: {
      headersTr: [
        pickLocaleText({ tr: 'Teklif', en: 'Quote' }),
        pickLocaleText({ tr: 'Tutar (€)', en: 'Amount (€)' }),
        pickLocaleText({ tr: 'Fiyat skoru', en: 'Price score' }),
        pickLocaleText({ tr: 'Kalite skoru', en: 'Quality score' }),
        pickLocaleText({ tr: 'Ağırlıklı skor', en: 'Weighted score' }),
      ],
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
                pickLocaleText({
                  tr: 'En pahalı − En ucuz farkı',
                  en: 'Highest − Lowest spread',
                }),
                {
                  formula: `ROUND(MAX(B2:B${lastR})-MIN(B2:B${lastR}),2)`,
                  result: Number((comp.highestEur - comp.lowestEur).toFixed(2)),
                },
                '',
                '',
                '',
              ],
            ]
          : [
              [
                pickLocaleText({ tr: 'Kasa kaydı bekleniyor', en: 'Awaiting vault record' }),
                0,
                0,
                0,
                { formula: 'ROUND(C2*0.55+D2*0.45,1)', result: 0 },
              ],
            ],
      numericColumns: [1, 2, 3, 4],
      columnFormats: { 1: '#,##0.00', 2: '0.0', 3: '0.0', 4: '0.0' },
    },
    provenance: prov,
  };

  const card = evaluateSupplierScorecard(DEFAULT_SAMPLE_SCORECARD);
  const cardSection: BoardSection = {
    id: 'suppliers-scorecard',
    titleTr: pickLocaleText({
      tr: 'Tedarikçi performans karnesi',
      en: 'Supplier performance scorecard',
    }),
    summaryTr: pickLocaleText({
      tr: `${card.filter((c) => c.status === 'risky').length} riskli tedarikçi; ortalama karne ${nf(
        card.reduce((a, c) => a + c.score, 0) / Math.max(1, card.length),
        1
      )}/100.`,
      en: `${card.filter((c) => c.status === 'risky').length} at-risk supplier(s); average score ${nf(
        card.reduce((a, c) => a + c.score, 0) / Math.max(1, card.length),
        1
      )}/100.`,
    }),
    kpis: [
      {
        labelTr: localizeScorecardStatus('strong'),
        valueText: String(card.filter((c) => c.status === 'strong').length),
      },
      {
        labelTr: localizeScorecardStatus('watch'),
        valueText: String(card.filter((c) => c.status === 'watch').length),
      },
      {
        labelTr: localizeScorecardStatus('risky'),
        valueText: String(card.filter((c) => c.status === 'risky').length),
      },
    ],
    table: {
      headersTr: [
        pickLocaleText({ tr: 'Tedarikçi', en: 'Supplier' }),
        pickLocaleText({ tr: 'Zamanında (%)', en: 'On-time (%)' }),
        pickLocaleText({ tr: 'Kalite (%)', en: 'Quality (%)' }),
        pickLocaleText({ tr: 'Skor', en: 'Score' }),
        pickLocaleText({ tr: 'Durum', en: 'Status' }),
      ],
      rows: card.map((c) => [
        c.labelTr,
        c.onTimeDeliveryPct,
        c.qualityPct,
        c.score,
        localizeScorecardStatus(c.status),
      ]),
      numericColumns: [1, 2, 3],
    },
    provenance: prov,
  };

  return [quoteSection, cardSection];
}

function suppliersBriefingItems(ctx: BaseContext): BriefingItem[] {
  const now = ctx.now();
  const risky = evaluateSupplierScorecard(DEFAULT_SAMPLE_SCORECARD).filter(
    (s) => s.status === 'risky'
  );
  if (risky.length === 0) return [];
  return [
    {
      id: 'suppliers-risky-vendor',
      severity: 'attention',
      titleTr: pickLocaleText({
        tr: `${risky.length} tedarikçi performans karnesinde riskli eşikte (<60)`,
        en: `${risky.length} supplier(s) below risk threshold (<60) on scorecard`,
      }),
      detailTr: pickLocaleText({
        tr: `${risky[0].labelTr}: ${risky[0].score}/100 puan (${risky[0].incidentCount} olay). Alternatif teklifleri gözden geçirin.`,
        en: `${risky[0].labelTr}: ${risky[0].score}/100 score (${risky[0].incidentCount} incident(s)). Review alternate bids.`,
      }),
      target: { moduleId: 'suppliers_legal', screenId: 'quotes' },
      roles: ['compliance_class', 'executive'],
      provenance: modelProvenance(
        pickLocaleText({
          tr: 'Yerel Tedarikçi Karne Kasası (USER_VAULT)',
          en: 'Local Supplier Scorecard Vault (USER_VAULT)',
        }),
        now,
        90
      ),
    },
  ];
}

export const SUPPLIERS_LEGAL_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'suppliers_legal',
      screens: [
        makeLocalizedScreen({
          id: 'quotes',
          title: {
            tr: 'Tedarikçi Teklif Kıyaslama ve Performans Karnesi',
            en: 'Vendor Quote Comparison & Performance Scorecard',
            el: 'Σύγκριση Προσφορών Προμηθευτών & Κάρτα Απόδοσης',
            fr: 'Comparaison des Devis & Score Fournisseurs',
          },
          tabLabel: {
            tr: 'Teklif ve Karne',
            en: 'Quotes & Score',
            el: 'Προσφορές',
            fr: 'Devis & Score',
          },
          focusRoles: ['executive', 'compliance_class'],
          component: QuotesScreen,
        }),
        makeLocalizedScreen({
          id: 'authorities',
          title: {
            tr: 'Liman Otoriteleri Dizini (TR / GR)',
            en: 'Port Authorities Directory (TR / GR)',
            el: 'Κατάλογος Λιμενικών Αρχών (TR / GR)',
            fr: 'Répertoire des Autorités Portuaires (TR / GR)',
          },
          tabLabel: {
            tr: 'Otoriteler',
            en: 'Authorities',
            el: 'Αρχές',
            fr: 'Autorités',
          },
          focusRoles: ['compliance_class', 'operations_captain'],
          component: AuthoritiesScreen,
        }),
        makeLocalizedScreen({
          id: 'desk',
          title: {
            tr: '4 Dilde Resmi Yazışma ve Hukuki Yanıt Masası',
            en: '4-Language Official Correspondence & Legal Desk',
            el: 'Επίσημη Αλληλογραφία 4 Γλωσσών & Νομικό Γραφείο',
            fr: 'Correspondance Officielle 4 Langues & Bureau Juridique',
          },
          tabLabel: {
            tr: 'Yazışma Masası',
            en: 'Legal Desk',
            el: 'Νομικό Γραφείο',
            fr: 'Bureau Juridique',
          },
          focusRoles: ['compliance_class', 'executive'],
          component: LegalDeskScreen,
        }),
      ],
    },
  ],
  boardSections: suppliersBoardSections,
  briefingItems: suppliersBriefingItems,
};
