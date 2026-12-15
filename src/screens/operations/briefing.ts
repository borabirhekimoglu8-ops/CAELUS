import { pickLocaleText } from '../../i18n/activeLocale';
import type { BaseContext, BriefingItem } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { defaultTurnaroundParams, runTurnaround } from './scenarios';

export function operationsBriefingItems(ctx: BaseContext): BriefingItem[] {
  const now = ctx.now();
  const ta = runTurnaround(ctx, defaultTurnaroundParams(ctx));
  const items: BriefingItem[] = [];
  if (ta.result.queue.anyUnstable || ta.result.slotOverrunMin > 0) {
    items.push({
      id: 'ops-queue-risk',
      severity: ta.result.queue.anyUnstable ? 'critical' : 'attention',
      titleTr: ta.result.queue.anyUnstable
        ? pickLocaleText({
            tr: 'Pasaport / kapıda vize kuyruğu kararsız (gişe yetersiz)',
            en: 'Passport / visa-on-arrival queue unstable (insufficient booths)',
          })
        : pickLocaleText({
            tr: `Liman dönüşü slotu ${Math.round(ta.result.slotOverrunMin)} dk aşıyor`,
            en: `Port turnaround overruns berth slot by ${Math.round(ta.result.slotOverrunMin)} min`,
          }),
      detailTr: pickLocaleText({
        tr: `Nihai dönüş süresi ${Math.round(ta.result.turnaroundMin)} dk; ek pasaport gişesi planlayın.`,
        en: `Total turnaround ${Math.round(ta.result.turnaroundMin)} min; allocate additional border booths.`,
      }),
      target: { moduleId: 'operations_ports', screenId: 'turnaround' },
      roles: ['operations_captain', 'executive'],
      provenance: modelProvenance(
        pickLocaleText({ tr: 'Liman Kuyruk Simülatörü', en: 'Port Queue Simulator' }),
        now,
        80
      ),
    });
  }
  return items.slice(0, 2);
}
