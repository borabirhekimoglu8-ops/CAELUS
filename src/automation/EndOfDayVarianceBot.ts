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
  statusBadgeTr: 'Hedefin Üstünde' | 'Kabul Edilebilir Sapma' | 'Acil Müdahale Gerekli';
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
    corridorLabelTr: params?.corridorLabelTr ?? 'Aktif Deniz Koridoru',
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

function fmtSignedEur(val: number): string {
  const r = Math.round(val);
  const abs = Math.abs(r).toLocaleString('tr-TR');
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

  const allDrivers: Array<Omit<VarianceDriverItem, 'rank'>> = [
    {
      driverId: 'passenger_volume',
      labelTr: 'Yolcu Hacmi ve Doluluk Sapması',
      impactEur: paxImpactEur,
      rootCauseTr:
        paxDelta < 0
          ? `Planlanan ${input.plannedPassengers} yolcunun ${Math.abs(paxDelta)} kişi altında kalındı (${input.actualPassengers} yolcu).`
          : `Planlanandan ${paxDelta} fazla yolcu taşındı (${input.actualPassengers} yolcu).`,
      metricDetailTr: `${input.actualPassengers} / ${input.plannedPassengers} yolcu`,
    },
    {
      driverId: 'fare_yield',
      labelTr: 'Ortalama Bilet Getirisi (Yield) Sapması',
      impactEur: fareImpactEur,
      rootCauseTr:
        fareDelta < 0
          ? `Acente indirimleri ve son dakika kampanyaları ortalama bileti ${input.plannedAvgFareEur.toFixed(1)} € → ${input.actualAvgFareEur.toFixed(1)} € çekti.`
          : `Doğrudan web kanalı payıyla ortalama bilet ${input.actualAvgFareEur.toFixed(1)} € seviyesine yükseldi.`,
      metricDetailTr: `${input.actualAvgFareEur.toFixed(1)} € vs ${input.plannedAvgFareEur.toFixed(1)} €`,
    },
    {
      driverId: 'fuel_burn_speed',
      labelTr: 'Yakıt Tüketimi & Kafa Rüzgârı Hız Sapması',
      impactEur: fuelBurnImpactEur,
      rootCauseTr:
        fuelKgDelta > 0
          ? `Yüksek seyir hızı / kafa rüzgârı nedeniyle fazladan ${fuelKgDelta} kg yakıt tüketildi.`
          : `Ekonomik seyir profili sayesinde ${Math.abs(fuelKgDelta)} kg yakıt tasarrufu sağlandı.`,
      metricDetailTr: `${input.actualFuelKg} kg vs ${input.plannedFuelKg} kg`,
    },
    {
      driverId: 'bunker_price',
      labelTr: 'Bunker Birim Fiyat Farkı',
      impactEur: bunkerPriceImpactEur,
      rootCauseTr:
        bunkerPriceDelta > 0
          ? `İkmal birim fiyatı planlanan ${input.plannedFuelPriceEurPerTon} €/ton yerine ${input.actualFuelPriceEurPerTon} €/ton gerçekleşti.`
          : `İkmal fiyatı hedefin ${Math.abs(bunkerPriceDelta)} €/ton altında kaldı.`,
      metricDetailTr: `${input.actualFuelPriceEurPerTon} €/t vs ${input.plannedFuelPriceEurPerTon} €/t`,
    },
    {
      driverId: 'sailing_cancel_delay',
      labelTr: 'Liman Dönüş Süresi ve Gümrük Bekleme Sapması',
      impactEur: delayImpactEur,
      rootCauseTr:
        cancelledSailings > 0
          ? `${cancelledSailings} sefer iptali ve rıhtımda +${extraTurnaroundMin} dk dönüş gecikmesi ek operasyon maliyeti doğurdu.`
          : extraTurnaroundMin > 0
            ? `Pasaport/rıhtım dönüş süresi ${input.plannedTurnaroundMin} dk yerine ${input.actualTurnaroundMin} dk sürerek rıhtım bekleme maliyeti yarattı.`
            : 'Tüm seferler planlanan dönüş penceresinde tamamlandı.',
      metricDetailTr: `${input.actualTurnaroundMin} dk dönüş • ${input.actualSailings}/${input.plannedSailings} sefer`,
    },
  ];

  // En büyük 3 etkiye (öncelikle olumsuz sapma büyüklüğüne) göre sırala
  const sorted = [...allDrivers].sort((a, b) => Math.abs(b.impactEur) - Math.abs(a.impactEur));
  const topThreeCauses = sorted.slice(0, 3).map((d, i) => ({
    ...d,
    rank: (i + 1) as 1 | 2 | 3,
  })) as [VarianceDriverItem, VarianceDriverItem, VarianceDriverItem];

  // Yarın için tek somut yüksek etkili aksiyon
  const worstDriver =
    [...allDrivers].sort((a, b) => a.impactEur - b.impactEur)[0] ?? topThreeCauses[0];

  let tomorrowSingleActionTr = '';
  let tomorrowSingleActionExpectedGainEur = Math.max(450, Math.round(Math.abs(worstDriver.impactEur) * 0.55));

  switch (worstDriver.driverId) {
    case 'passenger_volume':
      tomorrowSingleActionTr =
        'Yarınki sabah 08:30 seferi için doğrudan web ve otel acentelerine 18 saatlik hedefli doluluk kampanyası açın ve ön vize listesini bu akşam 20:00’de kapatın.';
      break;
    case 'fare_yield':
      tomorrowSingleActionTr =
        'Yarın %65 doluluk eşiğini aşan seferlerde iskontolu acente kotasını kapatıp dinamik tam bilet tarifesini (≥ 39 €) kilitleyin.';
      break;
    case 'fuel_burn_speed':
      tomorrowSingleActionTr =
        'Yarınki geçişlerde seyir hızını 25,5 kn ekonomik profile sabitleyin; geçiş süresini yalnız 5 dakika uzatarak günlük yakıt faturasını %14 düşürün.';
      break;
    case 'bunker_price':
      tomorrowSingleActionTr =
        'Yarınki ikmali spot liman yerine sözleşmeli ana yakıt tedarikçisinden tek seferde çekerek ton başı fiyat farkını kapatın.';
      break;
    case 'sailing_cancel_delay':
      tomorrowSingleActionTr =
        'Yarın kalkıştan 45 dakika önce elektronik yolcu ön manifestosunu (e-Manifest) sınır polisine iletip rıhtım dönüşünü yeniden 35 dakikaya indirin.';
      break;
  }

  const statusBadgeTr: EndOfDayVarianceReport['statusBadgeTr'] =
    totalVarianceEur >= 0
      ? 'Hedefin Üstünde'
      : variancePct >= -12
        ? 'Kabul Edilebilir Sapma'
        : 'Acil Müdahale Gerekli';

  const trBriefing =
    `CAELUS 60 saniyelik gün sonu kapanış brifingi (${input.dateIso}, ${input.corridorLabelTr}, ${input.vesselName}). ` +
    `Bugün ${input.actualSailings} seferde ${input.actualPassengers} yolcu taşındı. ` +
    `Gerçekleşen net marj ${actualNetMarginEur.toLocaleString('tr-TR')} Euro, planlanan ${plannedNetMarginEur.toLocaleString('tr-TR')} Euro; ` +
    `toplam günlük sapma ${fmtSignedEur(totalVarianceEur)} (%${variancePct}). ` +
    `En büyük üç sapma nedeni: Birincisi, ${topThreeCauses[0].labelTr} (${fmtSignedEur(topThreeCauses[0].impactEur)}): ${topThreeCauses[0].rootCauseTr} ` +
    `İkincisi, ${topThreeCauses[1].labelTr} (${fmtSignedEur(topThreeCauses[1].impactEur)}): ${topThreeCauses[1].rootCauseTr} ` +
    `Üçüncüsü, ${topThreeCauses[2].labelTr} (${fmtSignedEur(topThreeCauses[2].impactEur)}): ${topThreeCauses[2].rootCauseTr} ` +
    `Yarın için tek öncelikli aksiyonumuz: ${tomorrowSingleActionTr} Tahmini geri kazanım ${tomorrowSingleActionExpectedGainEur.toLocaleString('tr-TR')} Euro.`;

  const enBriefing =
    `CAELUS 60-second end-of-day closing briefing (${input.dateIso}, ${input.corridorCode}, ${input.vesselName}). ` +
    `Completed ${input.actualSailings} sailings carrying ${input.actualPassengers} passengers. ` +
    `Actual net margin is ${actualNetMarginEur.toLocaleString('en-US')} EUR versus ${plannedNetMarginEur.toLocaleString('en-US')} EUR planned (${totalVarianceEur >= 0 ? '+' : ''}${totalVarianceEur.toLocaleString('en-US')} EUR, ${variancePct}%). ` +
    `Top 3 variance drivers: (1) ${topThreeCauses[0].metricDetailTr} (${topThreeCauses[0].impactEur} EUR), ` +
    `(2) ${topThreeCauses[1].metricDetailTr} (${topThreeCauses[1].impactEur} EUR), ` +
    `(3) ${topThreeCauses[2].metricDetailTr} (${topThreeCauses[2].impactEur} EUR). ` +
    `Single concrete action for tomorrow: ${tomorrowSingleActionTr} Expected recovery: ${tomorrowSingleActionExpectedGainEur.toLocaleString('en-US')} EUR.`;

  const elBriefing =
    `Συνοπτική ενημέρωση κλεισίματος ημέρας CAELUS 60 δευτερολέπτων (${input.dateIso}, ${input.corridorCode}, ${input.vesselName}). ` +
    `Ολοκληρώθηκαν ${input.actualSailings} δρομολόγια με ${input.actualPassengers} επιβάτες. ` +
    `Πραγματικό καθαρό περιθώριο ${actualNetMarginEur.toLocaleString('el-GR')} EUR έναντι προγραμματισμένου ${plannedNetMarginEur.toLocaleString('el-GR')} EUR (απόκλιση ${totalVarianceEur} EUR, ${variancePct}%). ` +
    `Τρεις κύριες αιτίες απόκλισης: 1) ${topThreeCauses[0].metricDetailTr} (${topThreeCauses[0].impactEur} EUR), ` +
    `2) ${topThreeCauses[1].metricDetailTr} (${topThreeCauses[1].impactEur} EUR), ` +
    `3) ${topThreeCauses[2].metricDetailTr} (${topThreeCauses[2].impactEur} EUR). ` +
    `Προτεραιότητα για αύριο: στοχευμένη βελτιστοποίηση ταχύτητας/πληρότητας με εκτιμώμενο όφελος ${tomorrowSingleActionExpectedGainEur} EUR.`;

  const frBriefing =
    `Briefing de clôture CAELUS 60 secondes (${input.dateIso}, ${input.corridorCode}, ${input.vesselName}). ` +
    `${input.actualSailings} traversées effectuées avec ${input.actualPassengers} passagers. ` +
    `Marge nette réelle de ${actualNetMarginEur.toLocaleString('fr-FR')} EUR contre ${plannedNetMarginEur.toLocaleString('fr-FR')} EUR prévus (écart ${totalVarianceEur} EUR, ${variancePct} %). ` +
    `Les 3 principaux écarts : 1) ${topThreeCauses[0].metricDetailTr} (${topThreeCauses[0].impactEur} EUR), ` +
    `2) ${topThreeCauses[1].metricDetailTr} (${topThreeCauses[1].impactEur} EUR), ` +
    `3) ${topThreeCauses[2].metricDetailTr} (${topThreeCauses[2].impactEur} EUR). ` +
    `Action prioritaire pour demain : ajustement ciblé vitesse et taux de remplissage, gain estimé ${tomorrowSingleActionExpectedGainEur} EUR.`;

  const wordCount = trBriefing.split(/\s+/).length;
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
