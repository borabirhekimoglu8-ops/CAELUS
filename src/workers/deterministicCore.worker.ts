import {
  evaluateDeterministicQuadCore,
  evaluateOntologyImpactGraph,
  optimizeSpeedAndScheduleHighs,
  searchCheckedNotebookDocsOrama,
  type NotebookIndexDoc,
  type QuadCoreEvaluationInput,
} from '../core/deterministicQuadEngine';
import { setActiveLocale, type ActiveLocaleCode } from '../i18n/activeLocale';

export type WorkerRequestMessage =
  | {
      id: string;
      type: 'EVALUATE_QUAD_CORE';
      payload: QuadCoreEvaluationInput;
      /** Arayüz dili: işçinin kendi dil durumu varsayılan olarak İngilizcedir, metinler bu dilde üretilir. */
      locale?: ActiveLocaleCode;
    }
  | {
      id: string;
      type: 'EVALUATE_OPT_AND_IMPACT';
      payload: QuadCoreEvaluationInput;
      locale?: ActiveLocaleCode;
    }
  | {
      id: string;
      type: 'SEARCH_NOTEBOOK';
      payload: { docs: NotebookIndexDoc[]; query: string; limit?: number };
    };

self.onmessage = async (event: MessageEvent<WorkerRequestMessage>) => {
  const msg = event.data;
  if (!msg || !msg.id) return;

  try {
    if (msg.type === 'EVALUATE_QUAD_CORE') {
      if (msg.locale) setActiveLocale(msg.locale);
      const result = await evaluateDeterministicQuadCore(msg.payload);
      self.postMessage({ id: msg.id, ok: true, result });
    } else if (msg.type === 'EVALUATE_OPT_AND_IMPACT') {
      if (msg.locale) setActiveLocale(msg.locale);
      const optimization = await optimizeSpeedAndScheduleHighs(msg.payload);
      const impactGraph = evaluateOntologyImpactGraph(msg.payload, optimization);
      self.postMessage({ id: msg.id, ok: true, result: { optimization, impactGraph } });
    } else if (msg.type === 'SEARCH_NOTEBOOK') {
      const result = await searchCheckedNotebookDocsOrama(
        msg.payload.docs,
        msg.payload.query,
        msg.payload.limit ?? 4
      );
      self.postMessage({ id: msg.id, ok: true, result });
    }
  } catch (err: any) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: String(err?.message || err),
    });
  }
};
