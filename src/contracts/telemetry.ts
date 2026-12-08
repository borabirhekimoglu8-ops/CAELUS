import { z } from 'zod';
import { setLocalSyncDaemonMode } from '../core/offlineModeController';
import { pickLocaleText } from '../i18n/activeLocale';

export const LOCAL_SYNC_DEFAULT_ENDPOINT = 'http://127.0.0.1:8787';

export const LocalSyncServiceStatusSchema = z.object({
  endpoint: z.string().url(),
  online: z.boolean(),
  syncMode: z.enum(['DISABLED_LOCAL_ONLY', 'CONNECTED_LOCAL_DAEMON']).optional(),
  statusLabelTr: z.enum([
    'Live Local Data Connected',
    'Awaiting Local Service',
    'Canlı Yerel Veri Bağlı',
    'Yerel Servis Bekleniyor',
  ]),
  checkedAtIso: z.string(),
  latencyMs: z.number().nonnegative().nullable(),
});

export type LocalSyncServiceStatus = z.infer<typeof LocalSyncServiceStatusSchema>;

export const MarineTelemetryFrameSchema = z.object({
  windSpeedKnots: z.number().min(0).max(120),
  windFromDirectionDeg: z.number().min(0).max(360),
  waveHeightMeters: z.number().min(0).max(25),
  wavePeriodSeconds: z.number().min(1.5).max(26),
  waveFromDirectionDeg: z.number().min(0).max(360),
  currentSpeedKnots: z.number().min(0).max(12),
  currentSetDirectionDeg: z.number().min(0).max(360),
  visibilityNm: z.number().min(0.05).max(30),
});

export type MarineTelemetryFrame = z.infer<typeof MarineTelemetryFrameSchema>;

/**
 * Bağımsız Yerel Veri Adaptörü:
 * Varsayılan olarak ağ zaman aşımı beklemeksizin doğrudan `DISABLED_LOCAL_ONLY` döner.
 * Yalnızca `options.optInLocalDaemon === true` verildiğinde yerel soketi yoklar.
 */
export async function probeLocalSyncService(
  endpoint = LOCAL_SYNC_DEFAULT_ENDPOINT,
  timeoutMs = 350,
  options: { optInLocalDaemon?: boolean; checkedAtIso?: string } = {}
): Promise<LocalSyncServiceStatus> {
  const checkedAtIso = options.checkedAtIso ?? '1970-01-01T00:00:00.000Z';

  if (!options.optInLocalDaemon) {
    setLocalSyncDaemonMode('DISABLED_LOCAL_ONLY');
    return {
      endpoint,
      online: false,
      syncMode: 'DISABLED_LOCAL_ONLY',
      statusLabelTr: pickLocaleText({
        tr: 'Yerel Servis Bekleniyor',
        en: 'Awaiting Local Service',
      } as const),
      checkedAtIso,
      latencyMs: null,
    };
  }

  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const resp = await fetch(`${endpoint}/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (resp.ok) {
      setLocalSyncDaemonMode('CONNECTED_LOCAL_DAEMON');
      const elapsed = typeof performance !== 'undefined' ? Math.max(0, Math.round(performance.now() - t0)) : 0;
      return {
        endpoint,
        online: true,
        syncMode: 'CONNECTED_LOCAL_DAEMON',
        statusLabelTr: pickLocaleText({
          tr: 'Canlı Yerel Veri Bağlı',
          en: 'Live Local Data Connected',
        } as const),
        checkedAtIso,
        latencyMs: elapsed,
      };
    }
  } catch {
    // Zaman aşımında sessizce DISABLED_LOCAL_ONLY durumuna dön
  }

  setLocalSyncDaemonMode('DISABLED_LOCAL_ONLY');
  return {
    endpoint,
    online: false,
    syncMode: 'DISABLED_LOCAL_ONLY',
    statusLabelTr: pickLocaleText({
      tr: 'Yerel Servis Bekleniyor',
      en: 'Awaiting Local Service',
    } as const),
    checkedAtIso,
    latencyMs: null,
  };
}
