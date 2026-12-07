/**
 * Tek Tıkla Çok Dilli Yazışma Çevirmeni & Aksiyon Çıkarıcı
 * İngilizce (EN), Yunanca (EL) veya Fransızca (FR) gelen liman/acente/klas e-postalarını
 * %100 çevrimdışı analiz eder:
 *   1) Türkçe Yönetici Özeti
 *   2) Kritik Hukuki ve Operasyonel Aksiyon Maddeleri
 *   3) Aynı Dilde Diplomatik Yanıt Taslağı
 */

export type CorrespondenceLang = 'en' | 'el' | 'fr';

export interface CorrespondenceActionItem {
  id: string;
  priority: 'Kritik' | 'Yüksek' | 'Normal';
  category: 'Hukuki / Sözleşme' | 'Liman & Gümrük' | 'Klas & Emniyet' | 'Finans / Tarife';
  deadlineTr: string;
  actionTr: string;
  ownerRoleTr: string;
}

export interface TranslatedCorrespondenceResult {
  id: string;
  sourceFilename: string;
  detectedLanguage: CorrespondenceLang;
  detectedLanguageLabelTr: string;
  senderRoleTr: string;
  subjectLine: string;
  turkishExecutiveSummary: string;
  extractedDeadlines: string[];
  extractedAmounts: string[];
  actionItems: CorrespondenceActionItem[];
  diplomaticReplyLang: CorrespondenceLang;
  diplomaticReplySubject: string;
  diplomaticReplyBody: string;
  analyzedAtIso: string;
}

export interface SampleMaritimeEmail {
  id: string;
  labelTr: string;
  lang: CorrespondenceLang;
  filename: string;
  rawContent: string;
}

export const SAMPLE_MARITIME_EMAILS: readonly SampleMaritimeEmail[] = [
  {
    id: 'sample-el-samos',
    labelTr: 'Yunanca • Samos Liman Başkanlığı (EL)',
    lang: 'el',
    filename: 'samos_port_authority_berth_notice.eml',
    rawContent:
      'From: portmaster@samos-port.gr\n' +
      'Subject: Επείγουσα Ειδοποίηση Θέσης Πρυμνοδέτησης & Ηλεκτρονικού Καταλόγου Επιβατών (Βαθύ Σάμου)\n\n' +
      'Αξιότιμοι κύριοι,\n' +
      'Σας ενημερώνουμε ότι από την 15η Ιουνίου 2026 η άφιξη ταχυπλόων επιβατηγών σκαφών στον λιμένα Βαθέος Σάμου απαιτεί υποβολή ηλεκτρονικού καταλόγου επιβατών (e-Manifest) 48 ώρες πριν τον κατάπλου λόγω βιομετρικού ελέγχου Schengen.\n' +
      'Η θέση πρυμνοδέτησης Νο. 3 διατίθεται για παράθυρο 40 λεπτών με τέλος ελλιμενισμού 490 EUR ανά προσέγγιση. Παρακαλούμε επιβεβαιώστε το πρόγραμμα και τα πιστοποιητικά HSC έως αύριο 17:00.\n' +
      'Με εκτίμηση,\nΛιμεναρχείο Σάμου',
  },
  {
    id: 'sample-en-class',
    labelTr: 'İngilizce • DNV / Klas Sörvey Bildirimi (EN)',
    lang: 'en',
    filename: 'dnv_hsc_annual_survey_notice.eml',
    rawContent:
      'From: survey.med@dnv.com\n' +
      'Subject: Mandatory Annual HSC Safety Certificate & Waterjet Bottom Inspection Notice\n\n' +
      'Dear Technical Superintendent,\n' +
      'Please be advised that under SOLAS Chapter X (HSC Code 2000), your high-speed catamaran requires completion of the Annual Hull Bottom & KaMeWa Waterjet Seal Inspection before 30 June 2026.\n' +
      'Failure to submit dry-dock confirmation and updated passenger liability insurance (Blue Card) within 10 business days may result in temporary suspension of the Permit to Operate. Estimated survey fee is EUR 18,500.\n' +
      'Best regards,\nDNV Maritime Survey Desk – Piraeus',
  },
  {
    id: 'sample-fr-bv',
    labelTr: 'Fransızca • Bureau Veritas / Acente Sözleşmesi (FR)',
    lang: 'fr',
    filename: 'bv_maritime_agency_compliance.eml',
    rawContent:
      'From: marine.med@bureauveritas.com\n' +
      'Subject: Notification Réglementaire — Conformité Carbone 2026 et Contrôle des Équipements de Sauvetage (MES)\n\n' +
      'Madame, Monsieur,\n' +
      'Dans le cadre du règlement européen sur les émissions maritimes 2026 et des règles de classe Bureau Veritas, nous vous prions de transmettre avant le 25 juin 2026 le certificat de combustible MGO 0.1% soufre ainsi que le rapport de révision annuelle des systèmes d’évacuation maritime (MES).\n' +
      'Un délai supplémentaire entraînera une réserve de classe et des frais d’inspection additionnels de 4 200 EUR.\n' +
      'Cordialement,\nBureau Veritas Marine & Offshore',
  },
];

