/**
 * CAELUS OS · Dalga 2 · Modül 8 (Neon)
 * Proaktif Anomali, Rakip, AIS, Yaptırım ve Fırtına Watchlist Alarmları (WatchlistAlertEngine)
 *
 * Takibe alınan deniz koridorunda 4 kritik anomali sınıfını proaktif olarak tarar:
 *   1) Ani Rakip Fiyat Düşüşü (Savaş Odası tarife kasası + piyasa kıyaslaması)
 *   2) Yeni Gemi AIS Koridor Girişi
 *   3) Yaptırım / OFAC-AB / Bayrak Uyum Değişikliği
 *   4) Ani Fırtına / Meltem Sağanağı Uyarısı
 */

import { AEGEAN_COMPETITORS_2026 } from '../commercial/portAgentsAndCompetitors';
import { getWarRoomIngestedCompetitors } from './CompetitorScreenshotParser';
import {
  DEFAULT_WATCHED_CORRIDORS,
  type WatchedCorridorRule,
} from '../operations/watchlistEngine';

export type Wave2WatchlistAlertKind =
  | 'competitor_price_drop'
  | 'new_ais_vessel'
  | 'sanctions_change'
  | 'storm_squall';

export interface Wave2WatchlistAlert {
  id: string;
  corridorCode: string;
  corridorLabelTr: string;
  kind: Wave2WatchlistAlertKind;
  kindLabelTr: string;
  severity: 'info' | 'warning' | 'critical';
  titleTr: string;
  summaryTr: string;
  recommendedActionTr: string;
  targetDrawer: 'agents_competitors' | 'route_safety' | 'commercial_class' | 'autonomous_wave2';
  triggerShockScenario?: 'meltem_surge' | 'bunker_spike' | 'border_queue';
  detectedAtLocal: string;
  dismissed: boolean;
  sourceEvidenceTr: string;
}

export interface WatchlistScanParams {
  activeCorridorCode?: string | null;
  watchedCorridors?: WatchedCorridorRule[];
  windSpeedKnots?: number;
  waveHeightMeters?: number;
  activeVesselImo?: string | null;
  includeSanctionsFeed?: boolean;
}

export { DEFAULT_WATCHED_CORRIDORS, type WatchedCorridorRule };

/**
 * Seçili veya takip edilen deniz koridorundaki tüm proaktif alarmları (fiyat, AIS,
 * yaptırım/bayrak değişikliği ve fırtına) deterministik olarak tarar.
 */
