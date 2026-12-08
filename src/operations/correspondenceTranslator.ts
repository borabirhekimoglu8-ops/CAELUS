/**
 * Tek Tıkla Çok Dilli Yazışma Çevirmeni & Aksiyon Çıkarıcı
 * İngilizce (EN), Yunanca (EL) veya Fransızca (FR) gelen liman/acente/klas e-postalarını:
 *   - Yerel CARBON daemon (`POST /api/v1/assistant/correspondence`),
 *   - Yerel SLM (`Ollama` / `llama.cpp`) veya web'de Cloudflare Edge (`POST /api/slm-translate`),
 *   - Harici SLM / daemon yokken %100 çevrimdışı 4 dilli denizcilik terim sözlüğü
 * ile analiz eder:
 *   1) Yapısal Türkçe Yönetici Özeti
 *   2) Çıkarılan Son Tarihler, Mali Tutarlar ve Kritik Hukuki/Operasyonel Aksiyonlar
 *   3) Aynı Dilde Diplomatik Yanıt Taslağı
 */

import { expandMaritimeSynonyms, tokenizeMaritimeText } from '../ai/localBrowserFallback';
import { CAELUS_DAEMON_ORIGIN, resolveDaemonAuthHeaders } from '../core/daemonBridgeClient';
import { carbonDaemonStore } from '../modules/carbonDaemonStore';
import { sha256HexSync } from '../core/provenance';
import { pickLocaleText } from '../i18n/activeLocale';

export type CorrespondenceLang = 'en' | 'el' | 'fr';

export type CorrespondenceEngineUsed =
  | 'carbon_daemon'
  | 'local_slm_ollama'
  | 'local_slm_llamacpp'
  | 'cloudflare_edge'
  | 'deterministic_glossary';

export interface CorrespondenceActionItem {
  id: string;
  priority: 'Critical' | 'High' | 'Normal' | 'Kritik' | 'Yüksek';
  category:
    | 'Legal / Contract'
    | 'Port & Customs'
    | 'Class & Safety'
    | 'Finance / Tariff'
    | 'Hukuki / Sözleşme'
    | 'Liman & Gümrük'
    | 'Klas & Emniyet'
    | 'Finans / Tarife';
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
  matchedMaritimeTerms?: string[];
  actionItems: CorrespondenceActionItem[];
  diplomaticReplyLang: CorrespondenceLang;
  diplomaticReplySubject: string;
  diplomaticReplyBody: string;
  engineUsed?: CorrespondenceEngineUsed;
  analyzedAtIso: string;
}

export interface SampleMaritimeEmail {
  id: string;
  labelTr: string;
  lang: CorrespondenceLang;
  filename: string;
  rawContent: string;
}