export function detectCorrespondenceLanguage(text: string): CorrespondenceLang {
  // Yunanca Unicode bloğu (U+0370–U+03FF)
  if (/[\u0370-\u03ff]{3,}/.test(text)) {
    return 'el';
  }
  // Fransızca karakteristik sözcük ve aksanlar
  const frScore = (
    text.match(
      /\b(madame|monsieur|cordialement|veuillez|conformité|règlement|sécurité|navire|passagers|portuaire|avant le|délai|frais|émissions|dans le cadre|nous vous)\b/gi
    ) || []
  ).length;
  const enScore = (
    text.match(
      /\b(dear|please|regards|vessel|berth|survey|certificate|manifest|deadline|inspection|compliance|safety|port|authority|liability|fee)\b/gi
    ) || []
  ).length;
  if (frScore >= 2 && frScore >= enScore) {
    return 'fr';
  }
  return 'en';
}

function detectSenderRole(text: string): string {
  const lower = text.toLowerCase();
  if (/(dnv|bureau veritas|lloyd|rina|türk loydu|survey|class|κλάση|sörvey)/i.test(lower)) {
    return 'Uluslararası Klas Kuruluşu';
  }
  if (/(limen|λιμεναρχ|port authority|portmaster|harbour master|capitainerie|berth)/i.test(lower)) {
    return 'Liman Başkanlığı / Rıhtım Otoritesi';
  }
  if (/(p&i|insurance|blue card|liability|sigorta|assurance)/i.test(lower)) {
    return 'Sigorta / P&I Kulübü';
  }
  return 'Liman Acentesi / Ticari İş Ortağı';
}

function extractSubjectLine(raw: string): string {
  const m = raw.match(/^Subject:\s*(.+)$/im);
  if (m) return m[1].trim();
  const firstLine = raw.split(/\r?\n/).find((l) => l.trim().length > 4) || 'Denizcilik Yazışması';
  return firstLine.trim().slice(0, 96);
}

