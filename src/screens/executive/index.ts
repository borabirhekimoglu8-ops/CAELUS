import type { BaseContext, BriefingItem, ScreenGroup } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { BoardPackScreen } from './BoardPackScreen';

function executiveBriefingItems(ctx: BaseContext): BriefingItem[] {
  const now = ctx.now();
  const opt = ctx.evalBundle?.optimization;
  if (!opt) return [];
  const marginPct = Number((ctx.params.expectedLoadFactorPct - opt.breakevenLoadFactorPct).toFixed(1));
  return [
    {
      id: 'exec-board-readiness',
      severity: marginPct < 5 ? 'attention' : 'info',
      titleTr:
        marginPct < 5
          ? `Başa-baş doluluğa yakın seyir (fark ${marginPct} puan)`
          : `Günlük net marj ${opt.dailyNetOperatingMarginEur.toLocaleString('tr-TR')} € — kurul paketi hazır`,
      detailTr: `Beklenen doluluk %${ctx.params.expectedLoadFactorPct} vs başa-baş %${opt.breakevenLoadFactorPct}. PDF, HTML ve formüllü Excel tek tıkla üretilebilir.`,
      target: { moduleId: 'executive_report', screenId: 'board_pack' },
      roles: ['executive', 'compliance_class'],
      provenance: modelProvenance('Yönetici Özeti', now, 92),
    },
  ];
}

export const EXECUTIVE_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'executive_report',
      screens: [
        {
          id: 'board_pack',
          titleTr: 'CAELUS Logolu Kurul Sunumu Paketi (PDF + HTML + .xlsx)',
          tabLabelTr: 'Kurul Paketi',
          focusRoles: ['executive', 'compliance_class'],
          component: BoardPackScreen,
        },
      ],
    },
  ],
  briefingItems: executiveBriefingItems,
};