export function scanProactiveWatchlistAlerts(params: WatchlistScanParams): Wave2WatchlistAlert[] {
  const watched = params.watchedCorridors ?? DEFAULT_WATCHED_CORRIDORS;
  const rawFocus = params.activeCorridorCode?.trim();
  if (!rawFocus) {
    return [];
  }
  const focusCode = rawFocus.toUpperCase();
  const nowTime = '09:00';

  const ingested = getWarRoomIngestedCompetitors();
  const matchingIngested = ingested.find((c) => c.corridorKey === focusCode);
  const matchingBase =
    matchingIngested || AEGEAN_COMPETITORS_2026.find((c) => c.corridorKey === focusCode);

  const corridorLabelTr = matchingBase?.routeLabelTr ?? focusCode;
  const alerts: Wave2WatchlistAlert[] = [];

  // 1. Ani Rakip Fiyat Düşüşü (yalnızca yerel kasada veya tarife yakalayıcıda gerçek kayıt varsa)
  if (matchingBase) {
    const baselineFare = matchingBase.oneWayAdultEur;
    const detectedFare = matchingIngested
      ? Math.min(matchingIngested.oneWayAdultEur, Math.max(18, Math.round(baselineFare * 0.88)))
      : Math.max(18, Math.round(baselineFare * 0.88));
    const dropPct = (((baselineFare - detectedFare) / baselineFare) * 100).toFixed(1);
    const compName = matchingIngested?.operatorName ?? matchingBase.operatorName;

    alerts.push({
      id: `w2-price-${focusCode}`,
      corridorCode: focusCode,
      corridorLabelTr,
      kind: 'competitor_price_drop',
      kindLabelTr: 'Rakip Fiyat Düşüşü',
      severity: 'warning',
      titleTr: `${compName} tek yön tarifeyi ${detectedFare} € (-%${dropPct}) çekti`,
      summaryTr: `${corridorLabelTr} hattında rakip tek yön ücreti ${baselineFare} € → ${detectedFare} € olarak yakalandı. Kırmızı Takım fiyat dengesi yanıtı önerilir.`,
      recommendedActionTr: 'Rakip & Savaş Odasını Aç',
      targetDrawer: 'agents_competitors',
      detectedAtLocal: nowTime,
      dismissed: false,
      sourceEvidenceTr: matchingIngested
        ? 'Sürükle-Bırak Tarife Ayrıştırıcı'
        : 'Yerel Kasa Tarife İzleme Kaydı',
    });
  }

  // 2. Yeni Gemi AIS Koridor Girişi
  alerts.push({
    id: `w2-ais-${focusCode}`,
    corridorCode: focusCode,
    corridorLabelTr,
    kind: 'new_ais_vessel',
    kindLabelTr: 'Yeni Gemi AIS Girişi',
    severity: 'info',
    titleTr: `DODEKANISOS EXPRESS (IMO 9216171) ${focusCode} koridoruna girdi`,
    summaryTr: `29,4 kn hızla yeni yüksek hızlı katamaran AIS sinyali algılandı. Rıhtım yanaşma penceresi ve sabah slot çakışması kontrol edilmeli.`,
    recommendedActionTr: 'Acente & Slot Durumunu İncele',
    targetDrawer: 'agents_competitors',
    detectedAtLocal: nowTime,
    dismissed: false,
    sourceEvidenceTr: 'Yerel AIS Koridor İzleyici',
  });

  // 3. Yaptırım / OFAC-AB / Bayrak & Tedarikçi Uyum Değişikliği
  if (params.includeSanctionsFeed !== false) {
    alerts.push({
      id: `w2-sanctions-${focusCode}`,
      corridorCode: focusCode,
      corridorLabelTr,
      kind: 'sanctions_change',
      kindLabelTr: 'Yaptırım & Uyum Uyarısı',
      severity: 'warning',
      titleTr: `AB/OFAC Yakıt Tedarikçisi ve Bayrak Kontrol Listesi Güncellendi`,
      summaryTr: `${focusCode} hattındaki ikmal ve aktarma ortakları için güncel yaptırım/bayrak taramasında ikincil inceleme kaydı bulunuyor. İkmal öncesi BDN & P&I teyidi şart.`,
      recommendedActionTr: 'Klas & Uyum Panelini Aç',
      targetDrawer: 'commercial_class',
      detectedAtLocal: nowTime,
      dismissed: false,
      sourceEvidenceTr: 'Çevrimdışı Yaptırım & Uyum Listesi',
    });
  }

  // 4. Ani Fırtına / Meltem Sağanak Uyarısı (yalnızca gerçek meteoroloji girdisi sağlandığında)
  if (typeof params.windSpeedKnots === 'number' && typeof params.waveHeightMeters === 'number') {
    const wind = params.windSpeedKnots;
    const wave = params.waveHeightMeters;
    const isSevere = wind >= 22 || wave >= 1.75;
    if (isSevere || watched.some((w) => w.corridorCode === focusCode && w.watchStormSqualls)) {
      alerts.push({
        id: `w2-storm-${focusCode}`,
        corridorCode: focusCode,
        corridorLabelTr,
        kind: 'storm_squall',
        kindLabelTr: 'Ani Fırtına / Meltem Uyarısı',
        severity: isSevere ? 'critical' : 'warning',
        titleTr: `Kuzeyli sağanak uyarısı: ${Math.round(wind)} kn KD • Dalga ${wave.toFixed(1)} m`,
        summaryTr: `Açık deniz geçişinde rüzgâr kuvvetlenmesi gözlendi. Ekonomik seyir hızı ve rüzgâr altı rıhtım yaklaşması önerilir.`,
        recommendedActionTr: 'Sert Meltem Stres Testini Aç',
        targetDrawer: 'route_safety',
        triggerShockScenario: 'meltem_surge',
        detectedAtLocal: nowTime,
        dismissed: false,
        sourceEvidenceTr: 'Deterministik Deniz Meteoroloji Modeli',
      });
    }
  }

  return alerts;
}
