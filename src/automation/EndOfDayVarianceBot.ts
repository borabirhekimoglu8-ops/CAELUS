/**
 * CAELUS OS · Dalga 2 · Modül 6 (Neon)
 * Otomatik "Gün Sonu Kapanış & Sapma" 60 Sn Sesli/Yazılı Brifingi (EndOfDayVarianceBot)
 *
 * Günlük planlanan vs gerçekleşen sefer, yolcu, ortalama bilet, yakıt tüketimi,
 * bunker fiyatı ve liman dönüş süresi farklarını deterministik olarak ayrıştırır:
 *   • En büyük 3 parasal sapma nedenini (EUR bazlı) sıralar,
 *   • Yarın için 1 adet somut, yüksek etkili operasyonel aksiyon üretir,
 *   • 4 dilde (TR / EN / EL / FR) ~60 saniyelik sesli/yazılı yönetici brifingi çıkarır.
 */

import { getActiveIntlLocale, pickLocaleText } from '../i18n/activeLocale';

export type BriefingLocale = 'tr' | 'en' | 'el' | 'fr';

export interface DailyPlanVsActualInput {
  dateIso: string;
  corridorCode: string;
  corridorLabelTr: string;
  vesselName: string;
  plannedSailings: number;
  actualSailings: number;
  plannedPassengers: number;
  actualPassengers: number;
  plannedAvgFareEur: number;
  actualAvgFareEur: number;
  plannedFuelKg: number;
  actualFuelKg: number;
  plannedFuelPriceEurPerTon: number;
  actualFuelPriceEurPerTon: number;
  plannedTurnaroundMin: number;
  actualTurnaroundMin: number;
  dailyFixedCostEur: number;
  portDelayPenaltyPerMinEur?: number;
}

export interface VarianceDriverItem {
  rank: 1 | 2 | 3;
  driverId: 'passenger_volume' | 'fare_yield' | 'fuel_burn_speed' | 'bunker_price' | 'sailing_cancel_delay';
  labelTr: string;
  impactEur: number; // negatif = kâr kaybı, pozitif = kâr artışı
  rootCauseTr: string;
  metricDetailTr: string;
}

export interface EndOfDayVarianceReport {
  dateIso: string;
  corridorCode: string;
  vesselName: string;
  plannedRevenueEur: number;
  actualRevenueEur: number;
  plannedNetMarginEur: number;
  actualNetMarginEur: number;
  totalVarianceEur: number;
  variancePct: number;
  statusBadgeTr:
    | 'Above Target'
    | 'Acceptable Variance'
    | 'Action Required'
    | 'Hedefin Üstünde'
    | 'Kabul Edilebilir Sapma'
    | 'Acil Müdahale Gerekli';
  topThreeCauses: [VarianceDriverItem, VarianceDriverItem, VarianceDriverItem];
  tomorrowSingleActionTr: string;
  tomorrowSingleActionExpectedGainEur: number;
  spokenBriefingByLocale: Record<BriefingLocale, string>;
  estimatedSpeechSeconds: number;
}

export function buildSampleDailyVarianceInput(params?: {
  dateIso?: string;
  corridorCode?: string;
  corridorLabelTr?: string;
  vesselName?: string;
  plannedAvgFareEur?: number;
  plannedFuelPriceEurPerTon?: number;
}): DailyPlanVsActualInput {
  const fare = params?.plannedAvgFareEur ?? 38;
  const fuelPrice = params?.plannedFuelPriceEurPerTon ?? 815;
  return {
    dateIso: params?.dateIso ?? '2026-12-01',
    corridorCode: params?.corridorCode ?? 'UNCONFIGURED',
    corridorLabelTr:
      params?.corridorLabelTr ??
      pickLocaleText({ tr: 'Aktif Deniz Koridoru', en: 'Active Maritime Corridor' }),
    vesselName: params?.vesselName ?? 'UNCONFIGURED_NO_VESSEL',
    plannedSailings: 4,
    actualSailings: 4,
    plannedPassengers: 1180,
    actualPassengers: 1035,
    plannedAvgFareEur: fare,
    actualAvgFareEur: Math.max(20, fare - 2.4),
    plannedFuelKg: 2240,
    actualFuelKg: 2690,
    plannedFuelPriceEurPerTon: fuelPrice,
    actualFuelPriceEurPerTon: Math.round(fuelPrice * 1.07),
    plannedTurnaroundMin: 35,
    actualTurnaroundMin: 52,
    dailyFixedCostEur: 3450,
    portDelayPenaltyPerMinEur: 38,
  };
}

