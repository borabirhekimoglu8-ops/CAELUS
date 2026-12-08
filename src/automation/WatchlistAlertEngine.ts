/**
 * CAELUS OS · Dalga 2 · Modül 8 (Neon)
 * Proaktif Anomali, Rakip, AIS, Yaptırım ve Fırtına Watchlist Alarmları (WatchlistAlertEngine)
 *
 * Sıfır Sahte Veri (Zero-Fake):
 *   1) Ani Rakip Fiyat Düşüşü — yalnızca gerçek yerel kasa/tarife farkı veya doğrulanmış gözlemde
 *   2) Yeni Gemi AIS Koridor Girişi — yalnızca gerçek NMEA/AIS/daemon hedefinde
 *   3) Yaptırım / OFAC-AB / Bayrak Uyum Değişikliği — gerçek tarama girdisinde
 *   4) Ani Fırtına / Meltem Sağanağı Uyarısı — yalnızca gerçek rüzgâr/dalga eşiği aşıldığında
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
  DEFAULT_STORM_WAVE_THRESHOLD_METERS,
  DEFAULT_STORM_WIND_THRESHOLD_KNOTS,
  DEFAULT_WATCHED_CORRIDORS,
  type ObservedAisCorridorTarget,
  type ObservedCompetitorPriceChange,
  type WatchedCorridorRule,
} from '../operations/watchlistEngine';
import { pickLocaleText } from '../i18n/activeLocale';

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
  windThresholdKnots?: number;
  waveThresholdMeters?: number;
  activeVesselImo?: string | null;
  activeVesselName?: string | null;
  observedCompetitorFare?: ObservedCompetitorPriceChange | null;
  observedAisTarget?: ObservedAisCorridorTarget | null;
  observedAisTargets?: ObservedAisCorridorTarget[];
  sanctionsCsvText?: string | null;
  darkFleetIndicators?: DarkFleetIndicators | null;
  includeSanctionsFeed?: boolean;
  observedAtLocal?: string;
}

export { DEFAULT_WATCHED_CORRIDORS, type WatchedCorridorRule };

/**
 * Seçili veya takip edilen deniz koridorundaki gerçek anomalileri (doğrulanmış fiyat düşüşü,
 * gerçek AIS hedefi, yaptırım/gölge filo eşleşmesi ve gerçek meteoroloji eşiği aşımı) tarar.
 */
