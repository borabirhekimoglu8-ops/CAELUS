import { isOnlineOptInActive } from '../core/offlineModeController';
import { CAELUS_DAEMON_ORIGIN, searchDaemonFts } from '../core/daemonBridgeClient';
import {
  createProvenanceEnvelope,
  type ProvenanceEnvelope,
  type SimClock,
} from '../core/provenance';
import { pickLocaleText } from '../i18n/activeLocale';

export interface PortWeatherSnapshot {
  windSpeedKnots: number;
  windDirectionDeg: number;
  windLabelTr: string;
  waveHeightMeters: number;
  airTempCelsius: number;
  seaTempCelsius: number;
  beaufortScale: number;
  visibilityNm: number;
  atmospherePhase: 'day' | 'dusk' | 'night' | 'storm';
  atmosphereWebpUrl: string;
  localTimeFormatted: string;
  advisoryTr: string;
}

const WEATHER_TTL_SECONDS = 1800; // 30 dakika TTL

function knotsToBeaufort(kn: number): number {
  if (kn < 1) return 0;
  if (kn < 4) return 1;
  if (kn < 7) return 2;
  if (kn < 11) return 3;
  if (kn < 17) return 4;
  if (kn < 22) return 5;
  if (kn < 28) return 6;
  if (kn < 34) return 7;
  return 8;
}

function degToLocalizedWindName(deg: number): string {
  const d = ((deg % 360) + 360) % 360;
  if (d >= 337.5 || d < 22.5) return pickLocaleText({ tr: 'Yıldız (K)', en: 'North (N)', el: 'Βόρειος (Β)', fr: 'Nord (N)' });
  if (d < 67.5) return pickLocaleText({ tr: 'Poyraz (KD)', en: 'Northeast (NE)', el: 'Βορειοανατολικός (ΒΑ)', fr: 'Nord-Est (NE)' });
  if (d < 112.5) return pickLocaleText({ tr: 'Gündoğusu (D)', en: 'East (E)', el: 'Ανατολικός (Α)', fr: 'Est (E)' });
  if (d < 157.5) return pickLocaleText({ tr: 'Keşişleme (GD)', en: 'Southeast (SE)', el: 'Νοτιοανατολικός (ΝΑ)', fr: 'Sud-Est (SE)' });
  if (d < 202.5) return pickLocaleText({ tr: 'Kıble (G)', en: 'South (S)', el: 'Νότιος (Ν)', fr: 'Sud (S)' });
  if (d < 247.5) return pickLocaleText({ tr: 'Lodos (GB)', en: 'Southwest (SW)', el: 'Νοτιοδυτικός (ΝΔ)', fr: 'Sud-Ouest (SO)' });
  if (d < 292.5) return pickLocaleText({ tr: 'Günbatısı (B)', en: 'West (W)', el: 'Δυτικός (Δ)', fr: 'Ouest (O)' });
  return pickLocaleText({ tr: 'Karayel (KB)', en: 'Northwest (NW)', el: 'Βορειοδυτικός (ΒΔ)', fr: 'Nord-Ouest (NO)' });
}

/**
 * Enjekte edilen zaman (`clock` veya sabit `Date`) üzerinden tamamen deterministik
 * sinoptik referans profili üretir. Çekirdekte örtük `Date.now()` çağrılmaz.
 */
export function computeDeterministicWeatherFallback(
  lat: number,
  lon: number,
  nowOrClock: Date | SimClock = new Date('2026-12-01T09:00:00.000Z')
): PortWeatherSnapshot {
  const now = 'nowDate' in nowOrClock ? nowOrClock.nowDate() : nowOrClock;
  const hour = now.getUTCHours();
  const dayOfMonth = now.getUTCDate();
  const seed = Math.abs(Math.sin(lat * 12.9898 + lon * 78.233 + dayOfMonth * 0.43));
  const windSpeedKnots = Number((9.5 + seed * 11.5).toFixed(1));
  const windDirectionDeg = Math.round((315 + seed * 55) % 360);
  const waveHeightMeters = Number((0.45 + (windSpeedKnots / 28) * 1.15).toFixed(2));
  const beaufortScale = knotsToBeaufort(windSpeedKnots);

  let atmospherePhase: PortWeatherSnapshot['atmospherePhase'] = 'day';
  if (beaufortScale >= 6 || waveHeightMeters >= 1.8) {
    atmospherePhase = 'storm';
  } else if (hour >= 7 && hour < 17) {
    atmospherePhase = 'day';
  } else if ((hour >= 5 && hour < 7) || (hour >= 17 && hour < 20)) {
    atmospherePhase = 'dusk';
  } else {
    atmospherePhase = 'night';
  }

  const webpMap: Record<PortWeatherSnapshot['atmospherePhase'], string> = {
    day: '/assets/atmosphere/aegean-day.webp',
    dusk: '/assets/atmosphere/aegean-dusk.webp',
    night: '/assets/atmosphere/aegean-night.webp',
    storm: '/assets/atmosphere/aegean-storm.webp',
  };

  const hh = String((hour + 3) % 24).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  const localTimeFormatted = `${hh}:${mm}`;

  const advisoryTr =
    beaufortScale >= 6
      ? pickLocaleText({
          tr: 'Sert rüzgâr uyarısı: Yüksek hızlı teknelerde hız sınırı ve konfor takibi önerilir.',
          en: 'Strong wind advisory: Speed restriction and passenger comfort monitoring advised for HSC.',
        })
      : beaufortScale >= 4
        ? pickLocaleText({
            tr: 'Orta kuvvette deniz: Planlanan tarife hızında düzenli sefer koşulları.',
            en: 'Moderate sea state: Normal passage conditions at scheduled service speed.',
          })
        : pickLocaleText({
            tr: 'Sakin deniz ve açık görüş: Optimum yakıt tüketimi ve tam zamanında yanaşma koşulu.',
            en: 'Calm sea and clear visibility: Optimal fuel burn and on-time berthing conditions.',
          });

  return {
    windSpeedKnots,
    windDirectionDeg,
    windLabelTr: degToLocalizedWindName(windDirectionDeg),
    waveHeightMeters,
    airTempCelsius: Number((17.5 + (38.5 - lat) * 1.4).toFixed(1)),
    seaTempCelsius: Number((18.8 + (38.5 - lat) * 1.1).toFixed(1)),
    beaufortScale,
    visibilityNm: beaufortScale >= 6 ? 5.5 : 10.0,
    atmospherePhase,
    atmosphereWebpUrl: webpMap[atmospherePhase],
    localTimeFormatted,
    advisoryTr,
  };
}

