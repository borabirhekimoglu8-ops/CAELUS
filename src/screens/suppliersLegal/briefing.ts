import { pickLocaleText } from '../../i18n/activeLocale';
import type { BaseContext, BriefingItem } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { DEFAULT_SAMPLE_SCORECARD, evaluateSupplierScorecard } from '../../engines/suppliersLegal/quotes';

export function suppliersBriefingItems(ctx: BaseContext): BriefingItem[] {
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
