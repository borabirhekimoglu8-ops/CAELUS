import {
  evaluateDeterministicQuadCore,
  searchCheckedNotebookDocsOrama,
  type NotebookIndexDoc,
  type QuadCoreEvaluationInput,
} from '../core/deterministicQuadEngine';

export type WorkerRequestMessage =
  | {
      id: string;
      type: 'EVALUATE_QUAD_CORE';
      payload: QuadCoreEvaluationInput;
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
      const result = await evaluateDeterministicQuadCore(msg.payload);
      self.postMessage({ id: msg.id, ok: true, result });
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
