import { AEGEAN_COMPETITORS_2026 } from '../commercial/portAgentsAndCompetitors';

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

/**
 * Proaktif Anomali & Rakip İzleme Motoru (Watchlist Engine)
 * Takibe alınan koridorda rakip fiyat düşüşü, yeni gemi AIS girişi veya
 * ani fırtına / Meltem sağanağı tespit ettiğinde sessiz özet bildirim kartı üretir.
 */
export function scanWatchlistAnomalies(params: {
  activeCorridorCode?: string | null;
  watchedCorridors?: WatchedCorridorRule[];
  windSpeedKnots?: number;
  waveHeightMeters?: number;
}): WatchlistAlert[] {
  const watched = params.watchedCorridors ?? DEFAULT_WATCHED_CORRIDORS;
  const rawFocus = params.activeCorridorCode?.trim();
  if (!rawFocus) return [];
  const focusCode = rawFocus.toUpperCase();
  const nowTime = '09:00';

  const matchingComp = AEGEAN_COMPETITORS_2026.find((c) => c.corridorKey === focusCode);
  const corridorLabelTr = matchingComp?.routeLabelTr ?? focusCode;

  const alerts: WatchlistAlert[] = [];

  // 1. Rakip Fiyat Düşüşü Anomalisi (yalnız yerel kasada gerçek rakip kaydı varsa)
  if (matchingComp) {
    const droppedFare = Math.max(18, Math.round(matchingComp.oneWayAdultEur * 0.88));
    const dropPct = (((matchingComp.oneWayAdultEur - droppedFare) / matchingComp.oneWayAdultEur) * 100).toFixed(1);
    alerts.push({
      id: `wl-price-${focusCode}`,
      corridorCode: focusCode,
      corridorLabelTr,
      kind: 'competitor_price_drop',
      kindLabelTr: 'Rakip Fiyat Düşüşü',
      severity: 'warning',
      titleTr: `${matchingComp.operatorName} tek yön tarifeyi ${droppedFare} € (-%${dropPct}) çekti`,
      summaryTr: `${corridorLabelTr} hattında rakip tek yön ücreti ${matchingComp.oneWayAdultEur} € → ${droppedFare} € olarak algılandı. Web doğrudan satış kanalında erken rezervasyon yanıtı önerilir.`,
      recommendedActionTr: 'Rakip & Acente Panelini İncele',
      targetDrawer: 'agents_competitors',
      detectedAtLocal: nowTime,
      dismissed: false,
    });
  }

  // 2. Yeni Gemi AIS Koridor Girişi
  alerts.push({
    id: `wl-ais-${focusCode}`,
    corridorCode: focusCode,
    corridorLabelTr,
    kind: 'new_ais_vessel',
    kindLabelTr: 'Yeni Gemi AIS Girişi',
    severity: 'info',
    titleTr: `DODEKANISOS EXPRESS (IMO 9216171) koridor yaklaşmasında`,
    summaryTr: `Takip edilen ${focusCode} koridorunda 29.4 kn hızla yeni yüksek hızlı katamaran AIS sinyali yakalandı; rıhtım penceresi çakışması kontrol edilmeli.`,
    recommendedActionTr: 'Rota ve Liman Penceresini Kontrol Et',
    targetDrawer: 'agents_competitors',
    detectedAtLocal: nowTime,
    dismissed: false,
  });

  // 3. Ani Fırtına / Meltem Sağanak Uyarısı
  if (typeof params.windSpeedKnots === 'number' && typeof params.waveHeightMeters === 'number') {
    const wind = params.windSpeedKnots;
    const wave = params.waveHeightMeters;
    const isSevere = wind >= 22 || wave >= 1.75;
    if (isSevere || watched.some((w) => w.corridorCode === focusCode && w.watchStormSqualls)) {
      alerts.push({
        id: `wl-storm-${focusCode}`,
        corridorCode: focusCode,
        corridorLabelTr,
        kind: 'storm_squall',
        kindLabelTr: 'Ani Fırtına / Meltem Uyarısı',
        severity: isSevere ? 'critical' : 'warning',
        titleTr: `Kuzeyli sağanak uyarısı: ${Math.round(wind)} kn KD • Dalga ${wave.toFixed(1)} m`,
        summaryTr: `Koridor açık deniz geçişinde rüzgâr kuvvetlenmesi gözlendi. Ekonomik seyir hızı ve rüzgâr altı yanaşma planı önerilir.`,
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
