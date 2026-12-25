/**
 * Plain-language 4-locale copy (`tr`, `en`, `el`, `fr`) for Port-call Notary (`6.3`, `6.5`, `6.6`).
 * Zero banned words, zero fake figures, mandatory integrity & legal limit statements.
 */
import type { CaelusLocale } from '../../i18n';

export interface NotaryCopy {
  readonly eyebrow: string;
  readonly verifyEyebrow: string;
  readonly emptyTitle: string;
  readonly emptyLead: string;
  readonly agreedTitle: string;
  readonly partedTitle: (utc: string, diffText: string) => string;
  readonly singleSideTitle: (party: string) => string;
  readonly eventsOnlyTitle: (count: number) => string;
  readonly integrityLimit: string;
  readonly legalLimit: string;
  readonly confidentialityLimit: string;
  readonly splitHeading: string;
  readonly splitNote: string;
  readonly unifiedLegend: string;
  readonly ownerLegend: string;
  readonly chartererLegend: string;
  readonly gapLegend: string;
  readonly noDataGapLabel: string;
  readonly inspectScrubLabel: string;
  readonly partAtLabel: string;
  readonly clocksNeverPart: string;
  readonly termsDifferNote: (terms: string) => string;
  readonly exportHeading: string;
  readonly exportNote: string;
  readonly exportPdfBtn: string;
  readonly exportJsonBtn: string;
  readonly openVerifyLink: string;
  readonly companySealsHeading: string;
  readonly companySealsSignIn: string;
  readonly companySealsEmpty: string;
  readonly loadSealBtn: string;
  readonly localFileHeading: string;
  readonly localFileNote: string;
  readonly chooseFileBtn: string;
  readonly builderHeading: string;
  readonly builderNote: string;
  readonly vesselNameLabel: string;
  readonly vesselImoLabel: string;
  readonly vesselMmsiLabel: string;
  readonly portNameLabel: string;
  readonly portUnlocodeLabel: string;
  readonly portTimeZoneLabel: string;
  readonly operationLabel: string;
  readonly loadingOp: string;
  readonly dischargingOp: string;
  readonly currencyLabel: string;
  readonly norUtcLabel: string;
  readonly completedUtcLabel: string;
  readonly cargoTonnesLabel: string;
  readonly allowanceHoursLabel: string;
  readonly turnTimeHoursLabel: string;
  readonly ownerDemurrageDayLabel: string;
  readonly chartererDemurrageDayLabel: string;
  readonly despatchDayLabel: string;
  readonly clauseNumberLabel: string;
  readonly clauseTextLabel: string;
  readonly interruptionKindLabel: string;
  readonly interruptionFromUtcLabel: string;
  readonly interruptionToUtcLabel: string;
  readonly ownerStopsLaytimeLabel: string;
  readonly chartererStopsLaytimeLabel: string;
  readonly addNoDataGapLabel: string;
  readonly gapFromUtcLabel: string;
  readonly gapToUtcLabel: string;
  readonly buildRecordBtn: string;
  readonly clearDraftBtn: string;
  readonly openQuestionsHeading: string;
  readonly sealHeading: string;
  readonly sealConfirmCheckbox: (sha: string) => string;
  readonly sealSubmitBtn: string;
  readonly sealedBadge: (keyId: string, atUtc: string) => string;
  readonly unknown: string;
  readonly companyLabel: string;
  readonly sealedUtcLabel: string;
  readonly sha256ShortLabel: string;
  readonly sha256JcsLabel: string;
  readonly ed25519KeyIdLabel: string;
  readonly laytimeRecheckLabel: string;
  readonly utcPlaceholder: string;
  readonly utcAxisLabel: (shortUtc: string) => string;
  readonly utcAndPortLine: (utc: string, portWall: string, offset: string) => string;
  readonly fileSizeLine: (name: string, byteLength: number) => string;
  readonly clockChangePrompt: (changesAtUtc: string) => string;
  readonly interruptionKinds: {
    readonly weather: string;
    readonly shifting: string;
    readonly strike: string;
    readonly breakdown_owner: string;
    readonly breakdown_charterer: string;
    readonly port_closure: string;
    readonly other: string;
  };
  readonly keyTableCols: readonly [string, string, string, string];
  readonly keyStatusActive: string;
  readonly keyStatusCompromised: string;
  readonly ownerLabel: string;
  readonly chartererLabel: string;
  readonly clockLabels: {
    readonly off: string;
    readonly laytime: string;
    readonly demurrage: string;
  };
  readonly verifyPage: {
    readonly titleIdle: string;
    readonly titleValid: (vessel: string, port: string) => string;
    readonly titleBroken: string;
    readonly leadLocalOnly: string;
    readonly dropHint: string;
    readonly selectSealedJson: string;
    readonly validHeading: string;
    readonly brokenHeading: string;
    readonly cannotCheckHeading: string;
    readonly calculationReproduced: string;
    readonly calculationDiffers: string;
    readonly calculationNone: string;
    readonly historicalKeyNote: (untilUtc: string) => string;
    readonly activeKeyNote: string;
    readonly keysHeading: string;
    readonly keysNote: (source: 'live' | 'bundled') => string;
    readonly reasons: {
      readonly NOT_A_SEALED_FILE: string;
      readonly BYTES_CHANGED: string;
      readonly RECORD_CHANGED: string;
      readonly SIGNATURE_WRONG: string;
      readonly KEY_NOT_PUBLISHED: string;
      readonly KEY_COMPROMISED: string;
      readonly KEY_NOT_VALID_THEN: string;
      readonly ED25519_NOT_SUPPORTED: string;
    };
  };
}