export function scanProactiveWatchlistAlerts(params: WatchlistScanParams): Wave2WatchlistAlert[] {
  const watched = params.watchedCorridors ?? DEFAULT_WATCHED_CORRIDORS;
  const rawFocus = params.activeCorridorCode?.trim();
  if (!rawFocus) {
    return [];
  }
  const focusCode = rawFocus.toUpperCase();
  const nowTime = params.observedAtLocal ?? new Date().toISOString().slice(11, 16);

  const ingested = getWarRoomIngestedCompetitors();
  const matchingIngested = ingested.find((c) => c.corridorKey === focusCode);
  const matchingVaultBase = AEGEAN_COMPETITORS_2026.find((c) => c.corridorKey === focusCode);
  const corridorRule = watched.find((w) => w.corridorCode === focusCode);

  const corridorLabelTr =
    matchingIngested?.routeLabelTr ??
    matchingVaultBase?.routeLabelTr ??
    corridorRule?.labelTr ??
    focusCode;
  const alerts: Wave2WatchlistAlert[] = [];

  // 1. Gerçek Rakip Fiyat Düşüşü (yapay -%12 indirim kaldırıldı)
  if (corridorRule?.watchCompetitorPricing ?? true) {
    let realDrop: ObservedCompetitorPriceChange | null = null;
    if (
      params.observedCompetitorFare &&
      params.observedCompetitorFare.previousFareEur > 0 &&
      params.observedCompetitorFare.currentFareEur < params.observedCompetitorFare.previousFareEur
    ) {
      realDrop = params.observedCompetitorFare;
    } else if (
      matchingVaultBase &&
      matchingIngested &&
      matchingIngested.oneWayAdultEur > 0 &&
      matchingIngested.oneWayAdultEur < matchingVaultBase.oneWayAdultEur
    ) {
      realDrop = {
        operatorName: matchingIngested.operatorName,
        previousFareEur: matchingVaultBase.oneWayAdultEur,
        currentFareEur: matchingIngested.oneWayAdultEur,
        sourceLabelTr: pickLocaleText({
          tr: 'Sürükle-Bırak Tarife Ayrıştırıcı vs Yerel Kasa',
          en: 'Drag-and-Drop Tariff Parser vs Local Vault',
        }),
      };
    }

    if (realDrop) {
      const dropPct = (
        ((realDrop.previousFareEur - realDrop.currentFareEur) / realDrop.previousFareEur) *
        100
      ).toFixed(1);
      alerts.push({
        id: `w2-price-${focusCode}`,
        corridorCode: focusCode,
        corridorLabelTr,
        kind: 'competitor_price_drop',
        kindLabelTr: pickLocaleText({ tr: 'Rakip Fiyat Düşüşü', en: 'Competitor Price Drop' }),
        severity: 'warning',
        titleTr: pickLocaleText({
          tr: `${realDrop.operatorName} tek yön tarifeyi ${realDrop.currentFareEur} € (-%${dropPct}) çekti`,
          en: `${realDrop.operatorName} cut one-way fare to €${realDrop.currentFareEur} (-${dropPct}%)`,
        }),
        summaryTr: pickLocaleText({
          tr: `${corridorLabelTr} hattında doğrulanmış rakip tek yön ücreti ${realDrop.previousFareEur} € → ${realDrop.currentFareEur} € olarak yakalandı. Kırmızı Takım fiyat dengesi yanıtı önerilir.`,
          en: `Verified competitor one-way fare on ${corridorLabelTr} dropped from €${realDrop.previousFareEur} to €${realDrop.currentFareEur}. Red Team price equilibrium response is recommended.`,
        }),
        recommendedActionTr: pickLocaleText({
          tr: 'Rakip & Savaş Odasını Aç',
          en: 'Open Competitors & War Room',
        }),
        targetDrawer: 'agents_competitors',
        detectedAtLocal: nowTime,
        dismissed: false,
        sourceEvidenceTr:
          realDrop.sourceLabelTr ||
          pickLocaleText({
            tr: 'Yerel Kasa Tarife Karşılaştırması',
            en: 'Local Vault Tariff Comparison',
          }),
      });
    }
  }

  // 2. Gerçek Gemi AIS / NMEA Koridor Girişi (rakip listesinden sentetik gemi üretilmez)
  if (corridorRule?.watchAisEntries ?? true) {
    const targets: ObservedAisCorridorTarget[] = [
      ...(params.observedAisTarget ? [params.observedAisTarget] : []),
      ...(Array.isArray(params.observedAisTargets) ? params.observedAisTargets : []),
    ].filter((t) => Boolean(t && t.vesselName && Number.isFinite(t.speedKnots)));

    for (let idx = 0; idx < targets.length; idx++) {
      const aisTarget = targets[idx];
      const imoSuffix = aisTarget.imo ? ` (IMO ${aisTarget.imo})` : '';
      alerts.push({
        id: idx === 0 ? `w2-ais-${focusCode}` : `w2-ais-${focusCode}-${idx}`,
        corridorCode: focusCode,
        corridorLabelTr,
        kind: 'new_ais_vessel',
        kindLabelTr: pickLocaleText({ tr: 'Yeni Gemi AIS Girişi', en: 'New AIS Vessel Entry' }),
        severity: 'info',
        titleTr: pickLocaleText({
          tr: `${aisTarget.vesselName}${imoSuffix} ${focusCode} koridoruna girdi`,
          en: `${aisTarget.vesselName}${imoSuffix} entered corridor ${focusCode}`,
        }),
        summaryTr: pickLocaleText({
          tr: `${aisTarget.speedKnots} kn hızla gerçek AIS/NMEA izi algılandı. Rıhtım yanaşma penceresi ve sabah slot çakışması kontrol edilmeli.`,
          en: `Live AIS/NMEA track detected at ${aisTarget.speedKnots} kn. Verify berth approach window and morning slot conflict.`,
        }),
        recommendedActionTr: pickLocaleText({
          tr: 'Acente & Slot Durumunu İncele',
          en: 'Inspect Agency & Slot Status',
        }),
        targetDrawer: 'agents_competitors',
        detectedAtLocal: nowTime,
        dismissed: false,
        sourceEvidenceTr:
          aisTarget.sourceLabelTr ||
          pickLocaleText({ tr: 'Doğrudan AIS / NMEA Akışı', en: 'Direct AIS / NMEA Stream' }),
      });
    }
  }

  // 3. Yaptırım / OFAC-AB / Bayrak & Gölge Filo Denetimi
  const hasRealEntityToScreen = Boolean(
    params.sanctionsCsvText ||
      params.darkFleetIndicators ||
      params.activeVesselImo ||
      matchingVaultBase
  );
  if (params.includeSanctionsFeed === true && hasRealEntityToScreen) {
    const csvInput =
      params.sanctionsCsvText && params.sanctionsCsvText.trim().length > 0
        ? params.sanctionsCsvText
        : 'type,caption,imo,risk,countries,flag,mmsi,id,url,datasets,aliases\n';
    const idx = buildSanctionsIndex(csvInput);
    const screened = screenVessel(idx, {
      imo: params.activeVesselImo ?? undefined,
      name: params.activeVesselName ?? matchingVaultBase?.operatorName ?? '',
    });
    const dfScore = params.darkFleetIndicators
      ? scoreDarkFleet(params.darkFleetIndicators)
      : null;
    const isHit = screened.locked || screened.hits.length > 0;
    const dfBand = dfScore
      ? dfScore.score >= 50
        ? pickLocaleText({ tr: 'Yüksek Risk', en: 'High Risk' })
        : dfScore.score >= 25
          ? pickLocaleText({ tr: 'Orta Risk', en: 'Medium Risk' })
          : pickLocaleText({ tr: 'Düşük Risk', en: 'Low Risk' })
      : '';

    alerts.push({
      id: `w2-sanctions-${focusCode}`,
      corridorCode: focusCode,
      corridorLabelTr,
      kind: 'sanctions_change',
      kindLabelTr: pickLocaleText({
        tr: 'Yaptırım & Uyum Uyarısı',
        en: 'Sanctions & Compliance Alert',
      }),
      severity: isHit ? 'critical' : 'warning',
      titleTr: isHit
        ? pickLocaleText({
            tr: `AB/OFAC Yaptırım Eşleşmesi: ${screened.hits[0]?.entity.caption ?? 'Uyum Kilidi'}`,
            en: `EU/OFAC Sanctions Match: ${screened.hits[0]?.entity.caption ?? 'Compliance Lock'}`,
          })
        : pickLocaleText({
            tr: `AB/OFAC Yakıt Tedarikçisi ve Bayrak Uyum Taraması (${focusCode})`,
            en: `EU/OFAC Bunker Supplier & Flag Compliance Screening (${focusCode})`,
          }),
      summaryTr: isHit
        ? pickLocaleText({
            tr: `${focusCode} hattında yaptırım taraması eşleşmesi saptandı (${screened.programsMatched.join(', ') || 'İnceleme'}). İşlem öncesi uyum onayı zorunludur.`,
            en: `Sanctions match detected on ${focusCode} (${screened.programsMatched.join(', ') || 'Review'}). Compliance sign-off is required before operation.`,
          })
        : dfScore
          ? pickLocaleText({
              tr: `Gölge filo risk puanı ${dfScore.score}/100 (${dfBand}). İkmal öncesi BDN ve P&I sigorta teyidi önerilir.`,
              en: `Dark fleet risk score ${dfScore.score}/100 (${dfBand}). Verify BDN and P&I coverage prior to bunkering.`,
            })
          : pickLocaleText({
              tr: `${focusCode} hattındaki ikmal ve aktarma ortakları için çevrimdışı yaptırım/bayrak taraması etkin; ikmal öncesi BDN & P&I teyidi kontrol edilmeli.`,
              en: `Offline sanctions and flag screening active for bunker and transfer counterparties on ${focusCode}; confirm BDN & P&I documentation prior to supply.`,
            }),
      recommendedActionTr: pickLocaleText({
        tr: 'Klas & Uyum Panelini Aç',
        en: 'Open Class & Compliance Panel',
      }),
      targetDrawer: 'commercial_class',
      detectedAtLocal: nowTime,
      dismissed: false,
      sourceEvidenceTr: pickLocaleText({
        tr: 'Çevrimdışı OpenSanctions & Gölge Filo Tarama Motoru',
        en: 'Offline OpenSanctions & Dark Fleet Screening Engine',
      }),
    });
  }

  // 4. Gerçek Meteoroloji Eşiği Aşımı (yalnızca rüzgâr veya dalga eşiği aşıldığında)
  if (
    (corridorRule?.watchStormSqualls ?? true) &&
    typeof params.windSpeedKnots === 'number' &&
    typeof params.waveHeightMeters === 'number'
  ) {
    const wind = params.windSpeedKnots;
    const wave = params.waveHeightMeters;
    const windLimit = params.windThresholdKnots ?? DEFAULT_STORM_WIND_THRESHOLD_KNOTS;
    const waveLimit = params.waveThresholdMeters ?? DEFAULT_STORM_WAVE_THRESHOLD_METERS;
    const exceeded = wind >= windLimit || wave >= waveLimit;
    if (exceeded) {
      const isSevere = wind >= windLimit + 4 || wave >= waveLimit + 0.35;
      alerts.push({
        id: `w2-storm-${focusCode}`,
        corridorCode: focusCode,
        corridorLabelTr,
        kind: 'storm_squall',
        kindLabelTr: pickLocaleText({
          tr: 'Ani Fırtına / Meltem Uyarısı',
          en: 'Sudden Storm / Meltemi Alert',
        }),
        severity: isSevere ? 'critical' : 'warning',
        titleTr: pickLocaleText({
          tr: `Meteoroloji eşiği aşıldı: ${Math.round(wind)} kn • Dalga ${wave.toFixed(1)} m`,
          en: `Weather threshold exceeded: ${Math.round(wind)} kn • Wave ${wave.toFixed(1)} m`,
        }),
        summaryTr: pickLocaleText({
          tr: `Açık deniz geçişinde rüzgâr (${wind.toFixed(1)} kn) veya dalga (${wave.toFixed(2)} m) emniyet eşiğini aştı. Ekonomik seyir hızı ve rüzgâr altı rıhtım yaklaşması önerilir.`,
          en: `Offshore wind (${wind.toFixed(1)} kn) or wave height (${wave.toFixed(2)} m) exceeded safety thresholds. Economic cruising speed and leeward berth approach are recommended.`,
        }),
        recommendedActionTr: pickLocaleText({
          tr: 'Sert Meltem Stres Testini Aç',
          en: 'Open Severe Gale Stress Test',
        }),
        targetDrawer: 'route_safety',
        triggerShockScenario: 'meltem_surge',
        detectedAtLocal: nowTime,
        dismissed: false,
        sourceEvidenceTr: pickLocaleText({
          tr: 'Deterministik Deniz Meteoroloji Modeli',
          en: 'Deterministic Marine Meteorology Model',
        }),
      });
    }
  }

  return alerts;
}