export function translateAndExtractCorrespondence(params: {
  rawText: string;
  filename?: string;
  activeVesselLabel?: string;
  activeCorridorLabel?: string;
}): TranslatedCorrespondenceResult {
  const text = params.rawText.trim();
  const lower = text.toLowerCase();
  const lang = detectCorrespondenceLanguage(text);
  const senderRoleTr = detectSenderRole(text);
  const subjectLine = extractSubjectLine(text);

  const langLabels: Record<CorrespondenceLang, string> = {
    en: 'İngilizce (EN)',
    el: 'Yunanca (EL)',
    fr: 'Fransızca (FR)',
  };

  // Tarih / Son gün yakalama
  const deadlineMatches =
    text.match(
      /(\b\d{1,2}\s+(?:June|July|May|August|September|October|juin|juillet|mai|Ιουνίου|Ιουλίου)\s+20\d{2}\b|\b\d{1,2}\s*business\s*days\b|\b48\s*(?:hours|ώρες|heures)\b|\b17:00\b|\b20\d{2}-\d{2}-\d{2}\b)/gi
    ) || [];
  const extractedDeadlines = Array.from(new Set(deadlineMatches.map((d) => d.trim())));

  // Tutar yakalama
  const amountMatches =
    text.match(/(?:EUR|€)\s*\d[\d\s.,]*|\d[\d\s.,]*\s*(?:EUR|€)/gi) || [];
  const extractedAmounts = Array.from(new Set(amountMatches.map((a) => a.trim())));

  // Konu bayrakları
  const hasManifestOrVisa = /(manifest|schengen|biometric|βιομετρικ|καταλόγου επιβατών|visa|customs)/i.test(lower);
  const hasBerthOrTurnaround = /(berth|θέση πρυμνοδέτησης|ελλιμενισμ|quay|window|40 λεπτ|rıhtım|portuaire)/i.test(lower);
  const hasClassOrSurvey = /(solas|hsc|survey|waterjet|dry-dock|révision|mes|sörvey|certificate|πιστοποιητικ|suspension|réserve)/i.test(lower);
  const hasFuelOrCarbon = /(ets|emission|émissions|carbon|mgo|0\.1%|soufre|sulfur|fuel)/i.test(lower);
  const hasInsurance = /(blue card|liability|p&i|insurance|sigorta)/i.test(lower);

  const summarySentences: string[] = [];
  summarySentences.push(
    `${senderRoleTr} tarafından ${langLabels[lang]} dilinde gönderilen bu resmi bildirimde (${subjectLine}), operasyonel ve hukuki uyum zorunlulukları paylaşılmaktadır.`
  );
  if (hasManifestOrVisa) {
    summarySentences.push(
      'Schengen biyometrik sınır kontrolü kapsamında seferden en az 48 saat önce elektronik yolcu manifestosu (e-Manifest) iletimi zorunlu tutulmaktadır.'
    );
  }
  if (hasBerthOrTurnaround) {
    summarySentences.push(
      'Rıhtım tahsisi, sınırlı yanaşma süresi penceresi ve liman barınma tarifesi için acil teyit istenmektedir.'
    );
  }
  if (hasClassOrSurvey) {
    summarySentences.push(
      'SOLAS Bölüm X (HSC) kapsamında yıllık karina/su jeti sörveyi veya tahliye sistemi (MES) muayene teyidi yapılmazsa işletme izninde kısıtlama/klas şerhi riski bulunmaktadır.'
    );
  }
  if (hasFuelOrCarbon) {
    summarySentences.push(
      '2026 AB denizcilik emisyon kuralları gereği %0.1 kükürtlü deniz dizeli (MGO) yakıt uygunluk sertifikasının ibrazı talep edilmektedir.'
    );
  }
  if (extractedAmounts.length > 0) {
    summarySentences.push(`Yazışmada belirtilen mali tutarlar: ${extractedAmounts.join(', ')}.`);
  }
  if (extractedDeadlines.length > 0) {
    summarySentences.push(`Kritik terminler: ${extractedDeadlines.join(' • ')}.`);
  }

  const actionItems: CorrespondenceActionItem[] = [];
  if (hasClassOrSurvey) {
    actionItems.push({
      id: 'act-class',
      priority: 'Kritik',
      category: 'Klas & Emniyet',
      deadlineTr: extractedDeadlines[0] || 'En geç 5 iş günü',
      actionTr:
        'HSC yıllık karina, su jeti sızdırmazlık ve tahliye kızağı (MES) sörvey randevusunu teyit edip sertifika dosyasını gönderin (işletme izni askı riskini önleyin).',
      ownerRoleTr: 'Teknik Müdür / Başmühendis',
    });
  }
  if (hasManifestOrVisa || hasBerthOrTurnaround) {
    actionItems.push({
      id: 'act-border',
      priority: 'Kritik',
      category: 'Liman & Gümrük',
      deadlineTr: extractedDeadlines[0] || 'Seferden 48 saat önce',
      actionTr:
        'Dijital yolcu ön manifestosunu (e-Manifest) yerel acente üzerinden 48 saat önce gönderin ve rıhtım penceresini yazılı onaylayın.',
      ownerRoleTr: 'Operasyon & Acente Koordinatörü',
    });
  }
  if (hasInsurance) {
    actionItems.push({
      id: 'act-ins',
      priority: 'Yüksek',
      category: 'Hukuki / Sözleşme',
      deadlineTr: extractedDeadlines[0] || '10 iş günü içinde',
      actionTr:
        'Atina Sözleşmesi kapsamındaki güncel Yolcu Mali Mesuliyet Mavi Kartı (P&I Blue Card) suretini Kurumsal Kasa’dan çıkarıp ekleyin.',
      ownerRoleTr: 'Hukuk & Sigorta Birimi',
    });
  }
  if (hasFuelOrCarbon) {
    actionItems.push({
      id: 'act-fuel',
      priority: 'Yüksek',
      category: 'Hukuki / Sözleşme',
      deadlineTr: extractedDeadlines[0] || 'Ay sonuna kadar',
      actionTr:
        'Son ikmal teslim fişleri (BDN) ile %0.1 düşük kükürtlü MGO yakıt sertifikasını karbon uyum dosyasına ekleyin.',
      ownerRoleTr: 'Filo Çevre & Uyum Sorumlusu',
    });
  }
  if (extractedAmounts.length > 0) {
    actionItems.push({
      id: 'act-fin',
      priority: 'Normal',
      category: 'Finans / Tarife',
      deadlineTr: 'Sefer bütçesi onayı öncesi',
      actionTr: `Bildirilen harç/sörvey tutarını (${extractedAmounts.join(', ')}) fizibilite nakit akışı ve liman gider bütçesiyle mutabık kılın.`,
      ownerRoleTr: 'Finans Direktörü',
    });
  }
  if (actionItems.length === 0) {
    actionItems.push({
      id: 'act-general',
      priority: 'Normal',
      category: 'Liman & Gümrük',
      deadlineTr: '24 saat içinde',
      actionTr: 'Yazışmayı teyit edip operasyon takvimine ve Kurumsal Karar Hafızasına işleyin.',
      ownerRoleTr: 'Operasyon Müdürü',
    });
  }

  const vesselCtx = params.activeVesselLabel?.trim() || '[Aktif Gemi Seçilmedi]';
  const corridorCtx = params.activeCorridorLabel?.trim() || '[Aktif Rota Seçilmedi]';

  let diplomaticReplySubject = '';
  let diplomaticReplyBody = '';

  if (lang === 'el') {
    diplomaticReplySubject = `ΑΠ: ${subjectLine.replace(/^(Re:|ΑΠ:)\s*/i, '')}`;
    diplomaticReplyBody =
      `Αξιότιμοι κύριοι,\n\n` +
      `Ευχαριστούμε θερμά για την έγκαιρη ενημέρωση αναφορικά με τη γραμμή ${corridorCtx} και το πλοίο ${vesselCtx}.\n\n` +
      `Επιβεβαιώνουμε την πλήρη συμμόρφωσή μας με το χρονοδιάγραμμα πρυμνοδέτησης και την ηλεκτρονική υποβολή του καταλόγου επιβατών (e-Manifest) 48 ώρες προ του κατάπλου. Τα επικαιροποιημένα πιστοποιητικά HSC και ασφαλιστικής κάλυψης θα διαβιβαστούν εντός της σημερινής ημέρας μέσω του τοπικού μας πράκτορα.\n\n` +
      `Παραμένουμε στη διάθεσή σας για κάθε πρόσθετη διευκρίνιση.\n\n` +
      `Με εκτίμηση,\nΤμήμα Ναυτιλιακών Επιχειρήσεων — CAELUS Maritime Operations`;
  } else if (lang === 'fr') {
    diplomaticReplySubject = `RE : ${subjectLine.replace(/^(Re:|RE\s*:)\s*/i, '')}`;
    diplomaticReplyBody =
      `Madame, Monsieur,\n\n` +
      `Nous accusons bonne réception de votre notification réglementaire concernant le navire ${vesselCtx} opérant sur la liaison ${corridorCtx}.\n\n` +
      `Nous vous confirmons que les certificats de combustible MGO 0,1 % soufre (BDN), le rapport de révision annuelle des dispositifs d'évacuation (MES) ainsi que le dossier complet de conformité seront transmis avant l'échéance indiquée afin d'éviter toute réserve de classe.\n\n` +
      `Nous restons à votre entière disposition pour coordonner l'inspection à quai.\n\n` +
      `Veuillez agréer, Madame, Monsieur, l'expression de nos salutations distinguées,\nDirection Technique et Conformité — CAELUS Maritime Operations`;
  } else {
    diplomaticReplySubject = `RE: ${subjectLine.replace(/^Re:\s*/i, '')}`;
    diplomaticReplyBody =
      `Dear Sir / Madam,\n\n` +
      `Thank you for your formal notice regarding ${vesselCtx} scheduled on the ${corridorCtx} corridor.\n\n` +
      `We hereby confirm full compliance with the stated deadline. Our technical and agency teams are compiling the updated HSC Safety Certificate documentation, dry-dock / waterjet inspection booking, and valid Athens Convention P&I Blue Card for submission ahead of schedule.\n\n` +
      `Kindly confirm your preferred inspection slot so we can ensure seamless port turnaround without operational disruption.\n\n` +
      `Kind regards,\nFleet Operations & Compliance Desk — CAELUS Maritime Operations`;
  }

  return {
    id: `corr-${Date.now()}`,
    sourceFilename: params.filename || 'yapıştırılan-yazışma.eml',
    detectedLanguage: lang,
    detectedLanguageLabelTr: langLabels[lang],
    senderRoleTr,
    subjectLine,
    turkishExecutiveSummary: summarySentences.join(' '),
    extractedDeadlines,
    extractedAmounts,
    actionItems,
    diplomaticReplyLang: lang,
    diplomaticReplySubject,
    diplomaticReplyBody,
    analyzedAtIso: new Date().toISOString(),
  };
}