export const NOTARY_COPY: Record<CaelusLocale, NotaryCopy> = {
  tr: {
    eyebrow: 'Deniz Noteri · İki Taraflı Starya ve Mühür',
    verifyEyebrow: 'Deniz Noteri · Hesapsız Yerel Mühür Doğrulama',
    emptyTitle: 'Liman uğrağı kaydını açın veya oluşturun',
    emptyLead: 'Armatör ve kiracı saatleri anlaştığı sürece tek çizgi yürür; ayrıldıkları dakikada ikiye bölünür.',
    agreedTitle: 'İki tarafın saati dakika dakika örtüşüyor',
    partedTitle: (utc, diff) => `Saatler ${utc.slice(0, 16).replace('T', ' ')} UTC’de ayrılıyor (${diff})`,
    singleSideTitle: (party) => `Yalnızca ${party} okuması girildi; karşı taraf bekleniyor`,
    eventsOnlyTitle: (count) => `${count} kayıtlı zaman çizelgesi olayı, starya hesabı girilmedi`,
    integrityLimit:
      'Bütünlük sınırı: Mühür yalnızca dosyanın mühürlendiği andan sonra tek bir bayt bile değişmediğini kanıtlar; AIS verisinin, hava modelinin, olay tutanağının (SOF) veya girilen bilginin kaynağında doğru olduğunu kanıtlamaz.',
    legalLimit:
      'Hukuki sınır: Bu hesap, tarafların girdiği sözleşme okumalarından üretilen deterministik aritmetiktir; hukuki tavsiye, resmi devlet noterliği işlemi veya hakem kararı değildir.',
    confidentialityLimit:
      'Gizlilik: Olay tutanağı (SOF) ve çarter parti metinleri şirkete özeldir; izin olmadan hiçbir yapay zekâ modeline gönderilmez ve hata günlüklerine yazılmaz.',
    splitHeading: 'İki taraflı starya zaman çizelgesi',
    splitNote: 'Saatler aynı sayarken çizgi tektir. İlk uyuşmazlık dakikasında çizgi ayrılır; aradaki altın alan biriken süre farkıdır.',
    unifiedLegend: 'Ortak saat (tam mutabakat)',
    ownerLegend: 'Armatör saati',
    chartererLegend: 'Kiracı saati',
    gapLegend: 'Uyuşmazlık aralığı',
    noDataGapLabel: 'Kayıtlı veri yok (tahmin yürütülmez)',
    inspectScrubLabel: 'Dakika inceleyici',
    partAtLabel: 'Ayrıldığı ilk dakika',
    clocksNeverPart: 'Armatör ve kiracı saatleri hiçbir dakikada ayrılmadı.',
    termsDifferNote: (terms) => `Saatler aynı yürüdü ancak şu sözleşme kalemleri farklı okundu: ${terms}`,
    exportHeading: 'Dışa aktarma ve doğrulama',
    exportNote: 'Kanonik JSON çıktısı mühür baytlarını birebir korur; PDF çıktısı bütünlük ve hukuki sınır beyanını ilk sayfada taşır.',
    exportPdfBtn: 'PDF olarak indir',
    exportJsonBtn: 'Kanonik JSON indir',
    openVerifyLink: 'Hesapsız yerel mühür doğrulama sayfasını aç',
    companySealsHeading: 'Şirketin mühürlü kayıtları',
    companySealsSignIn: 'Şirket mühürlerini görmek veya yeni kayıt mühürlemek için şirket hesabıyla oturum açın. Yerel doğrulama ve taslak hazırlama oturumsuz çalışır.',
    companySealsEmpty: 'Bu şirket için henüz mühürlenmiş liman uğrağı kaydı yok.',
    loadSealBtn: 'Kaydı aç ve doğrula',
    localFileHeading: 'Yerel kayıt veya mühürlü dosya aç',
    localFileNote: 'Seçilen dosya tarayıcıdan dışarı çıkmaz; sunucuya yüklenmez.',
    chooseFileBtn: 'JSON dosyası seç',
    builderHeading: 'İki taraflı liman uğrağı kaydı hazırla',
    builderNote: 'Hiçbir alan varsayılan değerle doldurulmaz. Okunmayan sözleşme maddesi soru olarak kalır.',
    vesselNameLabel: 'Gemi adı',
    vesselImoLabel: 'IMO numarası (7 hane, isteğe bağlı)',
    vesselMmsiLabel: 'MMSI (9 hane, isteğe bağlı)',
    portNameLabel: 'Liman adı',
    portUnlocodeLabel: 'UN/LOCODE (isteğe bağlı)',
    portTimeZoneLabel: 'Liman saat dilimi (IANA)',
    operationLabel: 'Operasyon',
    loadingOp: 'Yükleme',
    dischargingOp: 'Tahliye',
    currencyLabel: 'Para birimi',
    norUtcLabel: 'Hazırlık mektubu (NOR) zamanı (UTC, YYYY-AA-GGTHH:DD)',
    completedUtcLabel: 'Operasyon bitişi (UTC, YYYY-AA-GGTHH:DD)',
    cargoTonnesLabel: 'Yük miktarı (ton)',
    allowanceHoursLabel: 'İzin verilen starya süresi (saat)',
    turnTimeHoursLabel: 'Hazırlık bekleme süresi (saat)',
    ownerDemurrageDayLabel: 'Armatör günlük sürastarya (tam tutar)',
    chartererDemurrageDayLabel: 'Kiracı günlük sürastarya (tam tutar)',
    despatchDayLabel: 'Günlük dispeç (0 = yok)',
    clauseNumberLabel: 'Dayanak madde numarası',
    clauseTextLabel: 'Madde metni (şirkete özel gizli)',
    interruptionKindLabel: 'Kesinti türü (isteğe bağlı)',
    interruptionFromUtcLabel: 'Kesinti başlangıcı (UTC, YYYY-AA-GGTHH:DD)',
    interruptionToUtcLabel: 'Kesinti bitişi (UTC, YYYY-AA-GGTHH:DD)',
    ownerStopsLaytimeLabel: 'Armatöre göre bu kesinti staryayı durdurur',
    chartererStopsLaytimeLabel: 'Kiracıya göre bu kesinti staryayı durdurur',
    addNoDataGapLabel: 'Kayıtsız veri boşluğu (no_data) ekle',
    gapFromUtcLabel: 'Veri boşluğu başlangıcı (UTC, YYYY-AA-GGTHH:DD)',
    gapToUtcLabel: 'Veri boşluğu bitişi (UTC, YYYY-AA-GGTHH:DD)',
    buildRecordBtn: 'Kaydı hesapla ve çizelgeyi çiz',
    clearDraftBtn: 'Taslağı temizle',
    openQuestionsHeading: 'Mühürlemeden önce yanıtlanması gereken açık sorular',
    sealHeading: 'Şirket adına mühürle (Ed25519)',
    sealConfirmCheckbox: (sha) => `Gördüğüm kaydın SHA-256 özeti ${sha} ile birebir aynıdır; şirket adına mühürlenmesini onaylıyorum.`,
    sealSubmitBtn: 'Kaydı mühürle',
    sealedBadge: (keyId, atUtc) => `Mühürlendi · Anahtar ${keyId} · ${atUtc}`,
    unknown: 'bilinmiyor',
    companyLabel: 'Şirket',
    sealedUtcLabel: 'Mühür zamanı (UTC)',
    sha256ShortLabel: 'SHA-256',
    sha256JcsLabel: 'SHA-256 (RFC 8785)',
    ed25519KeyIdLabel: 'Ed25519 Anahtar Kimliği',
    laytimeRecheckLabel: 'Starya yeniden hesap kontrolü',
    utcPlaceholder: '2026-03-02T05:00',
    utcAxisLabel: (shortUtc) => `${shortUtc} UTC`,
    utcAndPortLine: (utc, portWall, offset) => `${utc} UTC · ${portWall} (${offset})`,
    fileSizeLine: (name, byteLength) => `${name} (${byteLength} bayt)`,
    clockChangePrompt: (at) => `Liman saati ${at} anında değişiyor. Hesabın yürütüleceği saat farkını seçin:`,
    interruptionKinds: {
      weather: 'Hava muhalefeti',
      shifting: 'Rıhtım değiştirme',
      strike: 'Grev',
      breakdown_owner: 'Armatör kaynaklı arıza',
      breakdown_charterer: 'Kiracı kaynaklı arıza',
      port_closure: 'Liman kapanması',
      other: 'Diğer kesinti',
    },
    keyTableCols: ['Anahtar Kimliği', 'Ed25519 Açık Anahtar', 'Başlangıç (UTC)', 'Bitiş (UTC)'],
    keyStatusActive: 'yürürlükte',
    keyStatusCompromised: 'İPTAL EDİLDİ',
    ownerLabel: 'Armatör',
    chartererLabel: 'Kiracı',
    clockLabels: {
      off: 'Durdu',
      laytime: 'Starya işliyor',
      demurrage: 'Sürastarya işliyor',
    },
    verifyPage: {
      titleIdle: 'Mühürlü dosyayı cihazınızda doğrulayın',
      titleValid: (vessel, port) => `Mühür sağlam: ${vessel} · ${port}`,
      titleBroken: 'Mühür doğrulaması başarısız — dosya değiştirilmiş veya geçersiz',
      leadLocalOnly: 'Dosya hiçbir sunucuya gönderilmez. RFC 8785 kanonik bayt kontrolü, SHA-256 ve Ed25519 imza doğrulaması tamamen bu tarayıcıda çalışır.',
      dropHint: 'Mühürlü .json dosyasını buraya bırakın veya cihazınızdan seçin.',
      selectSealedJson: 'Mühürlü JSON dosyası seç',
      validHeading: 'Kriptografik mühür doğrulandı',
      brokenHeading: 'Mühür bozuk veya geçersiz',
      cannotCheckHeading: 'Bu tarayıcı Ed25519 doğrulamasını desteklemiyor',
      calculationReproduced: 'Starya aritmetiği kayıttaki girdilerden birebir aynı sonucu verdi.',
      calculationDiffers: 'Uyarı: Mühür sağlam, ancak kayıttaki tutar bugünkü yeniden hesaplamayla uyuşmuyor.',
      calculationNone: 'Bu kayıtta starya hesabı bulunmuyor (yalnızca olay zaman çizelgesi).',
      historicalKeyNote: (untilUtc) => `Döndürülmüş geçmiş anahtar (${untilUtc} tarihine kadar geçerliydi; mühür o aralıkta basıldığı için geçerlidir).`,
      activeKeyNote: 'Yürürlükteki yayımlanmış noter anahtarı.',
      keysHeading: 'Yayımlanmış noter açık anahtarları',
      keysNote: (source) =>
        source === 'live'
          ? 'Açık anahtar listesi yayımlanan uçtan doğrulandı (dosya verisi gönderilmedi).'
          : 'Çevrimdışı yerleşik açık anahtar listesi kullanılıyor (ağ bağlantısı gerekmez).',
      reasons: {
        NOT_A_SEALED_FILE: 'Dosya geçerli bir CAELUS mühürlü noter kaydı şemasında değil veya UTF-8 bozuk.',
        BYTES_CHANGED: 'Dosyanın ham baytları RFC 8785 kanonik biçiminden farklı (tek bir boşluk veya bayt değişmiş).',
        RECORD_CHANGED: 'Kayıt içeriğinin SHA-256 özeti mühürdeki özetle eşleşmiyor.',
        SIGNATURE_WRONG: 'Ed25519 kriptografik imzası bu kayıt, zaman damgası veya anahtarla eşleşmiyor.',
        KEY_NOT_PUBLISHED: 'Mühürdeki anahtar kimliği yayımlanmış CAELUS noter anahtarları arasında yok.',
        KEY_COMPROMISED: 'Bu imzalama anahtarı iptal edilmiş (sızıntı şüphesi); bu anahtarın hiçbir mührüne güvenilmez.',
        KEY_NOT_VALID_THEN: 'Mühür zaman damgası, bu anahtarın geçerli olduğu tarih aralığının dışında.',
        ED25519_NOT_SUPPORTED: 'Tarayıcının Web Crypto motorunda Ed25519 doğrulama desteği bulunamadı.',
      },
    },
  },
  en: {
    eyebrow: 'Port-call Notary · Two-Sided Laytime and Seal',
    verifyEyebrow: 'Port-call Notary · Accountless Local Seal Verification',
    emptyTitle: 'Open or prepare a port-call record',
    emptyLead: 'While owner and charterer clocks agree, one unified line runs; at the exact minute they disagree, the line parts.',
    agreedTitle: 'Owner and charterer clocks agree minute for minute',
    partedTitle: (utc, diff) => `Clocks part at ${utc.slice(0, 16).replace('T', ' ')} UTC (${diff})`,
    singleSideTitle: (party) => `Only the ${party} reading is entered; waiting for the other side`,
    eventsOnlyTitle: (count) => `${count} recorded timeline events, no laytime case entered`,
    integrityLimit:
      'Integrity limit: The seal proves only that not a single byte of this record changed after sealing. It does not prove that any AIS feed, weather model, Statement of Facts or manual entry was truthful or accurate at the source.',
    legalLimit:
      'Legal limit: This calculation is deterministic arithmetic from each party’s stated contract reading. It is not legal advice, an official state/public notary act or an arbitral award.',
    confidentialityLimit:
      'Confidentiality: Statements of Facts and charter parties are strictly confidential to your company, never logged and never sent to an AI model without explicit consent.',
    splitHeading: 'Two-sided laytime split timeline',
    splitNote: 'One single line runs while both clocks agree. At the exact minute of disagreement the line parts, and the single gold gap shows the accumulated difference.',
    unifiedLegend: 'Unified clock (both sides agree)',
    ownerLegend: 'Owner clock',
    chartererLegend: 'Charterer clock',
    gapLegend: 'Disagreement gap',
    noDataGapLabel: 'No recorded data (never guessed)',
    inspectScrubLabel: 'Minute inspector',
    partAtLabel: 'First minute of disagreement',
    clocksNeverPart: 'Owner and charterer clocks did not part at any minute.',
    termsDifferNote: (terms) => `Clocks ran identically, while these contract terms were read differently: ${terms}`,
    exportHeading: 'Export and independent check',
    exportNote: 'Canonical JSON preserves the exact sealed bytes; the PDF prints the integrity and legal limit statement on page 1.',
    exportPdfBtn: 'Export PDF',
    exportJsonBtn: 'Export canonical JSON',
    openVerifyLink: 'Open accountless browser-local seal verification page',
    companySealsHeading: 'Company sealed records',
    companySealsSignIn: 'Sign into a company account to list or create company seals. Local verification and record drafting work without an account.',
    companySealsEmpty: 'No sealed port-call records stored for this company yet.',
    loadSealBtn: 'Load and verify',
    localFileHeading: 'Open local record or sealed file',
    localFileNote: 'The selected file stays in this browser and is never uploaded.',
    chooseFileBtn: 'Choose JSON file',
    builderHeading: 'Prepare two-sided port-call record',
    builderNote: 'No field carries a hidden default. Any unread charter term comes back as an explicit question.',
    vesselNameLabel: 'Vessel name',
    vesselImoLabel: 'IMO number (7 digits, optional)',
    vesselMmsiLabel: 'MMSI (9 digits, optional)',
    portNameLabel: 'Port name',
    portUnlocodeLabel: 'UN/LOCODE (optional)',
    portTimeZoneLabel: 'Port time zone (IANA)',
    operationLabel: 'Operation',
    loadingOp: 'Loading',
    dischargingOp: 'Discharging',
    currencyLabel: 'Currency',
    norUtcLabel: 'NOR tendered (UTC, YYYY-MM-DDTHH:MM)',
    completedUtcLabel: 'Completed (UTC, YYYY-MM-DDTHH:MM)',
    cargoTonnesLabel: 'Cargo quantity (tonnes)',
    allowanceHoursLabel: 'Allowed laytime (hours)',
    turnTimeHoursLabel: 'Turn time before counting (hours)',
    ownerDemurrageDayLabel: 'Owner demurrage per day (whole currency)',
    chartererDemurrageDayLabel: 'Charterer demurrage per day (whole currency)',
    despatchDayLabel: 'Despatch per day (0 = none)',
    clauseNumberLabel: 'Cited clause number',
    clauseTextLabel: 'Clause text (company-confidential)',
    interruptionKindLabel: 'Interruption kind (optional)',
    interruptionFromUtcLabel: 'Interruption from (UTC, YYYY-MM-DDTHH:MM)',
    interruptionToUtcLabel: 'Interruption to (UTC, YYYY-MM-DDTHH:MM)',
    ownerStopsLaytimeLabel: 'Owner reading: interruption stops laytime',
    chartererStopsLaytimeLabel: 'Charterer reading: interruption stops laytime',
    addNoDataGapLabel: 'Include unrecorded data gap (no_data)',
    gapFromUtcLabel: 'Data gap from (UTC, YYYY-MM-DDTHH:MM)',
    gapToUtcLabel: 'Data gap to (UTC, YYYY-MM-DDTHH:MM)',
    buildRecordBtn: 'Calculate and draw split timeline',
    clearDraftBtn: 'Clear draft',
    openQuestionsHeading: 'Open questions required before sealing',
    sealHeading: 'Seal for company (Ed25519)',
    sealConfirmCheckbox: (sha) => `I confirm that the record I reviewed has SHA-256 ${sha} and authorise sealing it for the company.`,
    sealSubmitBtn: 'Seal record',
    sealedBadge: (keyId, atUtc) => `Sealed · Key ${keyId} · ${atUtc}`,
    unknown: 'unknown',
    companyLabel: 'Company',
    sealedUtcLabel: 'Sealed at (UTC)',
    sha256ShortLabel: 'SHA-256',
    sha256JcsLabel: 'SHA-256 (RFC 8785)',
    ed25519KeyIdLabel: 'Ed25519 Key ID',
    laytimeRecheckLabel: 'Laytime recheck',
    utcPlaceholder: '2026-03-02T05:00',
    utcAxisLabel: (shortUtc) => `${shortUtc} UTC`,
    utcAndPortLine: (utc, portWall, offset) => `${utc} UTC · ${portWall} (${offset})`,
    fileSizeLine: (name, byteLength) => `${name} (${byteLength} bytes)`,
    clockChangePrompt: (at) => `Port clocks change at ${at}. Choose the offset to run this calculation on:`,
    interruptionKinds: {
      weather: 'Weather',
      shifting: 'Shifting',
      strike: 'Strike',
      breakdown_owner: 'Owner breakdown',
      breakdown_charterer: 'Charterer breakdown',
      port_closure: 'Port closure',
      other: 'Other interruption',
    },
    keyTableCols: ['Key ID', 'Ed25519 Public Key', 'Valid From (UTC)', 'Valid Until (UTC)'],
    keyStatusActive: 'active',
    keyStatusCompromised: 'COMPROMISED',
    ownerLabel: 'Owner',
    chartererLabel: 'Charterer',
    clockLabels: {
      off: 'Stopped',
      laytime: 'Laytime counting',
      demurrage: 'Demurrage counting',
    },
    verifyPage: {
      titleIdle: 'Verify a sealed file on your device',
      titleValid: (vessel, port) => `Seal valid: ${vessel} · ${port}`,
      titleBroken: 'Seal check failed — file was altered or is invalid',
      leadLocalOnly: 'Your file is never uploaded to any server. RFC 8785 canonical byte checking, SHA-256 and Ed25519 verification run 100% locally in this browser.',
      dropHint: 'Drop a sealed .json file here or pick one from your device.',
      selectSealedJson: 'Choose sealed JSON file',
      validHeading: 'Cryptographic seal verified',
      brokenHeading: 'Seal broken or invalid',
      cannotCheckHeading: 'This browser cannot run Ed25519 verification',
      calculationReproduced: 'Two-sided laytime arithmetic reproduced identically from the record’s inputs.',
      calculationDiffers: 'Warning: The seal is intact, but the stored amounts differ from re-running the inputs today.',
      calculationNone: 'No laytime calculation in this record (timeline events only).',
      historicalKeyNote: (untilUtc) => `Rotated historical key (valid until ${untilUtc}; seal was made inside its valid window).`,
      activeKeyNote: 'Active published notary signing key.',
      keysHeading: 'Published notary public keys',
      keysNote: (source) =>
        source === 'live'
          ? 'Public key list verified from the published key endpoint (zero file data sent).'
          : 'Using bundled offline public key list (no network connection required).',
      reasons: {
        NOT_A_SEALED_FILE: 'File is not a valid CAELUS sealed notary JSON file or has invalid UTF-8 bytes.',
        BYTES_CHANGED: 'File bytes differ from RFC 8785 canonical JSON (at least one byte or whitespace character changed).',
        RECORD_CHANGED: 'Record SHA-256 hash does not match the hash recorded inside the seal.',
        SIGNATURE_WRONG: 'Ed25519 signature failed verification against the key, timestamp and record hash.',
        KEY_NOT_PUBLISHED: 'Signing key ID is not in the published CAELUS notary key list.',
        KEY_COMPROMISED: 'Signing key is marked compromised; none of its seals is trusted.',
        KEY_NOT_VALID_THEN: 'Seal timestamp falls outside the signing key’s valid time window.',
        ED25519_NOT_SUPPORTED: 'Browser Web Crypto does not support Ed25519.',
      },
    },
  },
  el: {
    eyebrow: 'Ναυτικός Συμβολαιογράφος · Διμερείς Σταλίες και Σφραγίδα',
    verifyEyebrow: 'Ναυτικός Συμβολαιογράφος · Τοπικός Έλεγχος Σφραγίδας χωρίς Λογαριασμό',
    emptyTitle: 'Ανοίξτε ή συντάξτε αρχείο προσέγγισης λιμένα',
    emptyLead: 'Όσο συμφωνούν τα ρολόγια πλοιοκτήτη και ναυλωτή τρέχει μία ενιαία γραμμή· στο ακριβές λεπτό διαφωνίας χωρίζεται.',
    agreedTitle: 'Τα ρολόγια πλοιοκτήτη και ναυλωτή συμφωνούν λεπτό προς λεπτό',
    partedTitle: (utc, diff) => `Τα ρολόγια χωρίζουν στις ${utc.slice(0, 16).replace('T', ' ')} UTC (${diff})`,
    singleSideTitle: (party) => `Καταχωρίστηκε μόνο η ανάγνωση ${party}· αναμένεται η άλλη πλευρά`,
    eventsOnlyTitle: (count) => `${count} καταγεγραμμένα συμβάντα χρονολογίου χωρίς υπολογισμό σταλιών`,
    integrityLimit:
      'Όριο ακεραιότητας: Η σφραγίδα αποδεικνύει μόνο ότι κανένα byte δεν άλλαξε μετά τη σφράγιση· δεν αποδεικνύει την ακρίβεια της αρχικής πηγής AIS, καιρού ή SOF.',
    legalLimit:
      'Νομικό όριο: Ο υπολογισμός αποτελεί ντετερμινιστική αριθμητική από τις δηλωμένες αναγνώσεις· δεν είναι νομική συμβουλή ή διαιτητική απόφαση.',
    confidentialityLimit:
      'Εμπιστευτικότητα: Τα έγγραφα SOF και ναυλοσύμφωνα είναι αυστηρά εμπιστευτικά και δεν αποστέλλονται σε μοντέλα ΤΝ χωρίς συναίνεση.',
    splitHeading: 'Διαιρούμενο χρονολόγιο σταλιών',
    splitNote: 'Μία ενιαία γραμμή όσο συμφωνούν τα ρολόγια. Στο λεπτό διαφωνίας η γραμμή χωρίζεται και η μοναδική χρυσή επιφάνεια δείχνει τη διαφορά.',
    unifiedLegend: 'Ενιαίο ρολόι (πλήρης συμφωνία)',
    ownerLegend: 'Ρολόι πλοιοκτήτη',
    chartererLegend: 'Ρολόι ναυλωτή',
    gapLegend: 'Κενό διαφωνίας',
    noDataGapLabel: 'Χωρίς καταγεγραμμένα δεδομένα',
    inspectScrubLabel: 'Επιθεώρηση λεπτού',
    partAtLabel: 'Πρώτο λεπτό διαφωνίας',
    clocksNeverPart: 'Τα ρολόγια δεν χώρισαν σε κανένα λεπτό.',
    termsDifferNote: (terms) => `Τα ρολόγια συμβάδισαν αλλά διαφέρουν οι όροι: ${terms}`,
    exportHeading: 'Εξαγωγή και ανεξάρτητος έλεγχος',
    exportNote: 'Το κανονικό JSON διατηρεί τα ακριβή bytes της σφραγίδας· το PDF περιλαμβάνει τις δηλώσεις ορίων.',
    exportPdfBtn: 'Εξαγωγή PDF',
    exportJsonBtn: 'Εξαγωγή κανονικού JSON',
    openVerifyLink: 'Άνοιγμα σελίδας τοπικού ελέγχου σφραγίδας χωρίς λογαριασμό',
    companySealsHeading: 'Σφραγισμένα αρχεία εταιρείας',
    companySealsSignIn: 'Συνδεθείτε σε εταιρικό λογαριασμό για προβολή ή δημιουργία εταιρικών σφραγίδων.',
    companySealsEmpty: 'Δεν υπάρχουν ακόμη σφραγισμένα αρχεία για αυτή την εταιρεία.',
    loadSealBtn: 'Άνοιγμα και έλεγχος',
    localFileHeading: 'Άνοιγμα τοπικού αρχείου JSON',
    localFileNote: 'Το αρχείο παραμένει στη συσκευή σας και δεν μεταφορτώνεται ποτέ.',
    chooseFileBtn: 'Επιλογή αρχείου JSON',
    builderHeading: 'Σύνταξη διμερούς αρχείου προσέγγισης',
    builderNote: 'Κανένα πεδίο δεν έχει κρυφή προεπιλογή.',
    vesselNameLabel: 'Όνομα πλοίου',
    vesselImoLabel: 'Αριθμός IMO (7 ψηφία, προαιρετικό)',
    vesselMmsiLabel: 'MMSI (9 ψηφία, προαιρετικό)',
    portNameLabel: 'Όνομα λιμένα',
    portUnlocodeLabel: 'UN/LOCODE (προαιρετικό)',
    portTimeZoneLabel: 'Ζώνη ώρας λιμένα (IANA)',
    operationLabel: 'Εργασία',
    loadingOp: 'Φόρτωση',
    dischargingOp: 'Εκφόρτωση',
    currencyLabel: 'Νόμισμα',
    norUtcLabel: 'Επίδοση NOR (UTC, YYYY-MM-DDTHH:MM)',
    completedUtcLabel: 'Ολοκλήρωση (UTC, YYYY-MM-DDTHH:MM)',
    cargoTonnesLabel: 'Ποσότητα φορτίου (τόνοι)',
    allowanceHoursLabel: 'Επιτρεπόμενες σταλίες (ώρες)',
    turnTimeHoursLabel: 'Χρόνος αναμονής πριν την έναρξη (ώρες)',
    ownerDemurrageDayLabel: 'Ημερήσια υπερημερία πλοιοκτήτη',
    chartererDemurrageDayLabel: 'Ημερήσια υπερημερία ναυλωτή',
    despatchDayLabel: 'Ημερήσια επίσπευση (0 = καμία)',
    clauseNumberLabel: 'Αριθμός ρήτρας',
    clauseTextLabel: 'Κείμενο ρήτρας (εμπιστευτικό)',
    interruptionKindLabel: 'Είδος διακοπής (προαιρετικό)',
    interruptionFromUtcLabel: 'Έναρξη διακοπής (UTC, YYYY-MM-DDTHH:MM)',
    interruptionToUtcLabel: 'Λήξη διακοπής (UTC, YYYY-MM-DDTHH:MM)',
    ownerStopsLaytimeLabel: 'Πλοιοκτήτης: η διακοπή σταματά τις σταλίες',
    chartererStopsLaytimeLabel: 'Ναυλωτής: η διακοπή σταματά τις σταλίες',
    addNoDataGapLabel: 'Προσθήκη κενού δεδομένων (no_data)',
    gapFromUtcLabel: 'Έναρξη κενού (UTC, YYYY-MM-DDTHH:MM)',
    gapToUtcLabel: 'Λήξη κενού (UTC, YYYY-MM-DDTHH:MM)',
    buildRecordBtn: 'Υπολογισμός και σχεδίαση χρονολογίου',
    clearDraftBtn: 'Καθαρισμός',
    openQuestionsHeading: 'Ανοιχτά ερωτήματα πριν τη σφράγιση',
    sealHeading: 'Σφράγιση για την εταιρεία (Ed25519)',
    sealConfirmCheckbox: (sha) => `Επιβεβαιώνω το SHA-256 ${sha} και εγκρίνω τη σφράγισή του.`,
    sealSubmitBtn: 'Σφράγιση αρχείου',
    sealedBadge: (keyId, atUtc) => `Σφραγίστηκε · Κλειδί ${keyId} · ${atUtc}`,
    unknown: 'άγνωστο',
    companyLabel: 'Εταιρεία',
    sealedUtcLabel: 'Ώρα σφράγισης (UTC)',
    sha256ShortLabel: 'SHA-256',
    sha256JcsLabel: 'SHA-256 (RFC 8785)',
    ed25519KeyIdLabel: 'Αναγνωριστικό κλειδιού Ed25519',
    laytimeRecheckLabel: 'Επανέλεγχος σταλιών',
    utcPlaceholder: '2026-03-02T05:00',
    utcAxisLabel: (shortUtc) => `${shortUtc} UTC`,
    utcAndPortLine: (utc, portWall, offset) => `${utc} UTC · ${portWall} (${offset})`,
    fileSizeLine: (name, byteLength) => `${name} (${byteLength} bytes)`,
    clockChangePrompt: (at) => `Η ώρα λιμένα αλλάζει στις ${at}. Επιλέξτε τη διαφορά ώρας υπολογισμού:`,
    interruptionKinds: {
      weather: 'Καιρός',
      shifting: 'Μεθόρμιση',
      strike: 'Απεργία',
      breakdown_owner: 'Βλάβη πλοιοκτήτη',
      breakdown_charterer: 'Βλάβη ναυλωτή',
      port_closure: 'Κλείσιμο λιμένα',
      other: 'Άλλη διακοπή',
    },
    keyTableCols: ['Κλειδί', 'Δημόσιο Κλειδί Ed25519', 'Ισχύς από (UTC)', 'Ισχύς έως (UTC)'],
    keyStatusActive: 'ενεργό',
    keyStatusCompromised: 'ΑΝΑΚΛΗΘΗΚΕ',
    ownerLabel: 'Πλοιοκτήτης',
    chartererLabel: 'Ναυλωτής',
    clockLabels: {
      off: 'Σταματημένο',
      laytime: 'Σταλίες μετρούν',
      demurrage: 'Υπερημερία μετρά',
    },
    verifyPage: {
      titleIdle: 'Επαληθεύστε σφραγισμένο αρχείο τοπικά',
      titleValid: (vessel, port) => `Έγκυρη σφραγίδα: ${vessel} · ${port}`,
      titleBroken: 'Αποτυχία ελέγχου σφραγίδας — το αρχείο αλλοιώθηκε ή είναι άκυρο',
      leadLocalOnly: 'Το αρχείο δεν αποστέλλεται ποτέ σε κανέναν διακομιστή. Ο έλεγχος RFC 8785, SHA-256 και Ed25519 εκτελείται 100% τοπικά στον περιηγητή.',
      dropHint: 'Αποθέστε σφραγισμένο αρχείο .json εδώ ή επιλέξτε από τη συσκευή σας.',
      selectSealedJson: 'Επιλογή σφραγισμένου JSON',
      validHeading: 'Η κρυπτογραφική σφραγίδα επαληθεύτηκε',
      brokenHeading: 'Η σφραγίδα είναι κατεστραμμένη ή άκυρη',
      cannotCheckHeading: 'Ο περιηγητής δεν υποστηρίζει Ed25519',
      calculationReproduced: 'Ο υπολογισμός σταλιών επαληθεύτηκε επακριβώς από τα δεδομένα εισόδου.',
      calculationDiffers: 'Προειδοποίηση: Η σφραγίδα είναι έγκυρη αλλά τα ποσά διαφέρουν από τον επανυπολογισμό.',
      calculationNone: 'Δεν υπάρχει υπολογισμός σταλιών στο αρχείο.',
      historicalKeyNote: (untilUtc) => `Παλαιότερο κλειδί σε ισχύ έως ${untilUtc} (έγκυρο κατά τον χρόνο σφράγισης).`,
      activeKeyNote: 'Ενεργό δημοσιευμένο κλειδί.',
      keysHeading: 'Δημοσιευμένα δημόσια κλειδιά',
      keysNote: (source) =>
        source === 'live'
          ? 'Η λίστα δημόσιων κλειδιών ελέγχθηκε χωρίς αποστολή αρχείου.'
          : 'Χρήση ενσωματωμένης λίστας κλειδιών εκτός σύνδεσης.',
      reasons: {
        NOT_A_SEALED_FILE: 'Το αρχείο δεν είναι έγκυρο σφραγισμένο JSON του CAELUS.',
        BYTES_CHANGED: 'Τα bytes του αρχείου διαφέρουν από το κανονικό JSON RFC 8785 (έστω και κατά 1 byte).',
        RECORD_CHANGED: 'Το SHA-256 του αρχείου δεν ταιριάζει με τη σφραγίδα.',
        SIGNATURE_WRONG: 'Η υπογραφή Ed25519 δεν επαληθεύεται.',
        KEY_NOT_PUBLISHED: 'Το κλειδί υπογραφής δεν περιλαμβάνεται στα δημοσιευμένα κλειδιά.',
        KEY_COMPROMISED: 'Το κλειδί έχει ανακληθεί λόγω παραβίασης.',
        KEY_NOT_VALID_THEN: 'Η χρονική σήμανση βρίσκεται εκτός της περιόδου ισχύος του κλειδιού.',
        ED25519_NOT_SUPPORTED: 'Το Web Crypto δεν υποστηρίζει Ed25519.',
      },
    },
  },
  fr: {
    eyebrow: 'Notaire d’escale · Staries bilatérales et sceau',
    verifyEyebrow: 'Notaire d’escale · Vérification locale sans compte',
    emptyTitle: 'Ouvrez ou préparez un dossier d’escale',
    emptyLead: 'Tant que les horloges armateur et affréteur concordent, une ligne unique avance ; à la minute exacte du désaccord, elle se sépare.',
    agreedTitle: 'Les horloges armateur et affréteur concordent minute par minute',
    partedTitle: (utc, diff) => `Les horloges divergent le ${utc.slice(0, 16).replace('T', ' ')} UTC (${diff})`,
    singleSideTitle: (party) => `Seule la lecture ${party} est saisie ; en attente de l’autre partie`,
    eventsOnlyTitle: (count) => `${count} événements chronologiques enregistrés, sans calcul de staries`,
    integrityLimit:
      'Limite d’intégrité : Le sceau prouve uniquement qu’aucun octet n’a changé après le scellement ; il ne prouve pas l’exactitude initiale d’un flux AIS, modèle météo ou SOF.',
    legalLimit:
      'Limite juridique : Ce calcul est une arithmétique déterministe issue des lectures déclarées ; ce n’est ni un avis juridique, ni un acte notarié public, ni une sentence arbitrale.',
    confidentialityLimit:
      'Confidentialité : Les SOF et chartes-parties sont strictement confidentiels à votre entreprise et ne sont jamais envoyés à un modèle d’IA sans accord.',
    splitHeading: 'Chronologie bilatérale scindée des staries',
    splitNote: 'Une seule ligne tant que les deux horloges concordent. À la minute du désaccord la ligne se divise et l’unique zone dorée montre l’écart cumulé.',
    unifiedLegend: 'Horloge unifiée (accord complet)',
    ownerLegend: 'Horloge armateur',
    chartererLegend: 'Horloge affréteur',
    gapLegend: 'Écart de désaccord',
    noDataGapLabel: 'Aucune donnée enregistrée (aucune supposition)',
    inspectScrubLabel: 'Inspecteur minute par minute',
    partAtLabel: 'Première minute de divergence',
    clocksNeverPart: 'Les horloges armateur et affréteur n’ont divergé à aucune minute.',
    termsDifferNote: (terms) => `Les horloges concordent mais ces clauses ont été lues différemment : ${terms}`,
    exportHeading: 'Exportation et vérification indépendante',
    exportNote: 'Le JSON canonique préserve les octets exacts du sceau ; le PDF imprime les limites juridiques dès la première page.',
    exportPdfBtn: 'Exporter en PDF',
    exportJsonBtn: 'Exporter le JSON canonique',
    openVerifyLink: 'Ouvrir la page de vérification locale sans compte',
    companySealsHeading: 'Dossiers scellés de l’entreprise',
    companySealsSignIn: 'Connectez-vous à un compte entreprise pour consulter ou créer des sceaux d’entreprise.',
    companySealsEmpty: 'Aucun dossier d’escale scellé pour cette entreprise.',
    loadSealBtn: 'Ouvrir et vérifier',
    localFileHeading: 'Ouvrir un dossier ou fichier scellé local',
    localFileNote: 'Le fichier sélectionné reste dans ce navigateur et n’est jamais téléversé.',
    chooseFileBtn: 'Choisir un fichier JSON',
    builderHeading: 'Préparer un dossier d’escale bilatéral',
    builderNote: 'Aucun champ n’a de valeur implicite cachée.',
    vesselNameLabel: 'Nom du navire',
    vesselImoLabel: 'Numéro IMO (7 chiffres, facultatif)',
    vesselMmsiLabel: 'MMSI (9 chiffres, facultatif)',
    portNameLabel: 'Nom du port',
    portUnlocodeLabel: 'UN/LOCODE (facultatif)',
    portTimeZoneLabel: 'Fuseau horaire du port (IANA)',
    operationLabel: 'Opération',
    loadingOp: 'Chargement',
    dischargingOp: 'Déchargement',
    currencyLabel: 'Devise',
    norUtcLabel: 'Remise NOR (UTC, YYYY-MM-DDTHH:MM)',
    completedUtcLabel: 'Fin des opérations (UTC, YYYY-MM-DDTHH:MM)',
    cargoTonnesLabel: 'Quantité de cargaison (tonnes)',
    allowanceHoursLabel: 'Staries allouées (heures)',
    turnTimeHoursLabel: 'Délai de préavis avant décompte (heures)',
    ownerDemurrageDayLabel: 'Surestaries armateur par jour',
    chartererDemurrageDayLabel: 'Surestaries affréteur par jour',
    despatchDayLabel: 'Despatch par jour (0 = aucun)',
    clauseNumberLabel: 'Numéro de clause invoquée',
    clauseTextLabel: 'Texte de la clause (confidentiel)',
    interruptionKindLabel: 'Type d’interruption (facultatif)',
    interruptionFromUtcLabel: 'Début interruption (UTC, YYYY-MM-DDTHH:MM)',
    interruptionToUtcLabel: 'Fin interruption (UTC, YYYY-MM-DDTHH:MM)',
    ownerStopsLaytimeLabel: 'Armateur : l’interruption suspend les staries',
    chartererStopsLaytimeLabel: 'Affréteur : l’interruption suspend les staries',
    addNoDataGapLabel: 'Inclure une lacune de données (no_data)',
    gapFromUtcLabel: 'Début lacune (UTC, YYYY-MM-DDTHH:MM)',
    gapToUtcLabel: 'Fin lacune (UTC, YYYY-MM-DDTHH:MM)',
    buildRecordBtn: 'Calculer et tracer la chronologie',
    clearDraftBtn: 'Effacer le brouillon',
    openQuestionsHeading: 'Questions ouvertes avant scellement',
    sealHeading: 'Sceller au nom de l’entreprise (Ed25519)',
    sealConfirmCheckbox: (sha) => `Je confirme que le dossier vérifié a l’empreinte SHA-256 ${sha} et j’autorise son scellement.`,
    sealSubmitBtn: 'Sceller le dossier',
    sealedBadge: (keyId, atUtc) => `Scellé · Clé ${keyId} · ${atUtc}`,
    unknown: 'inconnu',
    companyLabel: 'Entreprise',
    sealedUtcLabel: 'Scellé le (UTC)',
    sha256ShortLabel: 'SHA-256',
    sha256JcsLabel: 'SHA-256 (RFC 8785)',
    ed25519KeyIdLabel: 'Identifiant de clé Ed25519',
    laytimeRecheckLabel: 'Revérification des staries',
    utcPlaceholder: '2026-03-02T05:00',
    utcAxisLabel: (shortUtc) => `${shortUtc} UTC`,
    utcAndPortLine: (utc, portWall, offset) => `${utc} UTC · ${portWall} (${offset})`,
    fileSizeLine: (name, byteLength) => `${name} (${byteLength} octets)`,
    clockChangePrompt: (at) => `L’heure du port change à ${at}. Choisissez le décalage horaire du calcul :`,
    interruptionKinds: {
      weather: 'Intempéries',
      shifting: 'Déhalage',
      strike: 'Grève',
      breakdown_owner: 'Panne armateur',
      breakdown_charterer: 'Panne affréteur',
      port_closure: 'Fermeture du port',
      other: 'Autre interruption',
    },
    keyTableCols: ['Identifiant', 'Clé publique Ed25519', 'Valide dès (UTC)', 'Valide jusqu’à (UTC)'],
    keyStatusActive: 'active',
    keyStatusCompromised: 'RÉVOQUÉE',
    ownerLabel: 'Armateur',
    chartererLabel: 'Affréteur',
    clockLabels: {
      off: 'Arrêtée',
      laytime: 'Staries en cours',
      demurrage: 'Surestaries en cours',
    },
    verifyPage: {
      titleIdle: 'Vérifiez un fichier scellé sur votre appareil',
      titleValid: (vessel, port) => `Sceau valide : ${vessel} · ${port}`,
      titleBroken: 'Échec de vérification — fichier modifié ou invalide',
      leadLocalOnly: 'Votre fichier n’est jamais envoyé à un serveur. La vérification RFC 8785, SHA-256 et Ed25519 s’exécute 100 % localement dans ce navigateur.',
      dropHint: 'Déposez un fichier .json scellé ici ou sélectionnez-le sur votre appareil.',
      selectSealedJson: 'Choisir un fichier JSON scellé',
      validHeading: 'Sceau cryptographique vérifié',
      brokenHeading: 'Sceau brisé ou invalide',
      cannotCheckHeading: 'Ce navigateur ne prend pas en charge Ed25519',
      calculationReproduced: 'L’arithmétique bilatérale des staries est reproduite à l’identique depuis les entrées.',
      calculationDiffers: 'Avertissement : Le sceau est intact mais les montants enregistrés diffèrent du recalcul.',
      calculationNone: 'Aucun calcul de staries dans ce dossier (événements uniquement).',
      historicalKeyNote: (untilUtc) => `Clé historique remplacée (valide jusqu’au ${untilUtc} ; sceau apposé pendant sa validité).`,
      activeKeyNote: 'Clé publique notariale active.',
      keysHeading: 'Clés publiques notariales publiées',
      keysNote: (source) =>
        source === 'live'
          ? 'Liste des clés publiques vérifiée sans envoi de fichier.'
          : 'Utilisation de la liste hors ligne intégrée des clés publiques.',
      reasons: {
        NOT_A_SEALED_FILE: 'Le fichier n’est pas un dossier notarié scellé CAELUS valide.',
        BYTES_CHANGED: 'Les octets du fichier diffèrent du JSON canonique RFC 8785 (au moins 1 octet modifié).',
        RECORD_CHANGED: 'L’empreinte SHA-256 du dossier ne correspond pas à celle du sceau.',
        SIGNATURE_WRONG: 'La signature Ed25519 est invalide.',
        KEY_NOT_PUBLISHED: 'L’identifiant de clé n’est pas dans la liste des clés publiées CAELUS.',
        KEY_COMPROMISED: 'Cette clé a été révoquée pour compromission ; aucun de ses sceaux n’est accepté.',
        KEY_NOT_VALID_THEN: 'L’horodatage du sceau est hors de la période de validité de la clé.',
        ED25519_NOT_SUPPORTED: 'Web Crypto ne prend pas en charge Ed25519.',
      },
    },
  },
};
