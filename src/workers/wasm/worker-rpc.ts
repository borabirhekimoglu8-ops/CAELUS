/**
 * CAELUS OS · Dalga 2 · Ortak Web Worker RPC zarfı
 *
 * Motor dosyaları saf fonksiyonlarını dışa aktarır (test/ana iş parçacığı yedeği için)
 * ve yalnızca gerçek bir DedicatedWorkerGlobalScope içinde mesaj dinleyicisi kurar.
 * Böylece jsdom/node testlerinde `window.onmessage` kirletilmez.
 */

import { pickLocaleText } from '../../i18n/activeLocale';

export interface WorkerRequest<TType extends string, TPayload> {
  id: string;
  type: TType;
  payload: TPayload;
}

export type WorkerResponse<TResult> =
  | { id: string; ok: true; result: TResult; elapsedMs: number }
  | { id: string; ok: false; error: string; elapsedMs: number };

export function isDedicatedWorkerScope(): boolean {
  const g = globalThis as any;
  return (
    typeof g.WorkerGlobalScope !== 'undefined' &&
    typeof g.self !== 'undefined' &&
    typeof g.window === 'undefined' &&
    typeof g.document === 'undefined'
  );
}

export function installWorkerRpc<TType extends string>(
  handlers: Record<TType, (payload: any) => unknown | Promise<unknown>>
): boolean {
  if (!isDedicatedWorkerScope()) return false;
  const scope = globalThis as any;
  scope.onmessage = async (event: MessageEvent<WorkerRequest<TType, unknown>>) => {
    const msg = event.data;
    if (!msg || typeof msg.id !== 'string') return;
    const t0 = performance.now();
    const handler = handlers[msg.type];
    try {
      if (!handler) {
        throw new Error(
          pickLocaleText({
            tr: `Bilinmeyen istek türü: ${String(msg.type)}`,
            en: `Unknown request type: ${String(msg.type)}`,
          })
        );
      }
      const result = await handler(msg.payload);
      scope.postMessage({ id: msg.id, ok: true, result, elapsedMs: performance.now() - t0 });
    } catch (err: any) {
      scope.postMessage({ id: msg.id, ok: false, error: String(err?.message || err), elapsedMs: performance.now() - t0 });
    }
  };
  return true;
}
