import { AEGEAN_COMPETITORS_2026 } from '../commercial/portAgentsAndCompetitors';
import { getWarRoomIngestedCompetitors } from '../automation/CompetitorScreenshotParser';

export type WatchlistAlertKind = 'competitor_price_drop' | 'new_ais_vessel' | 'storm_squall';

export interface WatchlistAlert {
  id: string;
  corridorCode: string;
  corridorLabelTr: string;
  kind: WatchlistAlertKind;
  kindLabelTr: string;
  severity: 'info' | 'warning' | 'critical';
  titleTr: string;
  summaryTr: string;
  recommendedActionTr: string;
  targetDrawer: 'agents_competitors' | 'route_safety' | 'commercial_class';
  triggerShockScenario?: 'meltem_surge' | 'bunker_spike' | 'border_queue';
  detectedAtLocal: string;
  dismissed: boolean;
}

export interface WatchedCorridorRule {
  corridorCode: string;
  labelTr: string;
  watchCompetitorPricing: boolean;
  watchAisEntries: boolean;
  watchStormSqualls: boolean;
}

export const DEFAULT_WATCHED_CORRIDORS: WatchedCorridorRule[] = [
  {
    corridorCode: 'TRSEF-GRSMI',
    labelTr: 'Seferihisar (Sığacık) – Samos',
    watchCompetitorPricing: true,
    watchAisEntries: true,
    watchStormSqualls: true,
  },
  {
    corridorCode: 'TRKUS-GRSMI',
    labelTr: 'Kuşadası – Samos',
    watchCompetitorPricing: true,
    watchAisEntries: true,
    watchStormSqualls: true,
  },
  {
    corridorCode: 'TRCES-GRJKH',
    labelTr: 'Çeşme – Sakız (Chios)',
    watchCompetitorPricing: true,
    watchAisEntries: true,
    watchStormSqualls: true,
  },
];

export interface ObservedAisCorridorTarget {
  vesselName: string;
  imo?: string;
  mmsi?: string;
  speedKnots: number;
  sourceLabelTr?: string;
}

export interface ObservedCompetitorPriceChange {
  operatorName: string;
  previousFareEur: number;
  currentFareEur: number;
  sourceLabelTr?: string;
}

export const DEFAULT_STORM_WIND_THRESHOLD_KNOTS = 22;
export const DEFAULT_STORM_WAVE_THRESHOLD_METERS = 1.75;

/**
 * Proaktif Anomali & Rakip İzleme Motoru (Watchlist Engine — Sıfır Sahte Veri / Zero-Fake)
 *
 * Yalnızca şu gerçek tetikleyiciler gerçekleştiğinde alarm üretir:
 *   1) Gerçek yerel kasa fiyat değişimi (tarife yakalayıcıda taban fiyattan düşük gerçek fiyat
 *      veya dışarıdan bildirilen doğrulanmış `observedCompetitorFare` düşüşü — yapay %12 indirim YOK)
 *   2) Gerçek AIS / NMEA / daemon hedefi (`observedAisTarget` veya `observedAisTargets` — rakip listesinden sentetik gemi YOK)
 *   3) Gerçek meteoroloji eşiği aşımı (`windSpeedKnots >= windThresholdKnots` veya `waveHeightMeters >= waveThresholdMeters`)
 */
