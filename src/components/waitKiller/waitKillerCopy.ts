/**
 * Plain-language 4-locale copy (`tr`, `en`, `el`, `fr`) for Wait Killer (`Phase 7.1–7.6`).
 * Zero banned words, zero fake figures, honest queue-only state & `"bilinmiyor"` fuel policy.
 */
import type { GateReason } from '../../domain/waitKiller/gate';
import type { AdviceLimit, MissingInput, NoAdviceReason } from '../../domain/waitKiller/advice';
import type { CaelusLocale } from '../../i18n';

export interface WaitKillerCopy {
  readonly eyebrow: string;
  readonly unknown: string;
  readonly notMeasured: string;
  readonly companyLabel: string;
  readonly utcPlaceholder: string;
  readonly speedKnCell: (kn: string) => string;
  readonly horizonCell: (h: number) => string;
  readonly shipChipLabel: (name: string, imo: string) => string;
  readonly clauseSpottedLine: (clauseNumber: string, kind: string, excluded: boolean, excerpt: string) => string;
  readonly ledgerRowLine: (
    fromKn: string,
    toKn: string,
    decision: string,
    score: string,
    savedText: string,
    corrections: number,
  ) => string;
  readonly gateClosedTitle: string;
  readonly gateOpenNoAdviceTitle: string;
  readonly decisionSentence: (fromKn: string, toKn: string, arrUtc: string, startUtc: string) => string;
  readonly savingLine: (fuelText: string, moneyText: string, waitHoursText: string) => string;
  readonly riskLine: (limitsText: string, p90Text: string | null) => string;
  readonly gateReasons: Record<GateReason, string>;
  readonly queueHeading: string;
  readonly queueNote: (minAreas: number, minSamples: number) => string;
  readonly areaSelectLabel: string;
  readonly queueCols: readonly [string, string, string, string, string];
  readonly horizonCols: readonly [string, string, string, string, string];
  readonly beatsLabel: (beats: boolean) => string;
  readonly areasPassingLine: (horizonH: number, count: number, minAreas: number) => string;
  readonly voyageHeading: string;
  readonly voyageNote: string;
  readonly shipNameLabel: string;
  readonly shipImoLabel: string;
  readonly distanceNmLabel: string;
  readonly currentSpeedKnLabel: string;
  readonly startSourceLabel: string;
  readonly startTerminalOpt: string;
  readonly startQueueOpt: string;
  readonly terminalStartUtcLabel: string;
  readonly arrivalMarginMinLabel: string;
  readonly cancellingKindLabel: string;
  readonly cancellingNoneOpt: string;
  readonly cancellingDateOpt: string;
  readonly cancellingUnknownOpt: string;
  readonly cancellingUtcLabel: string;
  readonly routeWaveMLabel: string;
  readonly routeWindKnLabel: string;
  readonly figuresHeading: string;
  readonly figuresNote: string;
  readonly minSafeSpeedLabel: string;
  readonly maxSpeedLabel: string;
  readonly maxWaveLabel: string;
  readonly maxWindLabel: string;
  readonly point1SpeedLabel: string;
  readonly point1BurnLabel: string;
  readonly point2SpeedLabel: string;
  readonly point2BurnLabel: string;
  readonly anchorBurnLabel: string;
  readonly fuelPriceLabel: string;
  readonly currencyLabel: string;
  readonly fuelOnBoardLabel: string;
  readonly fuelReserveLabel: string;
  readonly figuresSourceLabel: string;
  readonly saveFiguresBtn: string;
  readonly contractHeading: string;
  readonly contractNote: string;
  readonly notLegalAdvice: string;
  readonly charterKindLabel: string;
  readonly charterUnknownOpt: string;
  readonly charterVoyageOpt: string;
  readonly charterTimeOpt: string;
  readonly charterOwnOpt: string;
  readonly clausePasteLabel: string;
  readonly clauseDetectedHeading: string;
  readonly clausePresentCheck: string;
  readonly clauseNumberLabel: string;
  readonly clauseNeedsRequestLabel: string;
  readonly yesLabel: string;
  readonly noLabel: string;
  readonly unsetLabel: string;
  readonly confirmedByLabel: string;
  readonly confirmContractBtn: string;
  readonly redWarningTitle: string;
  readonly redWarningBody: (reason: string) => string;
  readonly evaluateBtn: string;
  readonly optionsHeading: string;
  readonly optionsCols: readonly [string, string, string, string, string, string];
  readonly draftGoldBtn: string;
  readonly draftHeading: string;
  readonly draftNeverAutoSends: string;
  readonly copyDraftBtn: string;
  readonly copiedLabel: string;
  readonly noAdviceReasons: Record<NoAdviceReason, string>;
  readonly missingLabels: Record<MissingInput, string>;
  readonly limitLabels: Record<AdviceLimit, string>;
  readonly ledger: {
    readonly heading: string;
    readonly note: string;
    readonly signInNote: string;
    readonly verifiedLine: (head: string | null) => string;
    readonly recordAdviceBtn: string;
    readonly emptyLedger: string;
    readonly scoreSummary: {
      readonly accepted: string;
      readonly declined: string;
      readonly undecided: string;
      readonly right: string;
      readonly tooLate: string;
      readonly tooEarly: string;
      readonly notKnown: string;
      readonly corrected: string;
      readonly actualFuelSaved: string;
      readonly savingUnknownCount: string;
    };
    readonly acceptBtn: string;
    readonly declineBtn: string;
    readonly consentPartyLabel: string;
    readonly consentGivenByLabel: string;
    readonly consentEvidenceLabel: string;
    readonly outcomeArrivalLabel: string;
    readonly outcomeStartLabel: string;
    readonly outcomeFuelKgLabel: string;
    readonly outcomeSourceLabel: string;
    readonly correctionReasonLabel: string;
    readonly recordOutcomeBtn: string;
    readonly appendCorrectionBtn: string;
  };
}

