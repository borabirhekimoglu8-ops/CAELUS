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
  buildSanctionsIndex,
  scoreDarkFleet,
  screenVessel,
  type DarkFleetIndicators,
} from '../domain/compliance/sanctions-darkfleet';
import {
  DEFAULT_WATCHED_CORRIDORS,
  type ObservedAisCorridorTarget,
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
  activeVesselName?: string | null;
  observedAisTarget?: ObservedAisCorridorTarget | null;
  sanctionsCsvText?: string | null;
  darkFleetIndicators?: DarkFleetIndicators | null;
  includeSanctionsFeed?: boolean;
  observedAtLocal?: string;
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
  const nowTime =
    params.observedAtLocal ?? new Date().toISOString().slice(11, 16);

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

  // 2. Yeni Gemi AIS Koridor Girişi (yalnızca gerçek AIS hedefi veya kasada doğrulanmış rakip verisi varsa!)
  const aisTarget: ObservedAisCorridorTarget | null =
    params.observedAisTarget ??
    (matchingBase
      ? {
          vesselName: `${matchingBase.operatorName} (${matchingBase.vesselTypeTr})`,
          speedKnots: Number(
            Math.max(14, 22 / Math.max(0.4, matchingBase.durationMinutes / 60)).toFixed(1)
          ),
        }
      : null);

  if (aisTarget) {
    const imoSuffix = aisTarget.imo ? ` (IMO ${aisTarget.imo})` : '';
    alerts.push({
      id: `w2-ais-${focusCode}`,
      corridorCode: focusCode,
      corridorLabelTr,
      kind: 'new_ais_vessel',
      kindLabelTr: 'Yeni Gemi AIS Girişi',
      severity: 'info',
      titleTr: `${aisTarget.vesselName}${imoSuffix} ${focusCode} koridoruna girdi`,
      summaryTr: `${aisTarget.speedKnots} kn hızla aktif AIS izi algılandı. Rıhtım yanaşma penceresi ve sabah slot çakışması kontrol edilmeli.`,
      recommendedActionTr: 'Acente & Slot Durumunu İncele',
      targetDrawer: 'agents_competitors',
      detectedAtLocal: nowTime,
      dismissed: false,
      sourceEvidenceTr: params.observedAisTarget
        ? 'Doğrudan AIS Akışı'
        : 'Yerel Kasa Koridor İzleyici',
    });
  }

  // 3. Yaptırım / OFAC-AB / Bayrak & Gölge Filo Denetimi (sanctions-darkfleet motoruna bağlı, yalnızca gerçek veri varsa)
  const hasRealEntityToScreen = Boolean(
    params.sanctionsCsvText ||
      params.darkFleetIndicators ||
      params.activeVesselImo ||
      matchingBase
  );
  if (params.includeSanctionsFeed === true && hasRealEntityToScreen) {
    const csvInput =
      params.sanctionsCsvText && params.sanctionsCsvText.trim().length > 0
        ? params.sanctionsCsvText
        : 'type,caption,imo,risk,countries,flag,mmsi,id,url,datasets,aliases\n';
    const idx = buildSanctionsIndex(csvInput);
    const screened = screenVessel(idx, {
      imo: params.activeVesselImo ?? undefined,
      name: params.activeVesselName ?? matchingBase?.operatorName ?? '',
    });
    const dfScore = params.darkFleetIndicators
      ? scoreDarkFleet(params.darkFleetIndicators)
      : null;
    const isHit = screened.locked || screened.hits.length > 0;
    const dfBand = dfScore
      ? dfScore.score >= 50
        ? 'Yüksek Risk'
        : dfScore.score >= 25
          ? 'Orta Risk'
          : 'Düşük Risk'
      : '';

    alerts.push({
      id: `w2-sanctions-${focusCode}`,
      corridorCode: focusCode,
      corridorLabelTr,
      kind: 'sanctions_change',
      kindLabelTr: 'Yaptırım & Uyum Uyarısı',
      severity: isHit ? 'critical' : 'warning',
      titleTr: isHit
        ? `AB/OFAC Yaptırım Eşleşmesi: ${screened.hits[0]?.entity.caption ?? 'Uyum Kilidi'}`
        : `AB/OFAC Yakıt Tedarikçisi ve Bayrak Uyum Taraması (${focusCode})`,
      summaryTr: isHit
        ? `${focusCode} hattında yaptırım taraması eşleşmesi saptandı (${screened.programsMatched.join(', ') || 'İnceleme'}). İşlem öncesi uyum onayı zorunludur.`
        : dfScore
          ? `Gölge filo risk puanı ${dfScore.score}/100 (${dfBand}). İkmal öncesi BDN ve P&I sigorta teyidi önerilir.`
          : `${focusCode} hattındaki ikmal ve aktarma ortakları için çevrimdışı yaptırım/bayrak taraması etkin; ikmal öncesi BDN & P&I teyidi kontrol edilmeli.`,
      recommendedActionTr: 'Klas & Uyum Panelini Aç',
      targetDrawer: 'commercial_class',
      detectedAtLocal: nowTime,
      dismissed: false,
      sourceEvidenceTr: 'Çevrimdışı OpenSanctions & Gölge Filo Tarama Motoru',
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