export async function fetchPortLiveWeatherEnvelope(
  lat: number,
  lon: number,
  clock: SimClock
): Promise<ProvenanceEnvelope<PortWeatherSnapshot>> {
  const base = computeDeterministicWeatherFallback(lat, lon, clock);
  const deterministicEnvelope = createProvenanceEnvelope({
    value: base,
    origin: 'COMPUTED_DETERMINISTIC',
    sourceUri: `caelus://synoptic-model/${lat.toFixed(3)},${lon.toFixed(3)}`,
    observedAtIso: clock.nowIso(),
    ttlSeconds: WEATHER_TTL_SECONDS,
    status: 'UNVERIFIED',
    clock,
  });

  // Tekil Yerel Kaynak Omurgası: Tarayıcı doğrudan internete çıkmaz; yalnızca 127.0.0.1:8787 üzerinden sorgular.
  if (!isOnlineOptInActive() || typeof window === 'undefined') {
    return deterministicEnvelope;
  }

  try {
    const hits = await searchDaemonFts(`weather ${lat.toFixed(1)} ${lon.toFixed(1)}`, 3, 600);
    const cur = hits[0]?.payload_json;
    if (
      !cur ||
      typeof cur.wind_speed_10m !== 'number' ||
      typeof cur.wind_direction_10m !== 'number'
    ) {
      return deterministicEnvelope;
    }

    const windKn = Number(cur.wind_speed_10m);
    const windDeg = Number(cur.wind_direction_10m);
    const tempC = typeof cur.temperature_2m === 'number' ? cur.temperature_2m : base.airTempCelsius;
    const bft = knotsToBeaufort(windKn);
    const waveM = Number(Math.max(0.25, (windKn / 24) * 1.1).toFixed(2));
    const phase: PortWeatherSnapshot['atmospherePhase'] =
      bft >= 6 ? 'storm' : base.atmospherePhase;

    const liveSnap: PortWeatherSnapshot = {
      ...base,
      windSpeedKnots: Number(windKn.toFixed(1)),
      windDirectionDeg: Math.round(windDeg),
      windLabelTr: degToLocalizedWindName(windDeg),
      airTempCelsius: Number(tempC.toFixed(1)),
      beaufortScale: bft,
      waveHeightMeters: waveM,
      atmospherePhase: phase,
      atmosphereWebpUrl: `/assets/atmosphere/aegean-${phase}.webp`,
    };

    return createProvenanceEnvelope({
      value: liveSnap,
      origin: 'INGEST_LIVE',
      sourceUri: `${CAELUS_DAEMON_ORIGIN}/api/search`,
      observedAtIso: clock.nowIso(),
      ttlSeconds: WEATHER_TTL_SECONDS,
      status: 'FRESH',
      clock,
    });
  } catch {
    return deterministicEnvelope;
  }
}

export async function fetchPortLiveWeather(
  lat: number,
  lon: number,
  clock?: SimClock
): Promise<PortWeatherSnapshot> {
  const effectiveClock: SimClock = clock ?? (() => {
    const nowDateObj = new Date();
    const nowMsVal = nowDateObj.getTime();
    const nowIsoStr = nowDateObj.toISOString();
    return {
      nowMs: () => nowMsVal,
      nowIso: () => nowIsoStr,
      nowDate: () => new Date(nowMsVal),
    };
  })();
  const env = await fetchPortLiveWeatherEnvelope(lat, lon, effectiveClock);
  return env.value;
}