function fmtSignedEur(val: number, locale?: BriefingLocale): string {
  const r = Math.round(val);
  const abs = Math.abs(r).toLocaleString(getActiveIntlLocale(locale));
  return r >= 0 ? `+${abs} €` : `-${abs} €`;
}

/**
 * Gün sonu planlanan vs gerçekleşen sapmasını ayrıştırır ve 60 saniyelik brifing üretir.
 */
export function generateEndOfDayVarianceBriefing(
  input: DailyPlanVsActualInput
): EndOfDayVarianceReport {
  const delayRate = input.portDelayPenaltyPerMinEur ?? 38;

  const plannedRevenueEur = Math.round(input.plannedPassengers * input.plannedAvgFareEur);
  const actualRevenueEur = Math.round(input.actualPassengers * input.actualAvgFareEur);

  const plannedFuelCostEur = Math.round(
    (input.plannedFuelKg / 1000) * input.plannedFuelPriceEurPerTon
  );
  const actualFuelCostEur = Math.round(
    (input.actualFuelKg / 1000) * input.actualFuelPriceEurPerTon
  );

  const extraTurnaroundMin = Math.max(0, input.actualTurnaroundMin - input.plannedTurnaroundMin);
  const cancelledSailings = Math.max(0, input.plannedSailings - input.actualSailings);
  const delayAndCancelOverheadEur = Math.round(
    extraTurnaroundMin * input.actualSailings * (delayRate / 2) + cancelledSailings * 950
  );

  const plannedNetMarginEur = plannedRevenueEur - plannedFuelCostEur - input.dailyFixedCostEur;
  const actualNetMarginEur =
    actualRevenueEur - actualFuelCostEur - input.dailyFixedCostEur - delayAndCancelOverheadEur;

  const totalVarianceEur = actualNetMarginEur - plannedNetMarginEur;
  const variancePct =
    Math.abs(plannedNetMarginEur) > 1
      ? Number(((totalVarianceEur / Math.abs(plannedNetMarginEur)) * 100).toFixed(1))
      : 0;

  // Deterministik 5 sürücü ayrıştırması
  const paxDelta = input.actualPassengers - input.plannedPassengers;
  const paxImpactEur = Math.round(paxDelta * input.plannedAvgFareEur);

  const fareDelta = Number((input.actualAvgFareEur - input.plannedAvgFareEur).toFixed(2));
  const fareImpactEur = Math.round(fareDelta * input.actualPassengers);

  const fuelKgDelta = input.actualFuelKg - input.plannedFuelKg;
  const fuelBurnImpactEur = -Math.round((fuelKgDelta / 1000) * input.plannedFuelPriceEurPerTon);

  const bunkerPriceDelta = input.actualFuelPriceEurPerTon - input.plannedFuelPriceEurPerTon;
  const bunkerPriceImpactEur = -Math.round((input.actualFuelKg / 1000) * bunkerPriceDelta);

  const delayImpactEur = -delayAndCancelOverheadEur;

  interface BilingualDriver extends Omit<VarianceDriverItem, 'rank'> {
    trLabel: string;
    trRootCause: string;
    trMetricDetail: string;
    enLabel: string;
    enRootCause: string;
    enMetricDetail: string;
    elMetricDetail: string;
    frMetricDetail: string;
  }

  const allDrivers: BilingualDriver[] = [
    {
      driverId: 'passenger_volume',
      trLabel: 'Yolcu Hacmi ve Doluluk Sapması',
      enLabel: 'Passenger Volume & Load Factor Variance',
      labelTr: pickLocaleText({
        tr: 'Yolcu Hacmi ve Doluluk Sapması',
        en: 'Passenger Volume & Load Factor Variance',
      }),
      impactEur: paxImpactEur,
      trRootCause:
        paxDelta < 0
          ? `Planlanan ${input.plannedPassengers} yolcunun ${Math.abs(paxDelta)} kişi altında kalındı (${input.actualPassengers} yolcu).`
          : `Planlanandan ${paxDelta} fazla yolcu taşındı (${input.actualPassengers} yolcu).`,
      enRootCause:
        paxDelta < 0
          ? `Carried ${Math.abs(paxDelta)} fewer passengers than planned (${input.actualPassengers} vs ${input.plannedPassengers} pax).`
          : `Carried ${paxDelta} more passengers than planned (${input.actualPassengers} pax).`,
      rootCauseTr: pickLocaleText({
        tr:
          paxDelta < 0
            ? `Planlanan ${input.plannedPassengers} yolcunun ${Math.abs(paxDelta)} kişi altında kalındı (${input.actualPassengers} yolcu).`
            : `Planlanandan ${paxDelta} fazla yolcu taşındı (${input.actualPassengers} yolcu).`,
        en:
          paxDelta < 0
            ? `Carried ${Math.abs(paxDelta)} fewer passengers than planned (${input.actualPassengers} vs ${input.plannedPassengers} pax).`
            : `Carried ${paxDelta} more passengers than planned (${input.actualPassengers} pax).`,
      }),
      trMetricDetail: `${input.actualPassengers} / ${input.plannedPassengers} yolcu`,
      enMetricDetail: `${input.actualPassengers} / ${input.plannedPassengers} pax`,
      elMetricDetail: `${input.actualPassengers} / ${input.plannedPassengers} επιβάτες`,
      frMetricDetail: `${input.actualPassengers} / ${input.plannedPassengers} passagers`,
      metricDetailTr: pickLocaleText({
        tr: `${input.actualPassengers} / ${input.plannedPassengers} yolcu`,
        en: `${input.actualPassengers} / ${input.plannedPassengers} pax`,
        el: `${input.actualPassengers} / ${input.plannedPassengers} επιβάτες`,
        fr: `${input.actualPassengers} / ${input.plannedPassengers} passagers`,
      }),
    },
    {
      driverId: 'fare_yield',
      trLabel: 'Ortalama Bilet Getirisi (Yield) Sapması',
      enLabel: 'Average Fare Yield Variance',
      labelTr: pickLocaleText({
        tr: 'Ortalama Bilet Getirisi (Yield) Sapması',
        en: 'Average Fare Yield Variance',
      }),
      impactEur: fareImpactEur,
      trRootCause:
        fareDelta < 0
          ? `Acente indirimleri ve son dakika kampanyaları ortalama bileti ${input.plannedAvgFareEur.toFixed(1)} € → ${input.actualAvgFareEur.toFixed(1)} € çekti.`
          : `Doğrudan web kanalı payıyla ortalama bilet ${input.actualAvgFareEur.toFixed(1)} € seviyesine yükseldi.`,
      enRootCause:
        fareDelta < 0
          ? `Agency discounts and last-minute promotions reduced average fare from €${input.plannedAvgFareEur.toFixed(1)} to €${input.actualAvgFareEur.toFixed(1)}.`
          : `Higher direct-web share lifted average fare to €${input.actualAvgFareEur.toFixed(1)}.`,
      rootCauseTr: pickLocaleText({
        tr:
          fareDelta < 0
            ? `Acente indirimleri ve son dakika kampanyaları ortalama bileti ${input.plannedAvgFareEur.toFixed(1)} € → ${input.actualAvgFareEur.toFixed(1)} € çekti.`
            : `Doğrudan web kanalı payıyla ortalama bilet ${input.actualAvgFareEur.toFixed(1)} € seviyesine yükseldi.`,
        en:
          fareDelta < 0
            ? `Agency discounts and last-minute promotions reduced average fare from €${input.plannedAvgFareEur.toFixed(1)} to €${input.actualAvgFareEur.toFixed(1)}.`
            : `Higher direct-web share lifted average fare to €${input.actualAvgFareEur.toFixed(1)}.`,
      }),
      trMetricDetail: `${input.actualAvgFareEur.toFixed(1)} € vs ${input.plannedAvgFareEur.toFixed(1)} €`,
      enMetricDetail: `€${input.actualAvgFareEur.toFixed(1)} vs €${input.plannedAvgFareEur.toFixed(1)}`,
      elMetricDetail: `${input.actualAvgFareEur.toFixed(1)} € vs ${input.plannedAvgFareEur.toFixed(1)} €`,
      frMetricDetail: `${input.actualAvgFareEur.toFixed(1)} € vs ${input.plannedAvgFareEur.toFixed(1)} €`,
      metricDetailTr: pickLocaleText({
        tr: `${input.actualAvgFareEur.toFixed(1)} € vs ${input.plannedAvgFareEur.toFixed(1)} €`,
        en: `€${input.actualAvgFareEur.toFixed(1)} vs €${input.plannedAvgFareEur.toFixed(1)}`,
      }),
    },
    {
      driverId: 'fuel_burn_speed',
      trLabel: 'Yakıt Tüketimi & Kafa Rüzgârı Hız Sapması',
      enLabel: 'Fuel Burn & Headwind Speed Variance',
      labelTr: pickLocaleText({
        tr: 'Yakıt Tüketimi & Kafa Rüzgârı Hız Sapması',
        en: 'Fuel Burn & Headwind Speed Variance',
      }),
      impactEur: fuelBurnImpactEur,
      trRootCause:
        fuelKgDelta > 0
          ? `Yüksek seyir hızı / kafa rüzgârı nedeniyle fazladan ${fuelKgDelta} kg yakıt tüketildi.`
          : `Ekonomik seyir profili sayesinde ${Math.abs(fuelKgDelta)} kg yakıt tasarrufu sağlandı.`,
      enRootCause:
        fuelKgDelta > 0
          ? `Higher cruising speed and headwinds added ${fuelKgDelta} kg of excess fuel burn.`
          : `Economic cruising profile saved ${Math.abs(fuelKgDelta)} kg of fuel.`,
      rootCauseTr: pickLocaleText({
        tr:
          fuelKgDelta > 0
            ? `Yüksek seyir hızı / kafa rüzgârı nedeniyle fazladan ${fuelKgDelta} kg yakıt tüketildi.`
            : `Ekonomik seyir profili sayesinde ${Math.abs(fuelKgDelta)} kg yakıt tasarrufu sağlandı.`,
        en:
          fuelKgDelta > 0
            ? `Higher cruising speed and headwinds added ${fuelKgDelta} kg of excess fuel burn.`
            : `Economic cruising profile saved ${Math.abs(fuelKgDelta)} kg of fuel.`,
      }),
      trMetricDetail: `${input.actualFuelKg} kg vs ${input.plannedFuelKg} kg`,
      enMetricDetail: `${input.actualFuelKg} kg vs ${input.plannedFuelKg} kg`,
      elMetricDetail: `${input.actualFuelKg} kg vs ${input.plannedFuelKg} kg`,
      frMetricDetail: `${input.actualFuelKg} kg vs ${input.plannedFuelKg} kg`,
      metricDetailTr: `${input.actualFuelKg} kg vs ${input.plannedFuelKg} kg`,
    },
    {
      driverId: 'bunker_price',
      trLabel: 'Bunker Birim Fiyat Farkı',
      enLabel: 'Bunker Unit Price Variance',
      labelTr: pickLocaleText({
        tr: 'Bunker Birim Fiyat Farkı',
        en: 'Bunker Unit Price Variance',
      }),
      impactEur: bunkerPriceImpactEur,
      trRootCause:
        bunkerPriceDelta > 0
          ? `İkmal birim fiyatı planlanan ${input.plannedFuelPriceEurPerTon} €/ton yerine ${input.actualFuelPriceEurPerTon} €/ton gerçekleşti.`
          : `İkmal fiyatı hedefin ${Math.abs(bunkerPriceDelta)} €/ton altında kaldı.`,
      enRootCause:
        bunkerPriceDelta > 0
          ? `Realized bunker price was €${input.actualFuelPriceEurPerTon}/t versus €${input.plannedFuelPriceEurPerTon}/t planned.`
          : `Realized bunker price came in €${Math.abs(bunkerPriceDelta)}/t below plan.`,
      rootCauseTr: pickLocaleText({
        tr:
          bunkerPriceDelta > 0
            ? `İkmal birim fiyatı planlanan ${input.plannedFuelPriceEurPerTon} €/ton yerine ${input.actualFuelPriceEurPerTon} €/ton gerçekleşti.`
            : `İkmal fiyatı hedefin ${Math.abs(bunkerPriceDelta)} €/ton altında kaldı.`,
        en:
          bunkerPriceDelta > 0
            ? `Realized bunker price was €${input.actualFuelPriceEurPerTon}/t versus €${input.plannedFuelPriceEurPerTon}/t planned.`
            : `Realized bunker price came in €${Math.abs(bunkerPriceDelta)}/t below plan.`,
      }),
      trMetricDetail: `${input.actualFuelPriceEurPerTon} €/t vs ${input.plannedFuelPriceEurPerTon} €/t`,
      enMetricDetail: `€${input.actualFuelPriceEurPerTon}/t vs €${input.plannedFuelPriceEurPerTon}/t`,
      elMetricDetail: `${input.actualFuelPriceEurPerTon} €/t vs ${input.plannedFuelPriceEurPerTon} €/t`,
      frMetricDetail: `${input.actualFuelPriceEurPerTon} €/t vs ${input.plannedFuelPriceEurPerTon} €/t`,
      metricDetailTr: pickLocaleText({
        tr: `${input.actualFuelPriceEurPerTon} €/t vs ${input.plannedFuelPriceEurPerTon} €/t`,
        en: `€${input.actualFuelPriceEurPerTon}/t vs €${input.plannedFuelPriceEurPerTon}/t`,
      }),
    },
    {
      driverId: 'sailing_cancel_delay',
      trLabel: 'Liman Dönüş Süresi ve Gümrük Bekleme Sapması',
      enLabel: 'Port Turnaround & Border Queue Variance',
      labelTr: pickLocaleText({
        tr: 'Liman Dönüş Süresi ve Gümrük Bekleme Sapması',
        en: 'Port Turnaround & Border Queue Variance',
      }),
      impactEur: delayImpactEur,
      trRootCause:
        cancelledSailings > 0
          ? `${cancelledSailings} sefer iptali ve rıhtımda +${extraTurnaroundMin} dk dönüş gecikmesi ek operasyon maliyeti doğurdu.`
          : extraTurnaroundMin > 0
            ? `Pasaport/rıhtım dönüş süresi ${input.plannedTurnaroundMin} dk yerine ${input.actualTurnaroundMin} dk sürerek rıhtım bekleme maliyeti yarattı.`
            : 'Tüm seferler planlanan dönüş penceresinde tamamlandı.',
      enRootCause:
        cancelledSailings > 0
          ? `${cancelledSailings} cancelled sailing(s) and +${extraTurnaroundMin} min turnaround delay added operating overhead.`
          : extraTurnaroundMin > 0
            ? `Passport/berth turnaround took ${input.actualTurnaroundMin} min instead of ${input.plannedTurnaroundMin} min, incurring berth wait overhead.`
            : 'All sailings completed within the planned turnaround window.',
      rootCauseTr: pickLocaleText({
        tr:
          cancelledSailings > 0
            ? `${cancelledSailings} sefer iptali ve rıhtımda +${extraTurnaroundMin} dk dönüş gecikmesi ek operasyon maliyeti doğurdu.`
            : extraTurnaroundMin > 0
              ? `Pasaport/rıhtım dönüş süresi ${input.plannedTurnaroundMin} dk yerine ${input.actualTurnaroundMin} dk sürerek rıhtım bekleme maliyeti yarattı.`
              : 'Tüm seferler planlanan dönüş penceresinde tamamlandı.',
        en:
          cancelledSailings > 0
            ? `${cancelledSailings} cancelled sailing(s) and +${extraTurnaroundMin} min turnaround delay added operating overhead.`
            : extraTurnaroundMin > 0
              ? `Passport/berth turnaround took ${input.actualTurnaroundMin} min instead of ${input.plannedTurnaroundMin} min, incurring berth wait overhead.`
              : 'All sailings completed within the planned turnaround window.',
      }),
      trMetricDetail: `${input.actualTurnaroundMin} dk dönüş • ${input.actualSailings}/${input.plannedSailings} sefer`,
      enMetricDetail: `${input.actualTurnaroundMin} min turnaround • ${input.actualSailings}/${input.plannedSailings} sailings`,
      elMetricDetail: `${input.actualTurnaroundMin} λεπτά παραμονή • ${input.actualSailings}/${input.plannedSailings} δρομολόγια`,
      frMetricDetail: `${input.actualTurnaroundMin} min escale • ${input.actualSailings}/${input.plannedSailings} traversées`,
      metricDetailTr: pickLocaleText({
        tr: `${input.actualTurnaroundMin} dk dönüş • ${input.actualSailings}/${input.plannedSailings} sefer`,
        en: `${input.actualTurnaroundMin} min turnaround • ${input.actualSailings}/${input.plannedSailings} sailings`,
        el: `${input.actualTurnaroundMin} λεπτά παραμονή • ${input.actualSailings}/${input.plannedSailings} δρομολόγια`,
        fr: `${input.actualTurnaroundMin} min escale • ${input.actualSailings}/${input.plannedSailings} traversées`,
      }),
    },
  ];

  // En büyük 3 etkiye (öncelikle olumsuz sapma büyüklüğüne) göre sırala
  const sorted = [...allDrivers].sort((a, b) => Math.abs(b.impactEur) - Math.abs(a.impactEur));
  const topThreeBilingual = sorted.slice(0, 3);
  const topThreeCauses = topThreeBilingual.map((d, i) => ({
    rank: (i + 1) as 1 | 2 | 3,
    driverId: d.driverId,
    labelTr: d.labelTr,
    impactEur: d.impactEur,
    rootCauseTr: d.rootCauseTr,
    metricDetailTr: d.metricDetailTr,
  })) as [VarianceDriverItem, VarianceDriverItem, VarianceDriverItem];

  // Yarın için tek somut yüksek etkili aksiyon
  const worstDriver =
    [...allDrivers].sort((a, b) => a.impactEur - b.impactEur)[0] ?? topThreeBilingual[0];

  let actionTr = '';
  let actionEn = '';
  const tomorrowSingleActionExpectedGainEur = Math.max(450, Math.round(Math.abs(worstDriver.impactEur) * 0.55));

  switch (worstDriver.driverId) {
    case 'passenger_volume':
      actionTr =
        'Yarınki sabah 08:30 seferi için doğrudan web ve otel acentelerine 18 saatlik hedefli doluluk kampanyası açın ve ön vize listesini bu akşam 20:00’de kapatın.';
      actionEn =
        'Launch an 18-hour targeted fill campaign via direct web and hotel agencies for tomorrow’s 08:30 departure and close the pre-visa manifest tonight at 20:00.';
      break;
    case 'fare_yield':
      actionTr =
        'Yarın %65 doluluk eşiğini aşan seferlerde iskontolu acente kotasını kapatıp dinamik tam bilet tarifesini (≥ 39 €) kilitleyin.';
      actionEn =
        'Close discounted agency allotments once sailings exceed 65% load tomorrow and lock the full dynamic tariff tier (>= €39).';
      break;
    case 'fuel_burn_speed':
      actionTr =
        'Yarınki geçişlerde seyir hızını 25,5 kn ekonomik profile sabitleyin; geçiş süresini yalnız 5 dakika uzatarak günlük yakıt faturasını %14 düşürün.';
      actionEn =
        'Lock cruising speed to the 25.5 kn economic profile tomorrow, cutting daily fuel spend by 14% for only 5 extra minutes per crossing.';
      break;
    case 'bunker_price':
      actionTr =
        'Yarınki ikmali spot liman yerine sözleşmeli ana yakıt tedarikçisinden tek seferde çekerek ton başı fiyat farkını kapatın.';
      actionEn =
        'Consolidate tomorrow’s bunkering through the contracted primary fuel supplier instead of spot port rates to eliminate the per-ton premium.';
      break;
    case 'sailing_cancel_delay':
      actionTr =
        'Yarın kalkıştan 45 dakika önce elektronik yolcu ön manifestosunu (e-Manifest) sınır polisine iletip rıhtım dönüşünü yeniden 35 dakikaya indirin.';
      actionEn =
        'Transmit the electronic passenger pre-manifest (e-Manifest) to border control 45 minutes pre-departure tomorrow to restore 35-minute berth turnaround.';
      break;
  }

  const tomorrowSingleActionTr = pickLocaleText({ tr: actionTr, en: actionEn });

  const statusBadgeTr: EndOfDayVarianceReport['statusBadgeTr'] =
    totalVarianceEur >= 0
      ? pickLocaleText({ tr: 'Hedefin Üstünde', en: 'Above Target' })
      : variancePct >= -12
        ? pickLocaleText({ tr: 'Kabul Edilebilir Sapma', en: 'Acceptable Variance' })
        : pickLocaleText({ tr: 'Acil Müdahale Gerekli', en: 'Action Required' });

  const trIntl = getActiveIntlLocale('tr');
  const trBriefing =
    `CAELUS 60 saniyelik gün sonu kapanış brifingi (${input.dateIso}, ${input.corridorLabelTr}, ${input.vesselName}). ` +
    `Bugün ${input.actualSailings} seferde ${input.actualPassengers} yolcu taşındı. ` +
    `Gerçekleşen net marj ${actualNetMarginEur.toLocaleString(trIntl)} Euro, planlanan ${plannedNetMarginEur.toLocaleString(trIntl)} Euro; ` +
    `toplam günlük sapma ${fmtSignedEur(totalVarianceEur, 'tr')} (%${variancePct}). ` +
    `En büyük üç sapma nedeni: Birincisi, ${topThreeBilingual[0].trLabel} (${fmtSignedEur(topThreeBilingual[0].impactEur, 'tr')}): ${topThreeBilingual[0].trRootCause} ` +
    `İkincisi, ${topThreeBilingual[1].trLabel} (${fmtSignedEur(topThreeBilingual[1].impactEur, 'tr')}): ${topThreeBilingual[1].trRootCause} ` +
    `Üçüncüsü, ${topThreeBilingual[2].trLabel} (${fmtSignedEur(topThreeBilingual[2].impactEur, 'tr')}): ${topThreeBilingual[2].trRootCause} ` +
    `Yarın için tek öncelikli aksiyonumuz: ${actionTr} Tahmini geri kazanım ${tomorrowSingleActionExpectedGainEur.toLocaleString(trIntl)} Euro.`;

  const enBriefing =
    `CAELUS 60-second end-of-day closing briefing (${input.dateIso}, ${input.corridorCode}, ${input.vesselName}). ` +
    `Completed ${input.actualSailings} sailings carrying ${input.actualPassengers} passengers. ` +
    `Actual net margin is ${actualNetMarginEur.toLocaleString('en-US')} EUR versus ${plannedNetMarginEur.toLocaleString('en-US')} EUR planned (${totalVarianceEur >= 0 ? '+' : ''}${totalVarianceEur.toLocaleString('en-US')} EUR, ${variancePct}%). ` +
    `Top 3 variance drivers: (1) ${topThreeBilingual[0].enLabel} — ${topThreeBilingual[0].enMetricDetail} (${topThreeBilingual[0].impactEur} EUR), ` +
    `(2) ${topThreeBilingual[1].enLabel} — ${topThreeBilingual[1].enMetricDetail} (${topThreeBilingual[1].impactEur} EUR), ` +
    `(3) ${topThreeBilingual[2].enLabel} — ${topThreeBilingual[2].enMetricDetail} (${topThreeBilingual[2].impactEur} EUR). ` +
    `Single concrete action for tomorrow: ${actionEn} Expected recovery: ${tomorrowSingleActionExpectedGainEur.toLocaleString('en-US')} EUR.`;

  const elBriefing =
    `Συνοπτική ενημέρωση κλεισίματος ημέρας CAELUS 60 δευτερολέπτων (${input.dateIso}, ${input.corridorCode}, ${input.vesselName}). ` +
    `Ολοκληρώθηκαν ${input.actualSailings} δρομολόγια με ${input.actualPassengers} επιβάτες. ` +
    `Πραγματικό καθαρό περιθώριο ${actualNetMarginEur.toLocaleString('el-GR')} EUR έναντι προγραμματισμένου ${plannedNetMarginEur.toLocaleString('el-GR')} EUR (απόκλιση ${totalVarianceEur} EUR, ${variancePct}%). ` +
    `Τρεις κύριες αιτίες απόκλισης: 1) ${topThreeBilingual[0].elMetricDetail} (${topThreeBilingual[0].impactEur} EUR), ` +
    `2) ${topThreeBilingual[1].elMetricDetail} (${topThreeBilingual[1].impactEur} EUR), ` +
    `3) ${topThreeBilingual[2].elMetricDetail} (${topThreeBilingual[2].impactEur} EUR). ` +
    `Προτεραιότητα για αύριο: στοχευμένη βελτιστοποίηση ταχύτητας/πληρότητας με εκτιμώμενο όφελος ${tomorrowSingleActionExpectedGainEur} EUR.`;

  const frBriefing =
    `Briefing de clôture CAELUS 60 secondes (${input.dateIso}, ${input.corridorCode}, ${input.vesselName}). ` +
    `${input.actualSailings} traversées effectuées avec ${input.actualPassengers} passagers. ` +
    `Marge nette réelle de ${actualNetMarginEur.toLocaleString('fr-FR')} EUR contre ${plannedNetMarginEur.toLocaleString('fr-FR')} EUR prévus (écart ${totalVarianceEur} EUR, ${variancePct} %). ` +
    `Les 3 principaux écarts : 1) ${topThreeBilingual[0].frMetricDetail} (${topThreeBilingual[0].impactEur} EUR), ` +
    `2) ${topThreeBilingual[1].frMetricDetail} (${topThreeBilingual[1].impactEur} EUR), ` +
    `3) ${topThreeBilingual[2].frMetricDetail} (${topThreeBilingual[2].impactEur} EUR). ` +
    `Action prioritaire pour demain : ajustement ciblé vitesse et taux de remplissage, gain estimé ${tomorrowSingleActionExpectedGainEur} EUR.`;

  const activeBriefing = pickLocaleText({ tr: trBriefing, en: enBriefing, el: elBriefing, fr: frBriefing });
  const wordCount = activeBriefing.split(/\s+/).length;
  const estimatedSpeechSeconds = Math.max(45, Math.min(70, Math.round(wordCount / 2.2)));

  return {
    dateIso: input.dateIso,
    corridorCode: input.corridorCode,
    vesselName: input.vesselName,
    plannedRevenueEur,
    actualRevenueEur,
    plannedNetMarginEur,
    actualNetMarginEur,
    totalVarianceEur,
    variancePct,
    statusBadgeTr,
    topThreeCauses,
    tomorrowSingleActionTr,
    tomorrowSingleActionExpectedGainEur,
    spokenBriefingByLocale: {
      tr: trBriefing,
      en: enBriefing,
      el: elBriefing,
      fr: frBriefing,
    },
    estimatedSpeechSeconds,
  };
}
