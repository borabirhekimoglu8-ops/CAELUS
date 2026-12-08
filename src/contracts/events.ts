import { z } from 'zod';
import { LonLatTupleSchema } from './port';

export const EcdisPaletteModeSchema = z.enum(['day', 'dusk', 'night']);

export const CaelusEventSchemas = {
  'vessel:selected': z.object({
    imo: z.string().nullable(),
    name: z.string().nullable(),
  }),
  'route:updated': z.object({
    originUnlocode: z.string(),
    destinationUnlocode: z.string(),
    viaPoints: z.array(LonLatTupleSchema),
    totalDistanceNm: z.number().nonnegative(),
  }),
  'ui:ecdis-palette': z.object({
    mode: EcdisPaletteModeSchema,
  }),
  'ui:zen-mode': z.object({
    enabled: z.boolean(),
  }),
  'webgl:context-recovered': z.object({
    ownerId: z.string(),
    recoveryMs: z.number().nonnegative(),
  }),
  'safety:colregs-alert': z.object({
    targetMmsi: z.string(),
    cpaNm: z.number().nonnegative(),
    tcpaMinutes: z.number(),
    responsibility: z.enum(['give_way', 'stand_on', 'monitor']),
  }),
  'safety:msi-discomfort': z.object({
    msiTwoHourPct: z.number().min(0).max(100),
    recommendedHeadingAdjustmentDeg: z.number(),
  }),
  'telemetry:local-sync': z.object({
    online: z.boolean(),
    statusLabelTr: z.enum([
      'Live Local Data Connected',
      'Awaiting Local Service',
      'Canlı Yerel Veri Bağlı',
      'Yerel Servis Bekleniyor',
    ]),
  }),
} as const;

export type CaelusEventTopic = keyof typeof CaelusEventSchemas;
export type CaelusEventPayload<K extends CaelusEventTopic> = z.infer<
  (typeof CaelusEventSchemas)[K]
>;

type Listener<K extends CaelusEventTopic> = (payload: CaelusEventPayload<K>) => void;

/**
 * Tip güvenli ve Zod çalışma zamanı doğrulamalı merkezi Olay Veriyolu (EventBus).
 */
export class TypedCaelusEventBus {
  private listeners = new Map<CaelusEventTopic, Set<Listener<any>>>();

  public publish<K extends CaelusEventTopic>(
    topic: K,
    payload: CaelusEventPayload<K>
  ): CaelusEventPayload<K> {
    const validated = CaelusEventSchemas[topic].parse(payload) as CaelusEventPayload<K>;
    const set = this.listeners.get(topic);
    if (set) {
      for (const fn of set) {
        fn(validated);
      }
    }
    return validated;
  }

  public subscribe<K extends CaelusEventTopic>(
    topic: K,
    listener: Listener<K>
  ): () => void {
    let set = this.listeners.get(topic);
    if (!set) {
      set = new Set();
      this.listeners.set(topic, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
    };
  }

  public clear(topic?: CaelusEventTopic): void {
    if (topic) {
      this.listeners.delete(topic);
    } else {
      this.listeners.clear();
    }
  }
}

export const caelusEventBus = new TypedCaelusEventBus();