export const WAIT_KILLER_COPY: Record<CaelusLocale, WaitKillerCopy> = {
  tr: {
    eyebrow: 'Bekleme Katili · Kuyruk Kapısı, Sözleşme, Güvenlik ve Tasarruf Defteri',
    unknown: 'bilinmiyor',
    notMeasured: 'ölçülmedi',
    companyLabel: 'Şirket',
    utcPlaceholder: '2026-01-10T16:00',
    speedKnCell: (kn) => `${kn} kn`,
    horizonCell: (h) => `+${h} sa`,
    shipChipLabel: (name, imo) => `${name} · IMO ${imo}`,
    clauseSpottedLine: (num, kind, excluded, excerpt) =>
      `Md. ${num} · ${kind}${excluded ? ' (HARİÇ TUTULMUŞ)' : ''} — ${excerpt}`,
    ledgerRowLine: (fromKn, toKn, decision, score, saved, corr) =>
      `${fromKn} kn -> ${toKn} kn · karar: ${decision} · puan: ${score} · gerçekleşen tasarruf: ${saved}${corr > 0 ? ` · düzeltme: ${corr}` : ''}`,
    gateClosedTitle: 'Hız tavsiyesi kapalı — yalnız güncel kuyruk gösteriliyor',
    gateOpenNoAdviceTitle: 'Kuyruk kapısı açık; hız tavsiyesi için eksik veya güvenli olmayan adım var',
    decisionSentence: (fromKn, toKn, arrUtc, startUtc) =>
      `Hızı ${fromKn} kn’den ${toKn} kn’ye düşürün; ${startUtc} başlangıcından önce ${arrUtc}’de varırsınız.`,
    savingLine: (fuel, money, waitH) => `Tahmini tasarruf: yakıt ${fuel}, tutar ${money}, demirde bekleme azalması ${waitH}.`,
    riskLine: (limits, p90) => `Sınırlar ve risk: ${limits}${p90 ? ` · Kuyruk p90 hata payı ${p90} düşüldü` : ''}.`,
    gateReasons: {
      queue_unavailable: 'Canlı kuyruk özeti henüz okunamadı veya ölçüm başlatılmadı.',
      area_not_measured: 'Seçilen yaklaşma bölgesi ölçüm listesinde bulunamadı.',
      queue_stale: 'Son kuyruk okuması 2 saatten eski olduğu için hız tavsiyesi verilmez.',
      forecast_not_better_here: 'Bu bölgede günlük döngü tahmini henüz “hiçbir şey değişmez” temel çizgisini en az 24 örnekte geçemedi.',
      too_few_areas: 'Kuyruk tahmini henüz en az 2 bölgede “hiçbir şey değişmez” çizgisini geçmedi; eşik asla düşürülmez.',
    },
    queueHeading: 'Altı küresel yaklaşmada ölçülen kuyruk ve doğruluk kapısı',
    queueNote: (minAreas, minSamples) =>
      `Yavaş seyir tavsiyesi ancak tahmin yöntemi hem seçili bölgede hem toplam en az ${minAreas} bölgede (${minSamples}+ puanlanmış örnek) “değişmez” temel çizgisini geçtiğinde açılır.`,
    areaSelectLabel: 'Yaklaşma bölgesi',
    queueCols: ['Bölge', 'Bekleyen gemi', 'Son okuma (UTC)', '7g medyan bekleme', 'Tahmin edilen bekleme'],
    horizonCols: ['Ufuk', 'Örnek (n)', 'Tahmin p50 / p90', 'Değişmez p50 / p90', 'Kapı'],
    beatsLabel: (beats) => (beats ? 'Geçti' : 'Kapalı'),
    areasPassingLine: (h, count, minAreas) => `+${h} sa ufku: ${count} / ${minAreas} bölge geçti`,
    voyageHeading: 'Sefer, varış penceresi ve deniz tahmini',
    voyageNote: 'Konum 1 saatten eskiyse veya varış zamanına kadar saatlik deniz tahmini eksikse tavsiye üretilmez.',
    shipNameLabel: 'Gemi adı',
    shipImoLabel: 'IMO (7 hane, isteğe bağlı)',
    distanceNmLabel: 'Kalan deniz mesafesi (nm)',
    currentSpeedKnLabel: 'Mevcut yer hızı (kn)',
    startSourceLabel: 'Beklenen rıhtım/geçiş başlangıcı kaynağı',
    startTerminalOpt: 'Terminalin verdiği saat',
    startQueueOpt: 'Ölçülen kuyruk tahmini (p90 hata payı düşülür)',
    terminalStartUtcLabel: 'Terminal başlangıç zamanı (UTC, YYYY-AA-GGTHH:DD)',
    arrivalMarginMinLabel: 'Başlangıç öncesi varış emniyet payı (dakika)',
    cancellingKindLabel: 'Sözleşme iptal tarihi (laycan cancelling)',
    cancellingNoneOpt: 'İptal tarihi yok (teyitli)',
    cancellingDateOpt: 'Belirli iptal tarihi var',
    cancellingUnknownOpt: 'Bilinmiyor',
    cancellingUtcLabel: 'İptal zamanı (UTC, YYYY-AA-GGTHH:DD)',
    routeWaveMLabel: 'Rota/varış en yüksek dalga tahmini (m)',
    routeWindKnLabel: 'Rota/varış en yüksek rüzgâr tahmini (kn)',
    figuresHeading: 'Geminin kendi hız, sınır ve yakıt rakamları',
    figuresNote: 'Sınıf ortalaması veya küp yasası kullanılmaz. Yakıt eğrisi girilmezse yakıt ve tasarruf açıkça “bilinmiyor” gösterilir.',
    minSafeSpeedLabel: 'En düşük güvenli hız (kn)',
    maxSpeedLabel: 'En yüksek hız (kn)',
    maxWaveLabel: 'Gemi dalga sınırı (m)',
    maxWindLabel: 'Gemi rüzgâr sınırı (kn)',
    point1SpeedLabel: 'Ölçüm 1 hız (kn)',
    point1BurnLabel: 'Ölçüm 1 tüketim (ton/gün)',
    point2SpeedLabel: 'Ölçüm 2 hız (kn)',
    point2BurnLabel: 'Ölçüm 2 tüketim (ton/gün)',
    anchorBurnLabel: 'Demirde tüketim (ton/gün, isteğe bağlı)',
    fuelPriceLabel: 'Yakıt birim fiyatı (ton başına, isteğe bağlı)',
    currencyLabel: 'Para birimi',
    fuelOnBoardLabel: 'Gemideki mevcut yakıt (ton, isteğe bağlı)',
    fuelReserveLabel: 'Zorunlu yakıt rezervi (ton, isteğe bağlı)',
    figuresSourceLabel: 'Rakamların kaynağı (ör. öğle raporu)',
    saveFiguresBtn: 'Gemi rakamlarını bu cihaza kaydet',
    contractHeading: 'Sözleşme ve sanal varış (virtual arrival) kontrolü',
    contractNote: 'Yapıştırılan sözleşme metni yalnızca bu tarayıcıda taranır; hiçbir modele gönderilmez ve tasarruf defterine yazılmaz.',
    notLegalAdvice: 'Bu kontrol hukuki tavsiye değildir.',
    charterKindLabel: 'Seferin sözleşme türü',
    charterUnknownOpt: 'Bilinmiyor (henüz okunmadı)',
    charterVoyageOpt: 'Sefer çarteri (voyage charter)',
    charterTimeOpt: 'Zaman çarteri (time charter)',
    charterOwnOpt: 'Kendi hesabına (kiracı yok, teyitli)',
    clausePasteLabel: 'Hız / sanal varış maddesi metni (yalnızca yerel tarama, isteğe bağlı)',
    clauseDetectedHeading: 'Metinde bulunan hız ve sevkiyat ifadeleri',
    clausePresentCheck: 'Sözleşmede yavaş seyre izin veren sanal varış / JIT maddesi var',
    clauseNumberLabel: 'Madde numarası',
    clauseNeedsRequestLabel: 'Madde karşı tarafın yazılı talebini şart koşuyor mu?',
    yesLabel: 'Evet',
    noLabel: 'Hayır',
    unsetLabel: 'Henüz okunmadı',
    confirmedByLabel: 'Sözleşmeyi okuyup teyit eden kişi',
    confirmContractBtn: 'Sözleşme okumasını uygula',
    redWarningTitle: 'Kırmızı Sözleşme Uyarısı — Karşı Tarafın Yazılı Onayı Zorunlu',
    redWarningBody: (reason) =>
      `Teyitli ve koşulsuz bir sanal varış / yavaş seyir maddesi olmadan hız düşürmek “azami süratle seyir” borcunu ihlal edebilir (${reason}). Bu tavsiyeyi kabul etmeden önce karşı tarafın bu tavsiyeye özel yazılı onayını alın.`,
    evaluateBtn: 'Güvenlik kapısını ve hız seçeneklerini çalıştır',
    optionsHeading: 'Hız seçenekleri ve biçimsel güvenlik doğrulaması',
    optionsCols: ['Seçenek', 'Yer hızı', 'Varış (UTC)', 'Bekleme', 'Yakıt tüketimi', 'Güvenlik kararı'],
    draftGoldBtn: 'Karşı tarafa hız düşürme yazısını hazırla',
    draftHeading: 'İnsan onayı ve kopyalama için taslak yazı',
    draftNeverAutoSends: 'CAELUS hiçbir iletiyi otomatik göndermez. Metni inceleyip kendi kanalınızdan gönderin.',
    copyDraftBtn: 'Taslağı panoya kopyala',
    copiedLabel: 'Kopyalandı',
    noAdviceReasons: {
      gate: 'Kuyruk doğruluk kapısı kapalı (en az 2 bölgede kanıtlanmış tahmin üstünlüğü yok).',
      missing_input: 'Zorunlu sefer veya gemi sınır girdileri eksik.',
      position_stale: 'Gemi konum ve mesafe okuması 1 saatten eski.',
      wait_not_measured: 'Bu bölgedeki bekleme süresi tahmininin henüz en az 10 puanlanmış hata örneği yok.',
      no_time_to_save: 'En geç varış zamanına yetişmek için mevcut hızdan daha yavaş güvenli hız kalmadı.',
      beyond_measured_horizon: 'Beklenen başlangıç veya varış, doğruluk kapısının açık olduğu tahmin ufkunu aşıyor.',
      contract_unknown: 'Sözleşme türü veya sanal varış maddesi bir insan tarafından teyit edilmedi.',
      sea_forecast_incomplete: 'Varış saatine kadar olan rota veya varış noktası deniz tahmini eksik.',
      no_safety_verdict: 'Biçimsel güvenlik çözücüsü kesin karar üretmedi; kararsız tavsiye verilmez.',
      unsafe: 'Daha yavaş hız seçenekleri dalga, rüzgâr, varış zamanı veya yakıt rezervi kuralını ihlal ediyor.',
      no_fuel_saving: 'Geminin kendi eğrisine göre yavaşlamak yakıt tasarrufu sağlamıyor.',
    },
    missingLabels: {
      now: 'zaman',
      min_safe_speed: 'en düşük güvenli hız',
      max_speed: 'en yüksek hız',
      max_wave: 'dalga sınırı',
      max_wind: 'rüzgâr sınırı',
      distance: 'kalan mesafe',
      speed: 'mevcut hız',
      terminal_time: 'terminal başlangıç saati',
      arrival_margin: 'varış emniyet payı',
      cancelling_date: 'iptal tarihi durumu',
      sea_forecast: 'saatlik deniz tahmini',
    },
    limitLabels: {
      fuel_unknown: 'yakıt eğrisi girilmedi (tasarruf bilinmiyor)',
      price_unknown: 'yakıt birim fiyatı girilmedi',
      anchor_fuel_unknown: 'demir tüketimi girilmedi',
      bunker_not_checked: 'yakıt rezervi kontrol edilmedi',
      start_is_an_estimate: 'başlangıç saati ölçülen kuyruk tahminidir, kesin rıhtım teyidi değildir',
      speed_over_ground: 'hızlar yere göredir (akıntı ayrıca düşülmedi)',
      bills_of_lading_not_checked: 'konşimento hamillerinin hakları kontrol edilmedi',
    },
    ledger: {
      heading: 'Şirket değiştirilemez tasarruf ve yanılma defteri',
      note: 'Yalnızca ekleme yapılabilir (SHA-256 zinciri). CAELUS’un geç veya erken kalarak yanıldığı kayıtlar silinemez ve güncellenemez; düzeltmeler ilk puanı değiştirmeden yanına eklenir.',
      signInNote: 'Şirket tasarruf defterini görüntülemek veya kayıt eklemek için şirket hesabıyla oturum açın.',
      verifiedLine: (head) => `SHA-256 zinciri ve bağımsız baş özeti doğrulandı${head ? ` · Baş: ${head.slice(0, 16)}…` : ' (boş defter)'}`,
      recordAdviceBtn: 'Bu tavsiyeyi şirket defterine mühürle',
      emptyLedger: 'Bu şirket için henüz kayıtlı hız tavsiyesi yok.',
      scoreSummary: {
        accepted: 'Kabul edilen',
        declined: 'Reddedilen',
        undecided: 'Karar bekleyen',
        right: 'İsabetli (doğru pencere)',
        tooLate: 'CAELUS yanıldı (geç kaldı)',
        tooEarly: 'CAELUS yanıldı (erken vardı)',
        notKnown: 'Sonucu henüz bilinmeyen',
        corrected: 'Düzeltme eklenen (ilk puan korunur)',
        actualFuelSaved: 'Gerçekleşen net deniz yakıtı tasarrufu',
        savingUnknownCount: 'Tasarrufu bilinmeyen kabul sayısı',
      },
      acceptBtn: 'Kabul edildi olarak kaydet',
      declineBtn: 'Reddedildi olarak kaydet',
      consentPartyLabel: 'Onay veren karşı taraf',
      consentGivenByLabel: 'Onaylayan kişi',
      consentEvidenceLabel: 'Yazılı onay kanıtı / ileti kimliği',
      outcomeArrivalLabel: 'Gerçek varış (UTC, YYYY-AA-GGTHH:DD)',
      outcomeStartLabel: 'Gerçek rıhtım/geçiş başlangıcı (UTC, YYYY-AA-GGTHH:DD)',
      outcomeFuelKgLabel: 'Tüketilen gerçek deniz yakıtı (kg, isteğe bağlı)',
      outcomeSourceLabel: 'Sonuç kaynağı (ör. jurnal / SOF)',
      correctionReasonLabel: 'Düzeltme nedeni',
      recordOutcomeBtn: 'Gerçekleşen sonucu kaydet',
      appendCorrectionBtn: 'Sonuç düzeltmesi ekle',
    },
  },
  en: {
    eyebrow: 'Wait Killer · Queue Gate, Contract, Safety and Immutable Savings Ledger',
    unknown: 'unknown',
    notMeasured: 'not measured',
    companyLabel: 'Company',
    utcPlaceholder: '2026-01-10T16:00',
    speedKnCell: (kn) => `${kn} kn`,
    horizonCell: (h) => `+${h}h`,
    shipChipLabel: (name, imo) => `${name} · IMO ${imo}`,
    clauseSpottedLine: (num, kind, excluded, excerpt) =>
      `Cl. ${num} · ${kind}${excluded ? ' (EXCLUDED)' : ''} — ${excerpt}`,
    ledgerRowLine: (fromKn, toKn, decision, score, saved, corr) =>
      `${fromKn} kn -> ${toKn} kn · decision: ${decision} · score: ${score} · actual saved: ${saved}${corr > 0 ? ` · corrections: ${corr}` : ''}`,
    gateClosedTitle: 'Speed advice is closed — showing measured queue only',
    gateOpenNoAdviceTitle: 'Queue gate is open; an input, contract or safety check stopped advice',
    decisionSentence: (fromKn, toKn, arrUtc, startUtc) =>
      `Slow from ${fromKn} kn to ${toKn} kn over ground; you arrive at ${arrUtc} before the ${startUtc} start.`,
    savingLine: (fuel, money, waitH) => `Estimated saving: fuel ${fuel}, cost ${money}, anchor wait reduced by ${waitH}.`,
    riskLine: (limits, p90) => `Limits and risk: ${limits}${p90 ? ` · Queue p90 error margin (${p90}) deducted` : ''}.`,
    gateReasons: {
      queue_unavailable: 'Live queue summary is unavailable or has not collected measurements yet.',
      area_not_measured: 'Selected approach area is not in the measured Sea Twin areas.',
      queue_stale: 'Latest queue reading is older than 2 hours; advice is withheld on stale readings.',
      forecast_not_better_here: 'In this area the daily-cycle forecast has not yet beaten the “nothing changes” baseline across 24+ scored samples.',
      too_few_areas: 'Forecast accuracy does not yet beat “nothing changes” in at least 2 areas; the gate threshold is never lowered.',
    },
    queueHeading: 'Measured queue and forecast accuracy gate across six global approaches',
    queueNote: (minAreas, minSamples) =>
      `Slow-steaming advice opens only when the forecast beats the “nothing changes” baseline here and in at least ${minAreas} areas total (${minSamples}+ scored samples).`,
    areaSelectLabel: 'Approach area',
    queueCols: ['Area', 'Waiting ships', 'Latest run (UTC)', '7d median wait', 'Forecast wait'],
    horizonCols: ['Horizon', 'Samples (n)', 'Forecast p50 / p90', 'No-change p50 / p90', 'Gate'],
    beatsLabel: (beats) => (beats ? 'Open' : 'Closed'),
    areasPassingLine: (h, count, minAreas) => `+${h}h horizon: ${count} / ${minAreas} areas pass`,
    voyageHeading: 'Voyage, start window and route sea forecast',
    voyageNote: 'No advice is given if the ship position is older than 1 hour or hourly sea forecast coverage is incomplete.',
    shipNameLabel: 'Vessel name',
    shipImoLabel: 'IMO (7 digits, optional)',
    distanceNmLabel: 'Distance remaining by sea (nm)',
    currentSpeedKnLabel: 'Current speed over ground (kn)',
    startSourceLabel: 'Expected berth / transit start source',
    startTerminalOpt: 'Time given by terminal',
    startQueueOpt: 'Measured queue forecast (minus p90 error)',
    terminalStartUtcLabel: 'Terminal start time (UTC, YYYY-MM-DDTHH:MM)',
    arrivalMarginMinLabel: 'Arrival safety margin before start (minutes)',
    cancellingKindLabel: 'Charter cancelling date (laycan)',
    cancellingNoneOpt: 'No cancelling date (confirmed)',
    cancellingDateOpt: 'Specific cancelling date',
    cancellingUnknownOpt: 'Unknown',
    cancellingUtcLabel: 'Cancelling time (UTC, YYYY-MM-DDTHH:MM)',
    routeWaveMLabel: 'Worst route/arrival forecast wave height (m)',
    routeWindKnLabel: 'Worst route/arrival forecast wind speed (kn)',
    figuresHeading: 'Ship’s own speed, weather limits and fuel figures',
    figuresNote: 'No class average or cube-law estimate is ever used. Without the ship’s own consumption curve, burn and saving read “unknown”.',
    minSafeSpeedLabel: 'Minimum safe speed (kn)',
    maxSpeedLabel: 'Maximum speed (kn)',
    maxWaveLabel: 'Max wave height limit (m)',
    maxWindLabel: 'Max wind limit (kn)',
    point1SpeedLabel: 'Point 1 speed (kn)',
    point1BurnLabel: 'Point 1 consumption (t/day)',
    point2SpeedLabel: 'Point 2 speed (kn)',
    point2BurnLabel: 'Point 2 consumption (t/day)',
    anchorBurnLabel: 'Anchor consumption (t/day, optional)',
    fuelPriceLabel: 'Fuel price per tonne (optional)',
    currencyLabel: 'Currency',
    fuelOnBoardLabel: 'Fuel on board (tonnes, optional)',
    fuelReserveLabel: 'Required fuel reserve (tonnes, optional)',
    figuresSourceLabel: 'Source of figures (e.g. noon report)',
    saveFiguresBtn: 'Save ship figures on this device',
    contractHeading: 'Charter party and virtual-arrival check',
    contractNote: 'Pasted charter text is scanned locally in this browser only; it is never sent to any AI model and never stored in the ledger.',
    notLegalAdvice: 'This check is not legal advice.',
    charterKindLabel: 'Charter arrangement',
    charterUnknownOpt: 'Unknown (not checked yet)',
    charterVoyageOpt: 'Voyage charter',
    charterTimeOpt: 'Time charter',
    charterOwnOpt: 'Own account (no charterer, confirmed)',
    clausePasteLabel: 'Speed / virtual-arrival clause text (local scan only, optional)',
    clauseDetectedHeading: 'Speed and despatch clauses spotted in text',
    clausePresentCheck: 'A virtual-arrival, JIT or slow-steaming clause permits reducing speed',
    clauseNumberLabel: 'Clause number',
    clauseNeedsRequestLabel: 'Does the clause require a request from the other side?',
    yesLabel: 'Yes',
    noLabel: 'No',
    unsetLabel: 'Not read yet',
    confirmedByLabel: 'Person confirming contract reading',
    confirmContractBtn: 'Apply contract confirmation',
    redWarningTitle: 'Red Contract Warning — Counterparty Written Consent Required',
    redWarningBody: (reason) =>
      `Slowing down without an unconditional confirmed virtual-arrival / slow-steaming clause may breach utmost-despatch obligations (${reason}). Obtain written consent from the counterparty to this exact advice before accepting.`,
    evaluateBtn: 'Run formal safety gate and speed options',
    optionsHeading: 'Speed options and formal safety verdict',
    optionsCols: ['Option', 'Speed (SOG)', 'Arrival (UTC)', 'Wait', 'Fuel burn', 'Safety verdict'],
    draftGoldBtn: 'Draft speed-reduction proposal for human send',
    draftHeading: 'Draft message for human review and copy',
    draftNeverAutoSends: 'CAELUS never sends messages automatically. Review, copy and send through your own channel.',
    copyDraftBtn: 'Copy draft to clipboard',
    copiedLabel: 'Copied',
    noAdviceReasons: {
      gate: 'Forecast accuracy gate is closed (needs proven gain over “nothing changes” in >= 2 areas).',
      missing_input: 'Required voyage or ship safety limit inputs are missing.',
      position_stale: 'Ship position and distance reading is older than 1 hour.',
      wait_not_measured: 'Waiting-time forecast in this area does not yet have 10+ scored error samples.',
      no_time_to_save: 'No slower speed above minimum safe speed arrives before the latest arrival deadline.',
      beyond_measured_horizon: 'Expected start or arrival lies beyond the open measured forecast horizon.',
      contract_unknown: 'Charter arrangement or speed clause has not been confirmed by a person.',
      sea_forecast_incomplete: 'Hourly wave or wind forecast along the route or arrival is incomplete.',
      no_safety_verdict: 'Formal safety solver produced no verdict; no advice is ever shown without a verdict.',
      unsafe: 'Slower speed options violate wave, wind, arrival deadline or bunker reserve safety rules.',
      no_fuel_saving: 'Slowing down saves no fuel according to the ship’s own consumption curve.',
    },
    missingLabels: {
      now: 'current time',
      min_safe_speed: 'minimum safe speed',
      max_speed: 'maximum speed',
      max_wave: 'max wave limit',
      max_wind: 'max wind limit',
      distance: 'distance remaining',
      speed: 'current speed',
      terminal_time: 'terminal start time',
      arrival_margin: 'arrival margin',
      cancelling_date: 'cancelling date status',
      sea_forecast: 'hourly sea forecast',
    },
    limitLabels: {
      fuel_unknown: 'ship fuel curve missing (saving unknown)',
      price_unknown: 'fuel price missing',
      anchor_fuel_unknown: 'anchor burn missing',
      bunker_not_checked: 'bunker reserve not checked',
      start_is_an_estimate: 'start time is a measured queue estimate, not a confirmed berth slot',
      speed_over_ground: 'speeds are over ground (currents not subtracted separately)',
      bills_of_lading_not_checked: 'bill-of-lading holder rights not checked',
    },
    ledger: {
      heading: 'Company immutable savings and error ledger',
      note: 'Append-only SHA-256 hash chain. Times CAELUS was wrong (too late or too early, or negative fuel savings) cannot be edited or deleted; corrections append beside the preserved first score.',
      signInNote: 'Sign into a company account to view or append to the company savings ledger.',
      verifiedLine: (head) => `SHA-256 chain and independent head anchor verified${head ? ` · Head: ${head.slice(0, 16)}…` : ' (empty ledger)'}`,
      recordAdviceBtn: 'Record this advice in company ledger',
      emptyLedger: 'No Wait Killer advice recorded in this company’s ledger yet.',
      scoreSummary: {
        accepted: 'Accepted',
        declined: 'Declined',
        undecided: 'Undecided',
        right: 'Right (within window)',
        tooLate: 'CAELUS wrong (too late)',
        tooEarly: 'CAELUS wrong (too early)',
        notKnown: 'Outcome unknown',
        corrected: 'Corrected (first score kept)',
        actualFuelSaved: 'Actual net sea fuel saved',
        savingUnknownCount: 'Accepted with unknown saving',
      },
      acceptBtn: 'Record accepted',
      declineBtn: 'Record declined',
      consentPartyLabel: 'Consenting counterparty',
      consentGivenByLabel: 'Person giving consent',
      consentEvidenceLabel: 'Written consent evidence / message ID',
      outcomeArrivalLabel: 'Actual arrival (UTC, YYYY-MM-DDTHH:MM)',
      outcomeStartLabel: 'Actual berth/transit start (UTC, YYYY-MM-DDTHH:MM)',
      outcomeFuelKgLabel: 'Actual sea fuel used (kg, optional)',
      outcomeSourceLabel: 'Outcome source (e.g. deck log / SOF)',
      correctionReasonLabel: 'Correction reason',
      recordOutcomeBtn: 'Record actual outcome',
      appendCorrectionBtn: 'Append outcome correction',
    },
  },
  el: {
    eyebrow: 'Μείωση Αναμονής · Πύλη Ουράς, Ναυλοσύμφωνο, Ασφάλεια και Αμετάβλητο Καθολικό',
    unknown: 'άγνωστο',
    notMeasured: 'μη μετρημένο',
    companyLabel: 'Εταιρεία',
    utcPlaceholder: '2026-01-10T16:00',
    speedKnCell: (kn) => `${kn} kn`,
    horizonCell: (h) => `+${h}ώ`,
    shipChipLabel: (name, imo) => `${name} · IMO ${imo}`,
    clauseSpottedLine: (num, kind, excluded, excerpt) =>
      `Ρήτρα ${num} · ${kind}${excluded ? ' (ΕΞΑΙΡΕΙΤΑΙ)' : ''} — ${excerpt}`,
    ledgerRowLine: (fromKn, toKn, decision, score, saved, corr) =>
      `${fromKn} kn -> ${toKn} kn · απόφαση: ${decision} · βαθμός: ${score} · εξοικονόμηση: ${saved}${corr > 0 ? ` · διορθώσεις: ${corr}` : ''}`,
    gateClosedTitle: 'Η συμβουλή ταχύτητας είναι κλειστή — εμφάνιση μόνο τρέχουσας ουράς',
    gateOpenNoAdviceTitle: 'Η πύλη ουράς είναι ανοιχτή· λείπει στοιχείο ή έλεγχος ασφάλειας',
    decisionSentence: (fromKn, toKn, arrUtc, startUtc) =>
      `Μειώστε ταχύτητα από ${fromKn} kn σε ${toKn} kn· άφιξη στις ${arrUtc} πριν την έναρξη ${startUtc}.`,
    savingLine: (fuel, money, waitH) => `Εκτιμώμενη εξοικονόμηση: καύσιμο ${fuel}, κόστος ${money}, μείωση αναμονής ${waitH}.`,
    riskLine: (limits, p90) => `Όρια και κίνδυνος: ${limits}${p90 ? ` · Αφαιρέθηκε περιθώριο p90 (${p90})` : ''}.`,
    gateReasons: {
      queue_unavailable: 'Η σύνοψη ουράς δεν είναι διαθέσιμη ακόμη.',
      area_not_measured: 'Η περιοχή δεν περιλαμβάνεται στις μετρημένες περιοχές.',
      queue_stale: 'Η τελευταία μέτρηση ουράς είναι παλαιότερη από 2 ώρες.',
      forecast_not_better_here: 'Η πρόβλεψη δεν έχει ξεπεράσει ακόμη τη γραμμή βάσης «καμία αλλαγή» σε 24+ δείγματα.',
      too_few_areas: 'Η ακρίβεια πρόβλεψης δεν ξεπερνά τη γραμμή βάσης σε τουλάχιστον 2 περιοχές.',
    },
    queueHeading: 'Μετρημένη ουρά και πύλη ακρίβειας στις έξι περιοχές προσέγγισης',
    queueNote: (minAreas, minSamples) =>
      `Η συμβουλή ανοίγει μόνο όταν η πρόβλεψη κερδίζει σε αυτή την περιοχή και σε τουλάχιστον ${minAreas} περιοχές (${minSamples}+ δείγματα).`,
    areaSelectLabel: 'Περιοχή προσέγγισης',
    queueCols: ['Περιοχή', 'Πλοία σε αναμονή', 'Τελευταία μέτρηση', 'Διάμεση αναμονή 7ημ', 'Πρόβλεψη αναμονής'],
    horizonCols: ['Ορίζοντας', 'Δείγματα (n)', 'Πρόβλεψη p50 / p90', 'Βάση p50 / p90', 'Πύλη'],
    beatsLabel: (beats) => (beats ? 'Ανοιχτή' : 'Κλειστή'),
    areasPassingLine: (h, count, minAreas) => `Ορίζοντας +${h}ώ: ${count} / ${minAreas} περιοχές`,
    voyageHeading: 'Πλους, παράθυρο έναρξης και πρόγνωση θαλάσσης',
    voyageNote: 'Δεν δίνεται συμβουλή χωρίς πρόσφατη θέση και πλήρη ωριαία πρόγνωση.',
    shipNameLabel: 'Όνομα πλοίου',
    shipImoLabel: 'IMO (7 ψηφία, προαιρετικό)',
    distanceNmLabel: 'Υπολειπόμενη απόσταση (nm)',
    currentSpeedKnLabel: 'Τρέχουσα ταχύτητα (kn)',
    startSourceLabel: 'Πηγή αναμενόμενης έναρξης',
    startTerminalOpt: 'Ώρα τερματικού σταθμού',
    startQueueOpt: 'Μετρημένη ουρά (μείον p90)',
    terminalStartUtcLabel: 'Ώρα έναρξης τερματικού (UTC)',
    arrivalMarginMinLabel: 'Περιθώριο ασφαλείας άφιξης (λεπτά)',
    cancellingKindLabel: 'Ημερομηνία ακύρωσης (cancelling)',
    cancellingNoneOpt: 'Χωρίς ημερομηνία ακύρωσης',
    cancellingDateOpt: 'Συγκεκριμένη ημερομηνία',
    cancellingUnknownOpt: 'Άγνωστο',
    cancellingUtcLabel: 'Ώρα ακύρωσης (UTC)',
    routeWaveMLabel: 'Μέγιστο κύμα διαδρομής (m)',
    routeWindKnLabel: 'Μέγιστος άνεμος διαδρομής (kn)',
    figuresHeading: 'Στοιχεία και καμπύλη κατανάλωσης του ίδιου του πλοίου',
    figuresNote: 'Δεν χρησιμοποιείται ποτέ μέσος όρος κλάσης. Χωρίς στοιχεία του πλοίου η κατανάλωση εμφανίζεται ως «άγνωστο».',
    minSafeSpeedLabel: 'Ελάχιστη ασφαλής ταχύτητα (kn)',
    maxSpeedLabel: 'Μέγιστη ταχύτητα (kn)',
    maxWaveLabel: 'Όριο κύματος (m)',
    maxWindLabel: 'Όριο ανέμου (kn)',
    point1SpeedLabel: 'Σημείο 1 ταχύτητα (kn)',
    point1BurnLabel: 'Σημείο 1 κατανάλωση (t/ημ)',
    point2SpeedLabel: 'Σημείο 2 ταχύτητα (kn)',
    point2BurnLabel: 'Σημείο 2 κατανάλωση (t/ημ)',
    anchorBurnLabel: 'Κατανάλωση αγκυροβολίου (t/ημ)',
    fuelPriceLabel: 'Τιμή καυσίμου ανά τόνο',
    currencyLabel: 'Νόμισμα',
    fuelOnBoardLabel: 'Καύσιμα επί του πλοίου (t)',
    fuelReserveLabel: 'Απαιτούμενο απόθεμα (t)',
    figuresSourceLabel: 'Πηγή στοιχείων',
    saveFiguresBtn: 'Αποθήκευση στοιχείων στη συσκευή',
    contractHeading: 'Έλεγχος ναυλοσυμφώνου και ρήτρας virtual arrival',
    contractNote: 'Το κείμενο ελέγχεται μόνο τοπικά στον περιηγητή και δεν αποθηκεύεται ποτέ στο καθολικό.',
    notLegalAdvice: 'Δεν αποτελεί νομική συμβουλή.',
    charterKindLabel: 'Είδος ναύλωσης',
    charterUnknownOpt: 'Άγνωστο',
    charterVoyageOpt: 'Ναύλωση ταξιδιού',
    charterTimeOpt: 'Χρονοναύλωση',
    charterOwnOpt: 'Ίδιος λογαριασμός (χωρίς ναυλωτή)',
    clausePasteLabel: 'Κείμενο ρήτρας ταχύτητας (τοπικός έλεγχος)',
    clauseDetectedHeading: 'Εντοπισμένες ρήτρες',
    clausePresentCheck: 'Υπάρχει ρήτρα virtual arrival / JIT που επιτρέπει μείωση ταχύτητας',
    clauseNumberLabel: 'Αριθμός ρήτρας',
    clauseNeedsRequestLabel: 'Απαιτείται αίτημα από την άλλη πλευρά;',
    yesLabel: 'Ναι',
    noLabel: 'Όχι',
    unsetLabel: 'Αναγνώστηκε όχι ακόμη',
    confirmedByLabel: 'Επιβεβαιώθηκε από',
    confirmContractBtn: 'Εφαρμογή επιβεβαίωσης',
    redWarningTitle: 'Κόκκινη Προειδοποίηση Ναυλοσυμφώνου — Απαιτείται Έγγραφη Συναίνεση',
    redWarningBody: (reason) =>
      `Η μείωση ταχύτητας χωρίς επιβεβαιωμένη ρήτρα μπορεί να παραβιάσει τις υποχρεώσεις ναύλωσης (${reason}). Απαιτείται έγγραφη συναίνεση πριν την αποδοχή.`,
    evaluateBtn: 'Εκτέλεση ελέγχου ασφάλειας και επιλογών ταχύτητας',
    optionsHeading: 'Επιλογές ταχύτητας και τυπικός έλεγχος ασφάλειας',
    optionsCols: ['Επιλογή', 'Ταχύτητα', 'Άφιξη (UTC)', 'Αναμονή', 'Κατανάλωση', 'Ασφάλεια'],
    draftGoldBtn: 'Σύνταξη πρότασης μείωσης ταχύτητας',
    draftHeading: 'Προσχέδιο μηνύματος για αντιγραφή από άνθρωπο',
    draftNeverAutoSends: 'Το CAELUS δεν αποστέλλει ποτέ αυτόματα μηνύματα.',
    copyDraftBtn: 'Αντιγραφή προσχεδίου',
    copiedLabel: 'Αντιγράφηκε',
    noAdviceReasons: {
      gate: 'Η πύλη ακρίβειας ουράς είναι κλειστή.',
      missing_input: 'Λείπουν υποχρεωτικά στοιχεία πλου ή ορίων πλοίου.',
      position_stale: 'Η θέση του πλοίου είναι παλαιότερη από 1 ώρα.',
      wait_not_measured: 'Η πρόβλεψη αναμονής δεν έχει ακόμη 10+ βαθμολογημένα δείγματα.',
      no_time_to_save: 'Δεν υπάρχει ασφαλής χαμηλότερη ταχύτητα εντός προθεσμίας.',
      beyond_measured_horizon: 'Η αναμενόμενη έναρξη υπερβαίνει τον μετρημένο ορίζοντα.',
      contract_unknown: 'Το ναυλοσύμφωνο δεν επιβεβαιώθηκε από άνθρωπο.',
      sea_forecast_incomplete: 'Ελλιπής ωριαία πρόγνωση θαλάσσης.',
      no_safety_verdict: 'Ο επιλυτής ασφάλειας δεν εξέδωσε ετυμηγορία.',
      unsafe: 'Οι χαμηλότερες ταχύτητες παραβιάζουν κανόνες ασφάλειας.',
      no_fuel_saving: 'Δεν προκύπτει εξοικονόμηση καυσίμου.',
    },
    missingLabels: {
      now: 'ώρα',
      min_safe_speed: 'ελάχιστη ασφαλής ταχύτητα',
      max_speed: 'μέγιστη ταχύτητα',
      max_wave: 'όριο κύματος',
      max_wind: 'όριο ανέμου',
      distance: 'απόσταση',
      speed: 'ταχύτητα',
      terminal_time: 'ώρα τερματικού',
      arrival_margin: 'περιθώριο άφιξης',
      cancelling_date: 'κατάσταση ακύρωσης',
      sea_forecast: 'πρόγνωση θαλάσσης',
    },
    limitLabels: {
      fuel_unknown: 'λείπει καμπύλη καυσίμου (εξοικονόμηση άγνωστη)',
      price_unknown: 'λείπει τιμή καυσίμου',
      anchor_fuel_unknown: 'λείπει κατανάλωση αγκυροβολίου',
      bunker_not_checked: 'δεν ελέγχθηκε το απόθεμα καυσίμου',
      start_is_an_estimate: 'η ώρα έναρξης είναι εκτίμηση ουράς',
      speed_over_ground: 'ταχύτητες ως προς τον βυθό',
      bills_of_lading_not_checked: 'δεν ελέγχθηκαν δικαιώματα φορτωτικών',
    },
    ledger: {
      heading: 'Αμετάβλητο εταιρικό καθολικό εξοικονόμησης και αστοχιών',
      note: 'Μόνο προσθήκη (αλυσίδα SHA-256). Οι φορές που το CAELUS έπεσε έξω δεν διαγράφονται ούτε ωραιοποιούνται.',
      signInNote: 'Συνδεθείτε σε εταιρικό λογαριασμό για πρόσβαση στο καθολικό.',
      verifiedLine: (head) => `Επαληθευμένη αλυσίδα SHA-256${head ? ` · Κεφαλή: ${head.slice(0, 16)}…` : ''}`,
      recordAdviceBtn: 'Καταχώριση συμβουλής στο καθολικό',
      emptyLedger: 'Δεν υπάρχουν ακόμη εγγραφές.',
      scoreSummary: {
        accepted: 'Εγκρίθηκαν',
        declined: 'Απορρίφθηκαν',
        undecided: 'Εκκρεμεί απόφαση',
        right: 'Σωστές',
        tooLate: 'Αστοχία CAELUS (αργοπορία)',
        tooEarly: 'Αστοχία CAELUS (πρόωρη άφιξη)',
        notKnown: 'Άγνωστο αποτέλεσμα',
        corrected: 'Με διόρθωση (διατηρείται η πρώτη βαθμολογία)',
        actualFuelSaved: 'Πραγματική εξοικονόμηση καυσίμου',
        savingUnknownCount: 'Εγκεκριμένες με άγνωστη εξοικονόμηση',
      },
      acceptBtn: 'Καταχώριση αποδοχής',
      declineBtn: 'Καταχώριση απόρριψης',
      consentPartyLabel: 'Συμβαλλόμενο μέρος συναίνεσης',
      consentGivenByLabel: 'Πρόσωπο συναίνεσης',
      consentEvidenceLabel: 'Αποδεικτικό έγγραφης συναίνεσης',
      outcomeArrivalLabel: 'Πραγματική άφιξη (UTC)',
      outcomeStartLabel: 'Πραγματική έναρξη (UTC)',
      outcomeFuelKgLabel: 'Πραγματικό καύσιμο (kg)',
      outcomeSourceLabel: 'Πηγή αποτελέσματος',
      correctionReasonLabel: 'Αιτία διόρθωσης',
      recordOutcomeBtn: 'Καταχώριση αποτελέσματος',
      appendCorrectionBtn: 'Προσθήκη διόρθωσης',
    },
  },
  fr: {
    eyebrow: 'Réducteur d’attente · Porte de file, Contrat, Sécurité et Registre immuable',
    unknown: 'inconnu',
    notMeasured: 'non mesuré',
    companyLabel: 'Entreprise',
    utcPlaceholder: '2026-01-10T16:00',
    speedKnCell: (kn) => `${kn} kn`,
    horizonCell: (h) => `+${h}h`,
    shipChipLabel: (name, imo) => `${name} · IMO ${imo}`,
    clauseSpottedLine: (num, kind, excluded, excerpt) =>
      `Cl. ${num} · ${kind}${excluded ? ' (EXCLUE)' : ''} — ${excerpt}`,
    ledgerRowLine: (fromKn, toKn, decision, score, saved, corr) =>
      `${fromKn} kn -> ${toKn} kn · décision : ${decision} · score : ${score} · économie réelle : ${saved}${corr > 0 ? ` · corrections : ${corr}` : ''}`,
    gateClosedTitle: 'Conseil de vitesse fermé — affichage de la file mesurée uniquement',
    gateOpenNoAdviceTitle: 'Porte de file ouverte ; une donnée, clause ou règle de sécurité bloque le conseil',
    decisionSentence: (fromKn, toKn, arrUtc, startUtc) =>
      `Ralentissez de ${fromKn} kn à ${toKn} kn sur le fond ; arrivée à ${arrUtc} avant le début de ${startUtc}.`,
    savingLine: (fuel, money, waitH) => `Économie estimée : carburant ${fuel}, montant ${money}, attente au mouillage réduite de ${waitH}.`,
    riskLine: (limits, p90) => `Limites et risque : ${limits}${p90 ? ` · Marge d’erreur p90 (${p90}) déduite` : ''}.`,
    gateReasons: {
      queue_unavailable: 'Le résumé de file en direct est indisponible ou non encore mesuré.',
      area_not_measured: 'La zone sélectionnée ne figure pas parmi les approches mesurées.',
      queue_stale: 'La dernière lecture de file a plus de 2 heures.',
      forecast_not_better_here: 'Dans cette zone, la prévision n’a pas encore battu la référence « rien ne change » sur 24+ échantillons.',
      too_few_areas: 'La prévision ne bat pas encore « rien ne change » dans au moins 2 zones ; le seuil n’est jamais abaissé.',
    },
    queueHeading: 'File mesurée et porte de précision sur six approches mondiales',
    queueNote: (minAreas, minSamples) =>
      `Le conseil de ralentissement ne s’ouvre que lorsque la prévision bat « rien ne change » ici et dans au moins ${minAreas} zones (${minSamples}+ échantillons).`,
    areaSelectLabel: 'Zone d’approche',
    queueCols: ['Zone', 'Navires en attente', 'Dernier relevé (UTC)', 'Attente médiane 7j', 'Attente prévue'],
    horizonCols: ['Horizon', 'Échantillons (n)', 'Prévision p50 / p90', 'Sans changement p50 / p90', 'Porte'],
    beatsLabel: (beats) => (beats ? 'Ouverte' : 'Fermée'),
    areasPassingLine: (h, count, minAreas) => `Horizon +${h}h : ${count} / ${minAreas} zones validées`,
    voyageHeading: 'Voyage, créneau de début et prévision météo marine',
    voyageNote: 'Aucun conseil si la position a plus d’une heure ou si la prévision horaire est incomplète.',
    shipNameLabel: 'Nom du navire',
    shipImoLabel: 'IMO (7 chiffres, facultatif)',
    distanceNmLabel: 'Distance restante par mer (nm)',
    currentSpeedKnLabel: 'Vitesse fond actuelle (kn)',
    startSourceLabel: 'Source du début prévu',
    startTerminalOpt: 'Heure donnée par le terminal',
    startQueueOpt: 'Prévision de file mesurée (moins erreur p90)',
    terminalStartUtcLabel: 'Heure du terminal (UTC, YYYY-MM-DDTHH:MM)',
    arrivalMarginMinLabel: 'Marge de sécurité avant début (minutes)',
    cancellingKindLabel: 'Date d’annulation (laycan cancelling)',
    cancellingNoneOpt: 'Aucune date d’annulation (confirmé)',
    cancellingDateOpt: 'Date d’annulation précise',
    cancellingUnknownOpt: 'Inconnue',
    cancellingUtcLabel: 'Heure d’annulation (UTC, YYYY-MM-DDTHH:MM)',
    routeWaveMLabel: 'Hauteur maximale de vague prévue (m)',
    routeWindKnLabel: 'Vent maximal prévu (kn)',
    figuresHeading: 'Limites et consommation propres au navire',
    figuresNote: 'Aucune moyenne de classe ni loi cubique n’est utilisée. Sans la courbe propre du navire, la consommation affiche « inconnu ».',
    minSafeSpeedLabel: 'Vitesse minimale sûre (kn)',
    maxSpeedLabel: 'Vitesse maximale (kn)',
    maxWaveLabel: 'Limite de vague (m)',
    maxWindLabel: 'Limite de vent (kn)',
    point1SpeedLabel: 'Point 1 vitesse (kn)',
    point1BurnLabel: 'Point 1 consommation (t/jour)',
    point2SpeedLabel: 'Point 2 vitesse (kn)',
    point2BurnLabel: 'Point 2 consommation (t/jour)',
    anchorBurnLabel: 'Consommation au mouillage (t/jour, facultatif)',
    fuelPriceLabel: 'Prix du carburant par tonne (facultatif)',
    currencyLabel: 'Devise',
    fuelOnBoardLabel: 'Carburant à bord (tonnes, facultatif)',
    fuelReserveLabel: 'Réserve minimale requise (tonnes, facultatif)',
    figuresSourceLabel: 'Source des chiffres (ex. rapport midi)',
    saveFiguresBtn: 'Enregistrer les chiffres sur cet appareil',
    contractHeading: 'Vérification de la charte-partie et clause d’arrivée virtuelle',
    contractNote: 'Le texte collé est analysé localement dans ce navigateur uniquement ; il n’est jamais envoyé à une IA ni stocké au registre.',
    notLegalAdvice: 'Cette vérification n’est pas un avis juridique.',
    charterKindLabel: 'Type d’affrètement',
    charterUnknownOpt: 'Inconnu (non vérifié)',
    charterVoyageOpt: 'Affrètement au voyage',
    charterTimeOpt: 'Affrètement à temps',
    charterOwnOpt: 'Compte propre (aucun affréteur, confirmé)',
    clausePasteLabel: 'Texte de clause vitesse / arrivée virtuelle (analyse locale uniquement)',
    clauseDetectedHeading: 'Clauses détectées dans le texte',
    clausePresentCheck: 'Une clause d’arrivée virtuelle, JIT ou slow-steaming autorise à ralentir',
    clauseNumberLabel: 'Numéro de clause',
    clauseNeedsRequestLabel: 'La clause exige-t-elle une demande de l’autre partie ?',
    yesLabel: 'Oui',
    noLabel: 'Non',
    unsetLabel: 'Non encore lu',
    confirmedByLabel: 'Personne confirmant la lecture du contrat',
    confirmContractBtn: 'Appliquer la confirmation contractuelle',
    redWarningTitle: 'Alerte Rouge Contrat — Accord Écrit de la Contrepartie Requis',
    redWarningBody: (reason) =>
      `Ralentir sans clause confirmée et inconditionnelle d’arrivée virtuelle peut violer l’obligation de diligence (${reason}). Obtenez l’accord écrit de la contrepartie pour ce conseil précis avant d’accepter.`,
    evaluateBtn: 'Exécuter la porte formelle de sécurité et les options',
    optionsHeading: 'Options de vitesse et verdict formel de sécurité',
    optionsCols: ['Option', 'Vitesse (SOG)', 'Arrivée (UTC)', 'Attente', 'Consommation', 'Verdict sécurité'],
    draftGoldBtn: 'Préparer le message de réduction de vitesse',
    draftHeading: 'Projet de message pour relecture et copie humaine',
    draftNeverAutoSends: 'CAELUS n’envoie jamais de message automatiquement. Relisez, copiez et envoyez via votre canal.',
    copyDraftBtn: 'Copier le message',
    copiedLabel: 'Copié',
    noAdviceReasons: {
      gate: 'Porte de précision fermée (gain prouvé requis dans >= 2 zones).',
      missing_input: 'Données obligatoires de voyage ou de limites navire manquantes.',
      position_stale: 'Position du navire datant de plus d’une heure.',
      wait_not_measured: 'Prévision d’attente sans 10+ échantillons d’erreur évalués.',
      no_time_to_save: 'Aucune vitesse réduite sûre ne respecte l’heure limite d’arrivée.',
      beyond_measured_horizon: 'L’arrivée dépasse l’horizon de prévision validé.',
      contract_unknown: 'Contrat non confirmé par une personne.',
      sea_forecast_incomplete: 'Prévision horaire de mer incomplète sur la route.',
      no_safety_verdict: 'Aucun verdict du solveur formel de sécurité.',
      unsafe: 'Les vitesses réduites violent une règle de sécurité.',
      no_fuel_saving: 'Ralentir n’économise pas de carburant selon la courbe du navire.',
    },
    missingLabels: {
      now: 'heure actuelle',
      min_safe_speed: 'vitesse minimale sûre',
      max_speed: 'vitesse maximale',
      max_wave: 'limite de vague',
      max_wind: 'limite de vent',
      distance: 'distance restante',
      speed: 'vitesse actuelle',
      terminal_time: 'heure terminal',
      arrival_margin: 'marge d’arrivée',
      cancelling_date: 'date d’annulation',
      sea_forecast: 'prévision météo marine',
    },
    limitLabels: {
      fuel_unknown: 'courbe carburant absente (économie inconnue)',
      price_unknown: 'prix carburant absent',
      anchor_fuel_unknown: 'consommation mouillage absente',
      bunker_not_checked: 'réserve soute non vérifiée',
      start_is_an_estimate: 'heure de début estimée depuis la file mesurée',
      speed_over_ground: 'vitesses sur le fond (courants non déduits)',
      bills_of_lading_not_checked: 'droits des porteurs de connaissements non vérifiés',
    },
    ledger: {
      heading: 'Registre immuable d’économies et d’erreurs de l’entreprise',
      note: 'Chaîne SHA-256 en ajout seul. Les erreurs de CAELUS (trop tard ou trop tôt, ou perte de carburant) ne peuvent être ni modifiées ni supprimées.',
      signInNote: 'Connectez-vous à un compte entreprise pour consulter ou compléter le registre.',
      verifiedLine: (head) => `Chaîne SHA-256 et tête indépendante vérifiées${head ? ` · Tête : ${head.slice(0, 16)}…` : ' (registre vide)'}`,
      recordAdviceBtn: 'Inscrire ce conseil au registre',
      emptyLedger: 'Aucun conseil inscrit au registre de cette entreprise.',
      scoreSummary: {
        accepted: 'Acceptés',
        declined: 'Refusés',
        undecided: 'Sans décision',
        right: 'Justes (dans le créneau)',
        tooLate: 'CAELUS en tort (trop tard)',
        tooEarly: 'CAELUS en tort (trop tôt)',
        notKnown: 'Résultat inconnu',
        corrected: 'Corrigés (premier score conservé)',
        actualFuelSaved: 'Carburant mer réellement économisé',
        savingUnknownCount: 'Acceptés avec économie inconnue',
      },
      acceptBtn: 'Inscrire accepté',
      declineBtn: 'Inscrire refusé',
      consentPartyLabel: 'Contrepartie donnant son accord',
      consentGivenByLabel: 'Personne signataire',
      consentEvidenceLabel: 'Preuve écrite / identifiant du message',
      outcomeArrivalLabel: 'Arrivée réelle (UTC, YYYY-MM-DDTHH:MM)',
      outcomeStartLabel: 'Début réel (UTC, YYYY-MM-DDTHH:MM)',
      outcomeFuelKgLabel: 'Carburant mer consommé (kg, facultatif)',
      outcomeSourceLabel: 'Source du relevé (ex. journal de bord / SOF)',
      correctionReasonLabel: 'Motif de correction',
      recordOutcomeBtn: 'Enregistrer le résultat réel',
      appendCorrectionBtn: 'Ajouter une correction',
    },
  },
};