const RAW_SAMPLE_MARITIME_EMAILS: ReadonlyArray<{
  id: string;
  label: { tr: string; en: string };
  lang: CorrespondenceLang;
  filename: string;
  rawContent: string;
}> = [
  {
    id: 'sample-el-samos',
    label: {
      tr: 'Yunanca • Samos Liman Başkanlığı (EL)',
      en: 'Greek • Samos Port Authority (EL)',
    },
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
    label: {
      tr: 'İngilizce • DNV / Klas Sörvey Bildirimi (EN)',
      en: 'English • DNV / Class Survey Notice (EN)',
    },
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
    label: {
      tr: 'Fransızca • Bureau Veritas / Acente Sözleşmesi (FR)',
      en: 'French • Bureau Veritas / Agency Compliance Notice (FR)',
    },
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

export const SAMPLE_MARITIME_EMAILS: readonly SampleMaritimeEmail[] = RAW_SAMPLE_MARITIME_EMAILS.map(
  (s) => ({
    id: s.id,
    get labelTr(): string {
      return pickLocaleText(s.label);
    },
    lang: s.lang,
    filename: s.filename,
    rawContent: s.rawContent,
  })
);

const MARITIME_GLOSSARY: ReadonlyArray<{ pattern: RegExp; term: { tr: string; en: string } }> = [
  { pattern: /\b(laytime|staries|επισταλ)/i, term: { tr: 'Laytime / Yükleme-Boşaltma Süresi', en: 'Laytime' } },
  { pattern: /\b(demurrage|surestaries|sürastarya)/i, term: { tr: 'Demurrage / Sürastarya', en: 'Demurrage' } },
  { pattern: /\b(notice of readiness|\bnor\b)/i, term: { tr: 'Hazırlık İhbarı (NOR)', en: 'Notice of Readiness (NOR)' } },
  { pattern: /\b(statement of facts|\bsof\b)/i, term: { tr: 'Olaylar Tutanağı (SOF)', en: 'Statement of Facts (SOF)' } },
  { pattern: /\b(berth|quay|πρυμνοδέτησ|ελλιμενισμ|quai|poste)\b/i, term: { tr: 'Rıhtım / Yanaşma Yeri', en: 'Berth / Quay Allocation' } },
  { pattern: /\b(e-?manifest|manifeste|καταλόγου επιβατών|manifesto)\b/i, term: { tr: 'Elektronik Yolcu/Yük Manifestosu', en: 'Electronic Passenger/Cargo Manifest' } },
  { pattern: /\b(schengen|biometric|βιομετρικ|biométr)/i, term: { tr: 'Schengen Biyometrik Sınır Kontrolü', en: 'Schengen Biometric Border Control' } },
  { pattern: /\b(solas|hsc|ism|isps)\b/i, term: { tr: 'SOLAS / HSC Emniyet Kodu', en: 'SOLAS / HSC Safety Code' } },
  { pattern: /\b(dry-?dock|carénage|δεξαμενισμ|havuzlama)\b/i, term: { tr: 'Havuzlama & Karina Bakımı', en: 'Dry-Dock & Hull Maintenance' } },
  { pattern: /\b(waterjet|kamewa|su jeti|propulsion)\b/i, term: { tr: 'Su Jeti / Sevk Sistemi', en: 'Waterjet / Propulsion System' } },
  { pattern: /\b(blue card|p&i|liability|assurance|ασφαλιστ)\b/i, term: { tr: 'P&I Mavi Kart / Mali Mesuliyet Sigortası', en: 'P&I Blue Card / Liability Insurance' } },
  { pattern: /\b(mgo|bunker|bdn|soufre|sulfur|0\.1%|ets|carbon|émissions|cii)\b/i, term: { tr: 'Yakıt (MGO %0.1) & Karbon Uyumu', en: 'Low-Sulfur Fuel (MGO 0.1%) & Carbon Compliance' } },
  { pattern: /\b(mes|evacuation|sauvetage|liferaft|can salı)\b/i, term: { tr: 'Deniz Tahliye Sistemi (MES)', en: 'Marine Evacuation System (MES)' } },
  { pattern: /\b(sanctions|ofac|dark fleet|spoofing|ais)\b/i, term: { tr: 'Yaptırım & AIS Uyum Denetimi', en: 'Sanctions & AIS Compliance Screening' } },
  { pattern: /\b(draft|draught|ukc|tirant|βύθισμα|su çekimi)\b/i, term: { tr: 'Su Çekimi & Karina Altı Emniyeti', en: 'Draft & Under-Keel Clearance' } },
  { pattern: /\b(protest|dispute|claim|réserve|suspension|çatışma|itiraz)\b/i, term: { tr: 'Hukuki İhtirazi Kayıt / İtiraz', en: 'Legal Reservation / Protest' } },
];

export function detectCorrespondenceLanguage(text: string): CorrespondenceLang {
  // Yunanca Unicode bloğu (U+0370–U+03FF)
  if (/[\u0370-\u03ff]{3,}/.test(text)) {
    return 'el';
  }
  // Fransızca karakteristik sözcük ve aksanlar
  const frScore = (
    text.match(
      /\b(madame|monsieur|cordialement|veuillez|conformité|règlement|sécurité|navire|passagers|portuaire|avant le|délai|frais|émissions|dans le cadre|nous vous|quai|escale|surestaries|carburant)\b/gi
    ) || []
  ).length;
  const enScore = (
    text.match(
      /\b(dear|please|regards|vessel|berth|survey|certificate|manifest|deadline|inspection|compliance|safety|port|authority|liability|fee|demurrage|laytime|charter|bunker)\b/gi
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
    return pickLocaleText({
      tr: 'Uluslararası Klas Kuruluşu',
      en: 'International Classification Society',
    });
  }
  if (/(limen|λιμεναρχ|port authority|portmaster|harbour master|capitainerie|berth)/i.test(lower)) {
    return pickLocaleText({
      tr: 'Liman Başkanlığı / Rıhtım Otoritesi',
      en: 'Port Authority / Harbour Master',
    });
  }
  if (/(p&i|insurance|blue card|liability|sigorta|assurance)/i.test(lower)) {
    return pickLocaleText({
      tr: 'Sigorta / P&I Kulübü',
      en: 'Insurance / P&I Club',
    });
  }
  if (/(charterer|broker|demurrage|laytime|surestaries|affrètement)/i.test(lower)) {
    return pickLocaleText({
      tr: 'Kiracı / Gemi Brokeri',
      en: 'Charterer / Shipbroker',
    });
  }
  return pickLocaleText({
    tr: 'Liman Acentesi / Ticari İş Ortağı',
    en: 'Port Agency / Commercial Counterparty',
  });
}

function extractSubjectLine(raw: string): string {
  const m = raw.match(/^Subject:\s*(.+)$/im);
  if (m) return m[1].trim();
  const firstLine =
    raw.split(/\r?\n/).find((l) => l.trim().length > 4) ||
    pickLocaleText({ tr: 'Denizcilik Yazışması', en: 'Maritime Correspondence' });
  return firstLine.trim().slice(0, 96);
}

function extractDeadlines(text: string): string[] {
  const patterns = [
    /\b\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|Ιανουαρίου|Φεβρουαρίου|Μαρτίου|Απριλίου|Μαΐου|Ιουνίου|Ιουλίου|Αυγούστου|Σεπτεμβρίου|Οκτωβρίου|Νοεμβρίου|Δεκεμβρίου)\s+20\d{2}\b/gi,
    /\b20\d{2}-\d{2}-\d{2}\b/g,
    /\b\d{1,2}[./]\d{1,2}[./]20\d{2}\b/g,
    /\b\d{1,2}\s*(?:business\s*days|working\s*days|days|hours|ώρες|ημέρες|jours|heures|iş\s*günü|saat)\b/gi,
    /\b(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*(?:UTC|LT|EET|CET))?\b/gi,
  ];
  const found = new Set<string>();
  for (const re of patterns) {
    const matches = text.match(re) || [];
    for (const m of matches) {
      found.add(m.trim());
    }
  }
  return Array.from(found);
}

function extractMonetaryAmounts(text: string): string[] {
  const matches =
    text.match(
      /(?:EUR|USD|GBP|TRY|€|\$|£)\s*\d[\d\s.,]*|\d[\d\s.,]*\s*(?:EUR|USD|GBP|TRY|€|\$|£)/gi
    ) || [];
  return Array.from(new Set(matches.map((a) => a.trim())));
}

function extractMaritimeGlossaryTerms(text: string): string[] {
  const terms: string[] = [];
  for (const item of MARITIME_GLOSSARY) {
    if (item.pattern.test(text)) {
      terms.push(pickLocaleText(item.term));
    }
  }
  return terms;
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
    en: pickLocaleText({ tr: 'İngilizce (EN)', en: 'English (EN)' }),
    el: pickLocaleText({ tr: 'Yunanca (EL)', en: 'Greek (EL)' }),
    fr: pickLocaleText({ tr: 'Fransızca (FR)', en: 'French (FR)' }),
  };

  const extractedDeadlines = extractDeadlines(text);
  const extractedAmounts = extractMonetaryAmounts(text);
  const matchedMaritimeTerms = extractMaritimeGlossaryTerms(text);
  const semanticConcepts = new Set(
    expandMaritimeSynonyms(tokenizeMaritimeText(text)).canonicalConcepts
  );

  // Konu bayrakları (gerçek metin + 4 dilli kavram sözlüğü)
  const hasManifestOrVisa =
    /(manifest|schengen|biometric|βιομετρικ|καταλόγου επιβατών|visa|customs|douane)/i.test(lower) ||
    semanticConcepts.has('MARITIME_CUSTOMS_BORDER_VISA');
  const hasBerthOrTurnaround =
    /(berth|θέση πρυμνοδέτησης|ελλιμενισμ|quay|window|40 λεπτ|rıhtım|portuaire|quai|escale)/i.test(lower) ||
    semanticConcepts.has('MARITIME_BERTH_MOORING');
  const hasClassOrSurvey =
    /(solas|hsc|survey|waterjet|dry-?dock|révision|mes|sörvey|certificate|πιστοποιητικ|suspension|réserve)/i.test(lower) ||
    semanticConcepts.has('MARITIME_CLASS_SURVEY_MAINT');
  const hasFuelOrCarbon =
    /(ets|emission|émissions|carbon|mgo|0\.1%|soufre|sulfur|fuel|bunker|bdn)/i.test(lower) ||
    semanticConcepts.has('MARITIME_FUEL_CARBON_ETS');
  const hasInsurance =
    /(blue card|liability|p&i|insurance|sigorta|assurance)/i.test(lower) ||
    semanticConcepts.has('MARITIME_INSURANCE_PI_HULL');
  const hasLaytimeOrDemurrage =
    /(laytime|demurrage|despatch|surestaries|staries|sürastarya|\bnor\b|\bsof\b)/i.test(lower) ||
    semanticConcepts.has('MARITIME_LAYTIME_DEMURRAGE');
  const hasDisputeOrProtest = /(protest|dispute|claim|suspension|réserve|penalty|fine)/i.test(lower);

  const summarySentences: string[] = [];
  summarySentences.push(
    pickLocaleText({
      tr: `${senderRoleTr} tarafından ${langLabels[lang]} dilinde gönderilen bu resmi bildirimde (${subjectLine}), operasyonel ve hukuki uyum zorunlulukları paylaşılmaktadır.`,
      en: `This formal notice from ${senderRoleTr} in ${langLabels[lang]} (${subjectLine}) sets out operational and regulatory compliance requirements.`,
    })
  );
  if (hasManifestOrVisa) {
    summarySentences.push(
      pickLocaleText({
        tr: 'Sınır ve gümrük prosedürleri kapsamında sefer öncesi elektronik yolcu/yük manifestosu (e-Manifest) iletimi zorunlu tutulmaktadır.',
        en: 'Pre-departure electronic passenger/cargo manifest (e-Manifest) submission is mandatory for border and customs clearance.',
      })
    );
  }
  if (hasBerthOrTurnaround) {
    summarySentences.push(
      pickLocaleText({
        tr: 'Rıhtım tahsisi, sınırlı yanaşma penceresi ve liman barınma şartları için yazılı teyit istenmektedir.',
        en: 'Written confirmation is requested for berth allocation, restricted berthing window, and port call terms.',
      })
    );
  }
  if (hasClassOrSurvey) {
    summarySentences.push(
      pickLocaleText({
        tr: 'Klas ve emniyet mevzuatı (SOLAS / HSC) gereğince periyodik karina, su jeti veya tahliye donanımı (MES) muayene teyidi yapılmazsa işletme izninde kısıtlama/klas şerhi riski bulunmaktadır.',
        en: 'Failure to confirm periodic hull, waterjet, or marine evacuation system (MES) surveys under SOLAS / HSC risks operating permit suspension or a class condition.',
      })
    );
  }
  if (hasFuelOrCarbon) {
    summarySentences.push(
      pickLocaleText({
        tr: 'Denizcilik yakıt ve emisyon kuralları gereği düşük kükürtlü yakıt (MGO %0.1) teslim fişi (BDN) ile karbon uyum belgelerinin ibrazı talep edilmektedir.',
        en: 'Submission of 0.1% low-sulfur MGO Bunker Delivery Notes (BDN) and maritime carbon compliance records is required.',
      })
    );
  }
  if (hasLaytimeOrDemurrage) {
    summarySentences.push(
      pickLocaleText({
        tr: 'Yazışmada yükleme/boşaltma süresi (Laytime), hazırlık ihbarı (NOR) veya sürastarya (Demurrage) hesaplamasını etkileyen zaman kayıtları yer almaktadır.',
        en: 'The correspondence contains timestamps affecting Laytime, Notice of Readiness (NOR), or Demurrage calculations.',
      })
    );
  }
  if (matchedMaritimeTerms.length > 0) {
    summarySentences.push(
      pickLocaleText({
        tr: `Tespit edilen denizcilik kavramları: ${matchedMaritimeTerms.slice(0, 4).join(', ')}.`,
        en: `Detected maritime terms: ${matchedMaritimeTerms.slice(0, 4).join(', ')}.`,
      })
    );
  }
  if (extractedAmounts.length > 0) {
    summarySentences.push(
      pickLocaleText({
        tr: `Yazışmada belirtilen mali tutarlar: ${extractedAmounts.join(', ')}.`,
        en: `Stated monetary amounts: ${extractedAmounts.join(', ')}.`,
      })
    );
  }
  if (extractedDeadlines.length > 0) {
    summarySentences.push(
      pickLocaleText({
        tr: `Kritik terminler: ${extractedDeadlines.join(' • ')}.`,
        en: `Key deadlines: ${extractedDeadlines.join(' • ')}.`,
      })
    );
  }

  const actionItems: CorrespondenceActionItem[] = [];
  if (hasClassOrSurvey) {
    actionItems.push({
      id: 'act-class',
      priority: pickLocaleText({ tr: 'Kritik', en: 'Critical' }),
      category: pickLocaleText({ tr: 'Klas & Emniyet', en: 'Class & Safety' }),
      deadlineTr:
        extractedDeadlines[0] ||
        pickLocaleText({ tr: 'En geç 5 iş günü', en: 'Within 5 business days' }),
      actionTr: pickLocaleText({
        tr: 'HSC yıllık karina, su jeti sızdırmazlık ve tahliye kızağı (MES) sörvey randevusunu teyit edip sertifika dosyasını gönderin (işletme izni askı riskini önleyin).',
        en: 'Confirm the annual HSC hull bottom, waterjet seal, and MES survey booking and submit certificates to avoid operating permit suspension.',
      }),
      ownerRoleTr: pickLocaleText({
        tr: 'Teknik Müdür / Başmühendis',
        en: 'Technical Superintendent / Chief Engineer',
      }),
    });
  }
  if (hasManifestOrVisa || hasBerthOrTurnaround) {
    actionItems.push({
      id: 'act-border',
      priority: pickLocaleText({ tr: 'Kritik', en: 'Critical' }),
      category: pickLocaleText({ tr: 'Liman & Gümrük', en: 'Port & Customs' }),
      deadlineTr:
        extractedDeadlines[0] ||
        pickLocaleText({ tr: 'Seferden 48 saat önce', en: '48 hours prior to departure' }),
      actionTr: pickLocaleText({
        tr: 'Dijital yolcu ön manifestosunu (e-Manifest) yerel acente üzerinden zamanında iletin ve rıhtım penceresini yazılı onaylayın.',
        en: 'Submit the digital passenger pre-manifest (e-Manifest) via local port agency on time and confirm the berthing window in writing.',
      }),
      ownerRoleTr: pickLocaleText({
        tr: 'Operasyon & Acente Koordinatörü',
        en: 'Operations & Agency Coordinator',
      }),
    });
  }
  if (hasLaytimeOrDemurrage) {
    actionItems.push({
      id: 'act-laytime',
      priority: pickLocaleText({ tr: 'Kritik', en: 'Critical' }),
      category: pickLocaleText({ tr: 'Hukuki / Sözleşme', en: 'Legal / Contract' }),
      deadlineTr:
        extractedDeadlines[0] || pickLocaleText({ tr: '48 saat içinde', en: 'Within 48 hours' }),
      actionTr: pickLocaleText({
        tr: 'Olaylar Tutanağı (SOF) ve Hazırlık İhbarı (NOR) saatlerini çarter sözleşmesi klozlarıyla mutabık kılarak sürastarya itiraz dosyasını güncelleyin.',
        en: 'Reconcile Statement of Facts (SOF) and Notice of Readiness (NOR) timestamps against charterparty clauses and update the demurrage file.',
      }),
      ownerRoleTr: pickLocaleText({
        tr: 'Kiralama & Hukuk Sorumlusu',
        en: 'Chartering & Legal Officer',
      }),
    });
  }
  if (hasInsurance) {
    actionItems.push({
      id: 'act-ins',
      priority: pickLocaleText({ tr: 'Yüksek', en: 'High' }),
      category: pickLocaleText({ tr: 'Hukuki / Sözleşme', en: 'Legal / Contract' }),
      deadlineTr:
        extractedDeadlines[0] ||
        pickLocaleText({ tr: '10 iş günü içinde', en: 'Within 10 business days' }),
      actionTr: pickLocaleText({
        tr: 'Atina Sözleşmesi kapsamındaki güncel Yolcu Mali Mesuliyet Mavi Kartı (P&I Blue Card) suretini Kurumsal Kasa’dan çıkarıp ekleyin.',
        en: 'Attach the current Athens Convention Passenger Liability P&I Blue Card from the Corporate Vault.',
      }),
      ownerRoleTr: pickLocaleText({
        tr: 'Hukuk & Sigorta Birimi',
        en: 'Legal & Insurance Desk',
      }),
    });
  }
  if (hasFuelOrCarbon) {
    actionItems.push({
      id: 'act-fuel',
      priority: pickLocaleText({ tr: 'Yüksek', en: 'High' }),
      category: pickLocaleText({ tr: 'Hukuki / Sözleşme', en: 'Legal / Contract' }),
      deadlineTr:
        extractedDeadlines[0] ||
        pickLocaleText({ tr: 'Ay sonuna kadar', en: 'By end of month' }),
      actionTr: pickLocaleText({
        tr: 'Son ikmal teslim fişleri (BDN) ile %0.1 düşük kükürtlü MGO yakıt sertifikasını karbon uyum dosyasına ekleyin.',
        en: 'Attach recent Bunker Delivery Notes (BDN) and 0.1% sulfur MGO fuel certificates to the carbon compliance dossier.',
      }),
      ownerRoleTr: pickLocaleText({
        tr: 'Filo Çevre & Uyum Sorumlusu',
        en: 'Fleet Environmental & Compliance Officer',
      }),
    });
  }
  if (extractedAmounts.length > 0) {
    actionItems.push({
      id: 'act-fin',
      priority: hasDisputeOrProtest
        ? pickLocaleText({ tr: 'Yüksek', en: 'High' })
        : 'Normal',
      category: pickLocaleText({ tr: 'Finans / Tarife', en: 'Finance / Tariff' }),
      deadlineTr: pickLocaleText({
        tr: 'Sefer bütçesi onayı öncesi',
        en: 'Prior to voyage budget approval',
      }),
      actionTr: pickLocaleText({
        tr: `Bildirilen harç/sörvey/sürastarya tutarını (${extractedAmounts.join(', ')}) fizibilite nakit akışı ve liman gider bütçesiyle mutabık kılın.`,
        en: `Reconcile the stated fee/survey/demurrage amount (${extractedAmounts.join(', ')}) with feasibility cashflow and port disbursements budget.`,
      }),
      ownerRoleTr: pickLocaleText({ tr: 'Finans Direktörü', en: 'Finance Director' }),
    });
  }
  if (actionItems.length === 0) {
    actionItems.push({
      id: 'act-general',
      priority: 'Normal',
      category: pickLocaleText({ tr: 'Liman & Gümrük', en: 'Port & Customs' }),
      deadlineTr:
        extractedDeadlines[0] || pickLocaleText({ tr: '24 saat içinde', en: 'Within 24 hours' }),
      actionTr: pickLocaleText({
        tr: 'Yazışmayı teyit edip operasyon takvimine ve Kurumsal Karar Hafızasına işleyin.',
        en: 'Acknowledge correspondence and log into the operational calendar and Corporate Vault.',
      }),
      ownerRoleTr: pickLocaleText({ tr: 'Operasyon Müdürü', en: 'Operations Manager' }),
    });
  }

  const vesselCtx =
    params.activeVesselLabel?.trim() ||
    (lang === 'el'
      ? '[Ενεργό Πλοίο]'
      : lang === 'fr'
        ? '[Navire Actif]'
        : '[Active Vessel]');
  const corridorCtx =
    params.activeCorridorLabel?.trim() ||
    (lang === 'el'
      ? '[Ενεργή Γραμμή]'
      : lang === 'fr'
        ? '[Corridor Actif]'
        : '[Active Corridor]');
  const deadlineClause = extractedDeadlines.length > 0 ? extractedDeadlines[0] : null;
  const amountClause = extractedAmounts.length > 0 ? extractedAmounts.join(', ') : null;

  let diplomaticReplySubject = '';
  let diplomaticReplyBody = '';

  if (lang === 'el') {
    diplomaticReplySubject = `ΑΠ: ${subjectLine.replace(/^(Re:|ΑΠ:)\s*/i, '')}`;
    const specificParts: string[] = [];
    if (hasManifestOrVisa || hasBerthOrTurnaround) {
      specificParts.push(
        'Επιβεβαιώνουμε την πλήρη συμμόρφωσή μας με το χρονοδιάγραμμα πρυμνοδέτησης και την ηλεκτρονική υποβολή του καταλόγου επιβατών (e-Manifest).'
      );
    }
    if (hasClassOrSurvey || hasInsurance) {
      specificParts.push(
        'Τα επικαιροποιημένα πιστοποιητικά HSC και ασφαλιστικής κάλυψης θα διαβιβαστούν εγκαίρως μέσω του τοπικού μας πράκτορα.'
      );
    }
    if (deadlineClause) {
      specificParts.push(`Λάβαμε υπόψη την προθεσμία (${deadlineClause}) και ενεργούμε αναλόγως.`);
    }
    if (amountClause) {
      specificParts.push(`Το αναφερόμενο ποσό (${amountClause}) εξετάζεται από το οικονομικό μας τμήμα.`);
    }
    if (specificParts.length === 0) {
      specificParts.push('Επιβεβαιώνουμε την παραλαβή της επιστολής σας και θα επανέλθουμε με πλήρη τεκμηρίωση.');
    }
    diplomaticReplyBody =
      `Αξιότιμοι κύριοι,\n\n` +
      `Ευχαριστούμε θερμά για την έγκαιρη ενημέρωση αναφορικά με τη γραμμή ${corridorCtx} και το πλοίο ${vesselCtx}.\n\n` +
      `${specificParts.join(' ')}\n\n` +
      `Παραμένουμε στη διάθεσή σας για κάθε πρόσθετη διευκρίνιση.\n\n` +
      `Με εκτίμηση,\nΤμήμα Ναυτιλιακών Επιχειρήσεων — CAELUS Maritime Operations`;
  } else if (lang === 'fr') {
    diplomaticReplySubject = `RE : ${subjectLine.replace(/^(Re:|RE\s*:)\s*/i, '')}`;
    const specificParts: string[] = [];
    if (hasFuelOrCarbon || hasClassOrSurvey) {
      specificParts.push(
        `Nous vous confirmons que les certificats de combustible MGO 0,1 % soufre (BDN), le rapport de révision annuelle des dispositifs d'évacuation (MES) ainsi que le dossier complet de conformité seront transmis avant l'échéance indiquée afin d'éviter toute réserve de classe.`
      );
    }
    if (hasLaytimeOrDemurrage) {
      specificParts.push(
        `Nos équipes juridiques vérifient actuellement l'état des faits (SOF) et le calcul des staries / surestaries.`
      );
    }
    if (deadlineClause) {
      specificParts.push(`Nous prenons bonne note de l'échéance fixée (${deadlineClause}).`);
    }
    if (amountClause) {
      specificParts.push(`Les frais mentionnés (${amountClause}) sont en cours de rapprochement budgétaire.`);
    }
    if (specificParts.length === 0) {
      specificParts.push(`Nous traitons votre demande en priorité et reviendrons vers vous sous peu.`);
    }
    diplomaticReplyBody =
      `Madame, Monsieur,\n\n` +
      `Nous accusons bonne réception de votre notification réglementaire concernant le navire ${vesselCtx} opérant sur la liaison ${corridorCtx}.\n\n` +
      `${specificParts.join(' ')}\n\n` +
      `Nous restons à votre entière disposition pour coordonner l'inspection à quai.\n\n` +
      `Veuillez agréer, Madame, Monsieur, l'expression de nos salutations distinguées,\nDirection Technique et Conformité — CAELUS Maritime Operations`;
  } else {
    diplomaticReplySubject = `RE: ${subjectLine.replace(/^Re:\s*/i, '')}`;
    const specificParts: string[] = [];
    if (hasClassOrSurvey || hasInsurance) {
      specificParts.push(
        `Our technical and agency teams are compiling the updated HSC Safety Certificate documentation, dry-dock / waterjet inspection booking, and valid Athens Convention P&I Blue Card for submission ahead of schedule.`
      );
    }
    if (hasManifestOrVisa || hasBerthOrTurnaround) {
      specificParts.push(
        `Our port agency team confirms electronic manifest filing and berth turnaround coordination.`
      );
    }
    if (hasLaytimeOrDemurrage) {
      specificParts.push(
        `We are reconciling the Statement of Facts (SOF) and Notice of Readiness (NOR) timestamps under the governing charterparty clauses.`
      );
    }
    if (deadlineClause) {
      specificParts.push(`We confirm full compliance with the stated deadline (${deadlineClause}).`);
    }
    if (amountClause) {
      specificParts.push(`The stated amount (${amountClause}) has been logged for commercial reconciliation.`);
    }
    if (specificParts.length === 0) {
      specificParts.push(`We acknowledge receipt and confirm that our operations team is reviewing the requested items.`);
    }
    diplomaticReplyBody =
      `Dear Sir / Madam,\n\n` +
      `Thank you for your formal notice regarding ${vesselCtx} scheduled on the ${corridorCtx} corridor.\n\n` +
      `${specificParts.join(' ')}\n\n` +
      `Kindly confirm your preferred inspection or operational slot so we can ensure seamless port turnaround without disruption.\n\n` +
      `Kind regards,\nFleet Operations & Compliance Desk — CAELUS Maritime Operations`;
  }

  return {
    id: `corr-${Date.now()}`,
    sourceFilename:
      params.filename ||
      pickLocaleText({ tr: 'yapıştırılan-yazışma.eml', en: 'pasted-correspondence.eml' }),
    detectedLanguage: lang,
    detectedLanguageLabelTr: langLabels[lang],
    senderRoleTr,
    subjectLine,
    turkishExecutiveSummary: summarySentences.join(' '),
    extractedDeadlines,
    extractedAmounts,
    matchedMaritimeTerms,
    actionItems,
    diplomaticReplyLang: lang,
    diplomaticReplySubject,
    diplomaticReplyBody,
    engineUsed: 'deterministic_glossary',
    analyzedAtIso: new Date().toISOString(),
  };
}

function inferDaemonLetterKind(
  text: string
): 'PortBerthing' | 'CustomsClearance' | 'BunkeringNotice' | 'DisputeProtest' {
  const lower = text.toLowerCase();
  if (/(dispute|protest|claim|demurrage|surestaries|suspension|réserve)/i.test(lower)) {
    return 'DisputeProtest';
  }
  if (/(bunker|mgo|fuel|soufre|sulfur|bdn|carbon|ets)/i.test(lower)) {
    return 'BunkeringNotice';
  }
  if (/(customs|manifest|schengen|visa|douane|τελωνε|επιβατ)/i.test(lower)) {
    return 'CustomsClearance';
  }
  return 'PortBerthing';
}

/**
 * Çok katmanlı asenkron yazışma çevirmeni:
 *   1) CARBON Daemon (`POST /api/v1/assistant/correspondence`) — daemon bağlıysa
 *   2) Yerel SLM (Ollama/llama.cpp) veya Cloudflare Pages Edge (`POST /api/slm-translate`)
 *   3) Deterministik 4 dilli denizcilik terim sözlüğü (`translateAndExtractCorrespondence`)
 */
export async function translateCorrespondenceAsync(params: {
  rawText: string;
  filename?: string;
  activeVesselLabel?: string;
  activeVesselImo?: string;
  activeVesselDraftM?: number;
  activeVesselPax?: number;
  activeCorridorLabel?: string;
  destinationUnlocode?: string;
  forceDaemonProbe?: boolean;
  daemonOrigin?: string;
}): Promise<TranslatedCorrespondenceResult> {
  const baseline = translateAndExtractCorrespondence(params);

  // 1) CARBON Daemon `POST /api/v1/assistant/correspondence`
  if (
    typeof fetch === 'function' &&
    (params.forceDaemonProbe || carbonDaemonStore.getState().connected)
  ) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2000);
      const daemonLocale =
        baseline.detectedLanguage === 'el' ? 'El' : baseline.detectedLanguage === 'en' ? 'En' : 'En';
      const imoNum = Number((params.activeVesselImo || '').replace(/\D/g, '')) || 0;
      const resp = await fetch(
        `${params.daemonOrigin ?? CAELUS_DAEMON_ORIGIN}/api/v1/assistant/correspondence`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...resolveDaemonAuthHeaders(),
          },
          body: JSON.stringify({
            locale: daemonLocale,
            letter_kind: inferDaemonLetterKind(params.rawText),
            vessel_name: params.activeVesselLabel || 'CAELUS Vessel',
            imo: imoNum,
            port_authority_name: baseline.senderRoleTr,
            un_locode: params.destinationUnlocode || 'GRSMI',
            berth_code: 'BERTH-01',
            vessel_draft_m: params.activeVesselDraftM ?? 2.4,
            pax_count: params.activeVesselPax ?? 0,
            eta_utc_iso: new Date().toISOString(),
            cited_uids: [],
            z3_proof_sha256: sha256HexSync(params.rawText),
          }),
          signal: ctrl.signal,
        }
      );
      clearTimeout(timer);
      if (resp.ok) {
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('json')) {
          const data = (await resp.json()) as {
            subject?: string;
            body_markdown?: string;
            body?: string;
          };
          const daemonBody = data.body_markdown || data.body;
          if (daemonBody && daemonBody.trim().length > 20) {
            return {
              ...baseline,
              diplomaticReplySubject: data.subject || baseline.diplomaticReplySubject,
              diplomaticReplyBody: daemonBody,
              engineUsed: 'carbon_daemon',
            };
          }
        }
      }
    } catch {
      // Sessizce sonraki katmana geç
    }
  }

  // 2) Yerel SLM (Ollama/llama.cpp) veya Cloudflare Edge (`POST /api/slm-translate`)
  const isVitest =
    typeof process !== 'undefined' && Boolean((process as { env?: Record<string, string> }).env?.VITEST);
  if (typeof window !== 'undefined' && typeof fetch === 'function' && !isVitest) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2200);
      const resp = await fetch('/api/slm-translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'correspondence',
          rawText: params.rawText,
          filename: params.filename,
          activeVesselLabel: params.activeVesselLabel,
          activeCorridorLabel: params.activeCorridorLabel,
        }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (resp.ok) {
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('json')) {
          const data = (await resp.json()) as {
            engine?: string;
            correspondence?: Partial<TranslatedCorrespondenceResult>;
          };
          const corr = data.correspondence;
          if (corr && corr.turkishExecutiveSummary && corr.diplomaticReplyBody) {
            const mappedEngine: CorrespondenceEngineUsed =
              data.engine === 'ollama_slm'
                ? 'local_slm_ollama'
                : data.engine === 'llamacpp_slm'
                  ? 'local_slm_llamacpp'
                  : 'cloudflare_edge';
            return {
              ...baseline,
              turkishExecutiveSummary: corr.turkishExecutiveSummary,
              extractedDeadlines:
                Array.isArray(corr.extractedDeadlines) && corr.extractedDeadlines.length > 0
                  ? corr.extractedDeadlines
                  : baseline.extractedDeadlines,
              extractedAmounts:
                Array.isArray(corr.extractedAmounts) && corr.extractedAmounts.length > 0
                  ? corr.extractedAmounts
                  : baseline.extractedAmounts,
              diplomaticReplySubject: corr.diplomaticReplySubject || baseline.diplomaticReplySubject,
              diplomaticReplyBody: corr.diplomaticReplyBody,
              engineUsed: mappedEngine,
            };
          }
        }
      }
    } catch {
      // Sessizce deterministik denizcilik sözlüğüne düş
    }
  }

  return baseline;
}
