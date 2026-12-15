import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';
import type { BaseContext, BriefingItem, ScreenGroup } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { fmtLocalePct, makeLocalizedScreen } from '../screenLocale';
import { BoardPackScreen } from './BoardPackScreen';
import { isOptimizationUnconfigured } from '../../core/deterministicQuadEngine';

function executiveBriefingItems(ctx: BaseContext): BriefingItem[] {
  const now = ctx.now();
  const opt = ctx.evalBundle?.optimization;
  // Gemi seçilmeden (ya da hız/kapasite/yakıt kaydı yokken) marj ve başa-baş 0 € ve %0,0 döner; anlamsız rakamı sabah özetine koymuyoruz.
  if (!opt || !ctx.vessel || isOptimizationUnconfigured(opt)) return [];
  const marginPct = Number((ctx.params.expectedLoadFactorPct - opt.breakevenLoadFactorPct).toFixed(1));
  const intlLoc = getActiveIntlLocale();
  const marginFormatted = opt.dailyNetOperatingMarginEur.toLocaleString(intlLoc);
  return [
    {
      id: 'exec-board-readiness',
      severity: marginPct < 5 ? 'attention' : 'info',
      titleTr:
        marginPct < 5
          ? pickLocaleText({
              tr: `Başa-baş doluluğa yakın seyir (fark ${marginPct} puan)`,
              en: `Operating close to break-even load (buffer ${marginPct} pts)`,
            })
          : pickLocaleText({
              tr: `Günlük net marj ${marginFormatted} € — kurul paketi hazır`,
              en: `Daily net margin ${marginFormatted} € — board pack ready`,
            }),
      detailTr: pickLocaleText({
        tr: `Beklenen doluluk ${fmtLocalePct(ctx.params.expectedLoadFactorPct, 0, 'tr')} vs başa-baş ${fmtLocalePct(opt.breakevenLoadFactorPct, 1, 'tr')}. PDF, HTML ve formüllü Excel tek tıkla üretilebilir.`,
        en: `Expected load ${fmtLocalePct(ctx.params.expectedLoadFactorPct, 0, 'en')} vs. break-even ${fmtLocalePct(opt.breakevenLoadFactorPct, 1, 'en')}. Generate PDF, HTML, and formula-driven Excel in one click.`,
      }),
      target: { moduleId: 'executive_report', screenId: 'board_pack' },
      roles: ['executive', 'compliance_class'],
      provenance: modelProvenance(
        pickLocaleText({
          tr: 'Yönetici Özeti',
          en: 'Executive Summary',
          el: 'Σύνοψη Διοίκησης',
          fr: 'Synthèse Exécutive',
        }),
        now,
        92
      ),
    },
  ];
}

export const EXECUTIVE_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'executive_report',
      screens: [
        makeLocalizedScreen({
          id: 'board_pack',
          title: {
            tr: 'CAELUS Logolu Kurul Sunumu Paketi (PDF + HTML + .xlsx)',
            en: 'CAELUS Branded Board Presentation Pack (PDF + HTML + .xlsx)',
            el: 'Φάκελος Παρουσίασης Δ.Σ. CAELUS (PDF + HTML + .xlsx)',
            fr: 'Dossier de Présentation Conseil CAELUS (PDF + HTML + .xlsx)',
          },
          tabLabel: {
            tr: 'Kurul Paketi',
            en: 'Board Pack',
            el: 'Φάκελος Δ.Σ.',
            fr: 'Dossier Conseil',
          },
          focusRoles: ['executive', 'compliance_class'],
          component: BoardPackScreen,
        }),
      ],
    },
  ],
  briefingItems: executiveBriefingItems,
};