export function scanWatchlistAnomalies(params: {
  activeCorridorCode?: string | null;
  watchedCorridors?: WatchedCorridorRule[];
  windSpeedKnots?: number;
  waveHeightMeters?: number;
  windThresholdKnots?: number;
  waveThresholdMeters?: number;
  observedCompetitorFare?: ObservedCompetitorPriceChange | null;
  observedAisTarget?: ObservedAisCorridorTarget | null;
  observedAisTargets?: ObservedAisCorridorTarget[];
  observedAtLocal?: string;
}): WatchlistAlert[] {
  const watched = params.watchedCorridors ?? DEFAULT_WATCHED_CORRIDORS;
  const rawFocus = params.activeCorridorCode?.trim();
  if (!rawFocus) return [];
  const focusCode = rawFocus.toUpperCase();
  const nowTime = params.observedAtLocal ?? new Date().toISOString().slice(11, 16);

  const matchingVaultBase = AEGEAN_COMPETITORS_2026.find((c) => c.corridorKey === focusCode);
  const matchingIngested = getWarRoomIngestedCompetitors().find(
    (c) => c.corridorKey === focusCode
  );
  const corridorRule = watched.find((w) => w.corridorCode === focusCode);
  const corridorLabelTr =
    matchingIngested?.routeLabelTr ??
    matchingVaultBase?.routeLabelTr ??
    corridorRule?.labelTr ??
    focusCode;

  const alerts: WatchlistAlert[] = [];

  // 1. Gerçek Rakip Fiyat Değişimi (yalnızca doğrulanmış düşüş varsa — yapay * 0.88 YOK)
  if (corridorRule?.watchCompetitorPricing ?? true) {
    let realPriceChange: ObservedCompetitorPriceChange | null = null;

    if (
      params.observedCompetitorFare &&
      Number.isFinite(params.observedCompetitorFare.previousFareEur) &&
      Number.isFinite(params.observedCompetitorFare.currentFareEur) &&
      params.observedCompetitorFare.previousFareEur > 0 &&
      params.observedCompetitorFare.currentFareEur < params.observedCompetitorFare.previousFareEur
    ) {
      realPriceChange = params.observedCompetitorFare;
    } else if (
      matchingVaultBase &&
      matchingIngested &&
      matchingIngested.oneWayAdultEur > 0 &&
      matchingIngested.oneWayAdultEur < matchingVaultBase.oneWayAdultEur
    ) {
      realPriceChange = {
        operatorName: matchingIngested.operatorName,
        previousFareEur: matchingVaultBase.oneWayAdultEur,
        currentFareEur: matchingIngested.oneWayAdultEur,
        sourceLabelTr: 'Yerel Kasa Tarife Karşılaştırması',
      };
    }

    if (realPriceChange) {
      const dropPct = (
        ((realPriceChange.previousFareEur - realPriceChange.currentFareEur) /
          realPriceChange.previousFareEur) *
        100
      ).toFixed(1);
      alerts.push({
        id: `wl-price-${focusCode}`,
        corridorCode: focusCode,
        corridorLabelTr,
        kind: 'competitor_price_drop',
        kindLabelTr: 'Rakip Fiyat Düşüşü',
        severity: 'warning',
        titleTr: `${realPriceChange.operatorName} tek yön tarifeyi ${realPriceChange.currentFareEur} € (-%${dropPct}) çekti`,
        summaryTr: `${corridorLabelTr} hattında doğrulanmış rakip tek yön ücreti ${realPriceChange.previousFareEur} € → ${realPriceChange.currentFareEur} € olarak güncellendi. Web doğrudan satış kanalında erken rezervasyon yanıtı önerilir.`,
        recommendedActionTr: 'Rakip & Acente Panelini İncele',
        targetDrawer: 'agents_competitors',
        detectedAtLocal: nowTime,
        dismissed: false,
      });
    }
  }

  // 2. Gerçek AIS / NMEA / Daemon Hedefi (rakip listesinden sentetik AIS gemisi üretilmez!)
  if (corridorRule?.watchAisEntries ?? true) {
    const realTargets: ObservedAisCorridorTarget[] = [
      ...(params.observedAisTarget ? [params.observedAisTarget] : []),
      ...(Array.isArray(params.observedAisTargets) ? params.observedAisTargets : []),
    ].filter((t) => Boolean(t && t.vesselName && Number.isFinite(t.speedKnots)));

    for (let idx = 0; idx < realTargets.length; idx++) {
      const aisSource = realTargets[idx];
      const imoLabel = aisSource.imo ? ` (IMO ${aisSource.imo})` : '';
      alerts.push({
        id: idx === 0 ? `wl-ais-${focusCode}` : `wl-ais-${focusCode}-${idx}`,
        corridorCode: focusCode,
        corridorLabelTr,
        kind: 'new_ais_vessel',
        kindLabelTr: 'Yeni Gemi AIS Girişi',
        severity: 'info',
        titleTr: `${aisSource.vesselName}${imoLabel} koridor yaklaşmasında`,
        summaryTr: `Takip edilen ${focusCode} koridorunda ${aisSource.speedKnots} kn hızla gerçek AIS/NMEA yaklaşma izi yakalandı; rıhtım penceresi çakışması kontrol edilmeli.`,
        recommendedActionTr: 'Rota ve Liman Penceresini Kontrol Et',
        targetDrawer: 'agents_competitors',
        detectedAtLocal: nowTime,
        dismissed: false,
      });
    }
  }

  // 3. Gerçek Meteoroloji Eşiği Aşımı (yalnızca rüzgar >= eşik veya dalga >= eşik olduğunda)
  if (
    (corridorRule?.watchStormSqualls ?? true) &&
    typeof params.windSpeedKnots === 'number' &&
    typeof params.waveHeightMeters === 'number' &&
    Number.isFinite(params.windSpeedKnots) &&
    Number.isFinite(params.waveHeightMeters)
  ) {
    const wind = params.windSpeedKnots;
    const wave = params.waveHeightMeters;
    const windLimit = params.windThresholdKnots ?? DEFAULT_STORM_WIND_THRESHOLD_KNOTS;
    const waveLimit = params.waveThresholdMeters ?? DEFAULT_STORM_WAVE_THRESHOLD_METERS;
    const thresholdExceeded = wind >= windLimit || wave >= waveLimit;

    if (thresholdExceeded) {
      const isCritical = wind >= windLimit + 6 || wave >= waveLimit + 0.5;
      alerts.push({
        id: `wl-storm-${focusCode}`,
        corridorCode: focusCode,
        corridorLabelTr,
        kind: 'storm_squall',
        kindLabelTr: 'Ani Fırtına / Meltem Uyarısı',
        severity: isCritical ? 'critical' : 'warning',
        titleTr: `Meteoroloji eşiği aşıldı: ${Math.round(wind)} kn • Dalga ${wave.toFixed(1)} m`,
        summaryTr: `Koridor açık deniz geçişinde rüzgâr (${wind.toFixed(1)} kn ≥ ${windLimit} kn) veya dalga (${wave.toFixed(2)} m ≥ ${waveLimit} m) emniyet eşiği aşıldı. Ekonomik seyir hızı ve rüzgâr altı yanaşma planı önerilir.`,
        recommendedActionTr: 'Sert Meltem Stres Testini Aç',
        targetDrawer: 'route_safety',
        triggerShockScenario: 'meltem_surge',
        detectedAtLocal: nowTime,
        dismissed: false,
      });
    }
  }

  return alerts;
}
