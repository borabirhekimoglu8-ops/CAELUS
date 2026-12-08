/**
 * 4 Dilde (TR / EN / EL / FR) Resmi Yazışma & İade / Hukuki Uyuşmazlık Yanıt Masası motoru.
 * Saf TypeScript, deterministik şablon üretimi.
 *
 * AB Yolcu Hakları Dayanağı:
 *  Regulation (EU) No 1177/2010 — deniz ve iç suyolu yolcu hakları:
 *   - Md. 18: İptal veya >90 dk kalkış gecikmesinde alternatif taşıma veya 7 gün içinde bilet bedeli iadesi.
 *   - Md. 19: Varış gecikmesinde tazminat: bilet bedelinin %25'i (≤4 sa seferde ≥1 sa; 4–8 sa'da ≥2 sa;
 *     8–24 sa'da ≥3 sa; >24 sa'da ≥6 sa) ve bu eşiklerin iki katında %50'si (asgari eşik ≤6 € muafiyeti
 *     ve olağanüstü hava/emniyet koşulları Md. 20(4) istisnası saklıdır).
 */

import { pickLocaleText } from '../../i18n/activeLocale';

export type CorrespondenceLang = 'tr' | 'en' | 'el' | 'fr';

export const LANG_OPTIONS: readonly { value: CorrespondenceLang; labelTr: string }[] = [
  {
    value: 'tr',
    get labelTr() {
      return pickLocaleText({ tr: 'Türkçe (TR)', en: 'Turkish (TR)', el: 'Τουρκικά (TR)', fr: 'Turc (TR)' });
    },
  },
  {
    value: 'en',
    get labelTr() {
      return pickLocaleText({ tr: 'İngilizce (EN)', en: 'English (EN)', el: 'Αγγλικά (EN)', fr: 'Anglais (EN)' });
    },
  },
  {
    value: 'el',
    get labelTr() {
      return pickLocaleText({ tr: 'Yunanca (EL)', en: 'Greek (EL)', el: 'Ελληνικά (EL)', fr: 'Grec (EL)' });
    },
  },
  {
    value: 'fr',
    get labelTr() {
      return pickLocaleText({ tr: 'Fransızca (FR)', en: 'French (FR)', el: 'Γαλλικά (FR)', fr: 'Français (FR)' });
    },
  },
];

export type LegalTemplateId =
  | 'agent_nomination'
  | 'port_prenotice'
  | 'class_survey'
  | 'supplier_delay'
  | 'passenger_refund_1177'
  | 'supplier_dispute'
  | 'liability_disclaimer';

export const LEGAL_TEMPLATES: readonly { id: LegalTemplateId; labelTr: string; basisTr: string }[] = [
  {
    id: 'agent_nomination',
    get labelTr() {
      return pickLocaleText({ tr: 'Acente Atama Mektubu', en: 'Letter of Agency Nomination' });
    },
    get basisTr() {
      return pickLocaleText({ tr: 'BIMCO acentelik atama teamülü', en: 'BIMCO agency appointment practice' });
    },
  },
  {
    id: 'port_prenotice',
    get labelTr() {
      return pickLocaleText({ tr: 'Liman Otoritesine Ön Bildirim', en: '24-Hour Port Pre-Arrival Notice' });
    },
    get basisTr() {
      return pickLocaleText({
        tr: 'IMO FAL Sözleşmesi (24 saat ön bildirim)',
        en: 'IMO FAL Convention (24-hour pre-arrival notice)',
      });
    },
  },
  {
    id: 'class_survey',
    get labelTr() {
      return pickLocaleText({ tr: 'Klas Kuruluşuna Sörvey Talebi', en: 'Class Survey Attendance Request' });
    },
    get basisTr() {
      return pickLocaleText({
        tr: 'IACS / SOLAS yıllık ve ara sörvey prosedürü',
        en: 'IACS / SOLAS annual & intermediate survey procedure',
      });
    },
  },
  {
    id: 'supplier_delay',
    get labelTr() {
      return pickLocaleText({ tr: 'Tedarikçiye Gecikme İhtarı', en: 'Formal Notice of Supplier Delay' });
    },
    get basisTr() {
      return pickLocaleText({
        tr: 'Ticari tedarik sözleşmesi temerrüt bildirimi',
        en: 'Commercial supply contract notice of delay',
      });
    },
  },
  {
    id: 'passenger_refund_1177',
    get labelTr() {
      return pickLocaleText({
        tr: 'Yolcu İade ve Tazminat Yanıtı (AB 1177/2010)',
        en: 'Passenger Refund & Compensation Response (EU 1177/2010)',
      });
    },
    get basisTr() {
      return pickLocaleText({
        tr: 'AB (EU) 1177/2010 Yönetmeliği Md. 18, 19 ve 20',
        en: 'Regulation (EU) No 1177/2010 Art. 18, 19 & 20',
      });
    },
  },
  {
    id: 'supplier_dispute',
    get labelTr() {
      return pickLocaleText({
        tr: 'Tedarikçi Fatura / Hizmet Uyuşmazlığı Yanıtı',
        en: 'Supplier Invoice / Service Dispute Response',
      });
    },
    get basisTr() {
      return pickLocaleText({
        tr: 'Fatura itiraz ve sözleşme uyuşmazlık yanıtı',
        en: 'Invoice dispute and contractual settlement response',
      });
    },
  },
  {
    id: 'liability_disclaimer',
    get labelTr() {
      return pickLocaleText({
        tr: 'Sorumluluk Reddi / Mücbir Sebep İhtilaf Bildirimi',
        en: 'Force Majeure & Reservation of Rights Notice',
      });
    },
    get basisTr() {
      return pickLocaleText({
        tr: 'Deniz ticareti mücbir sebep ve ihtirazi kayıt bildirimi',
        en: 'Maritime force majeure and reservation of rights notice',
      });
    },
  },
];

export interface LegalLetterFields {
  vesselName: string;
  vesselImo: string;
  portName: string;
  dateIso: string;
  referenceNo: string;
  counterpartyName: string;
  amountEur: number;
  delayMinutes: number;
  voyageDurationHours: number;
}

export interface Eu1177Assessment {
  refundEligible: boolean;
  compensationPct: 0 | 25 | 50;
  compensationEur: number;
  thresholdHours25: number;
  thresholdHours50: number;
  basisTr: string;
}

/** AB 1177/2010 Md. 18–19 deterministik eşik hesabı. */
export function assessEu1177Compensation(params: {
  ticketFareEur: number;
  delayMinutes: number;
  scheduledDurationHours: number;
}): Eu1177Assessment {
  const dur = Math.max(0.5, params.scheduledDurationHours);
  const delayH = Math.max(0, params.delayMinutes) / 60;
  const thresholdHours25 = dur <= 4 ? 1 : dur <= 8 ? 2 : dur <= 24 ? 3 : 6;
  const thresholdHours50 = thresholdHours25 * 2;
  const compensationPct: 0 | 25 | 50 =
    delayH >= thresholdHours50 ? 50 : delayH >= thresholdHours25 ? 25 : 0;
  const rawComp = Number(((Math.max(0, params.ticketFareEur) * compensationPct) / 100).toFixed(2));
  // Md. 19(6): Taşıyıcı 6 € ve altındaki asgari tazminat ödemelerini muaf tutabilir.
  const compensationEur = rawComp <= 6 ? 0 : rawComp;
  return {
    refundEligible: params.delayMinutes > 90,
    compensationPct,
    compensationEur,
    thresholdHours25,
    thresholdHours50,
    basisTr: pickLocaleText({
      tr: `AB 1177/2010 Md. 18 (>90 dk kalkış gecikmesinde iade/yeniden yönlendirme) ve Md. 19 (${thresholdHours25} sa → %25, ${thresholdHours50} sa → %50; ≤6 € asgari muafiyet).`,
      en: `Reg. (EU) 1177/2010 Art. 18 (reimbursement/rerouting for >90 min departure delay) & Art. 19 (${thresholdHours25} h → 25%, ${thresholdHours50} h → 50%; ≤6 € minimum threshold exemption).`,
    }),
  };
}

const LEGAL_DISCLAIMER: Record<CorrespondenceLang, string> = {
  tr: 'NOT: Bu taslak bilgilendirme amaçlıdır; gönderilmeden önce hukuk müşavirince onaylanmalıdır.',
  en: 'NOTE: This draft is for operational reference only and is subject to legal counsel approval prior to dispatch.',
  el: 'ΣΗΜΕΙΩΣΗ: Το παρόν σχέδιο έχει ενημερωτικό χαρακτήρα και υπόκειται σε έγκριση νομικού συμβούλου πριν από την αποστολή.',
  fr: 'REMARQUE : Ce projet est établi à titre indicatif et demeure sous réserve de validation par le conseil juridique avant envoi.',
};

const PLACEHOLDER: Record<CorrespondenceLang, string> = {
  tr: '[DOLDURULACAK]',
  en: '[TO BE COMPLETED]',
  el: '[ΠΡΟΣ ΣΥΜΠΛΗΡΩΣΗ]',
  fr: '[À COMPLÉTER]',
};

function valOr(v: string, lang: CorrespondenceLang): string {
  const t = v.trim();
  return t ? t : PLACEHOLDER[lang];
}

export interface RenderedCorrespondence {
  subject: string;
  body: string;
  disclaimer: string;
  fullText: string;
  eu1177?: Eu1177Assessment;
}

export function renderLegalCorrespondence(
  templateId: LegalTemplateId,
  lang: CorrespondenceLang,
  fields: LegalLetterFields
): RenderedCorrespondence {
  const vName = valOr(fields.vesselName, lang);
  const vImo = valOr(fields.vesselImo, lang);
  const port = valOr(fields.portName, lang);
  const date = valOr(fields.dateIso, lang);
  const ref = valOr(fields.referenceNo, lang);
  const party = valOr(fields.counterpartyName, lang);
  const amt = `${fields.amountEur.toFixed(2)} EUR`;
  const delayMin = Math.max(0, Math.round(fields.delayMinutes));
  const eu1177 =
    templateId === 'passenger_refund_1177'
      ? assessEu1177Compensation({
          ticketFareEur: fields.amountEur,
          delayMinutes: delayMin,
          scheduledDurationHours: fields.voyageDurationHours,
        })
      : undefined;

  let subject = '';
  let body = '';

  if (lang === 'tr') {
    switch (templateId) {
      case 'agent_nomination':
        subject = `Acente Atama Mektubu — ${vName} (IMO ${vImo}) · ${port}`;
        body = `Sayın ${party},\n\nRef: ${ref} | Tarih: ${date}\n\nİşletmemiz adına ${vName} (IMO ${vImo}) gemimizin ${port} limanına yapacağı uğrak için liman acentemiz olarak atandığınızı bildiririz. Ön varış FAL 1–7 bildirimlerinin, rıhtım tahsisinin ve proforma masraf (PDA: ${amt}) mutabakatının tarafınızca yürütülmesini rica ederiz.\n\nSaygılarımızla,\nOperasyon Müdürlüğü`;
        break;
      case 'port_prenotice':
        subject = `Liman Ön Varış Bildirimi (24 Saat) — ${vName} (IMO ${vImo}) · ${port}`;
        body = `Sayın ${port} Liman Başkanlığı / Yetkili Makamı,\n\nRef: ${ref} | Tarih: ${date}\n\n${vName} (IMO ${vImo}) gemimizin ${port} limanına planlanan varışını IMO FAL Sözleşmesi kapsamında 24 saat önceden bildiririz. FAL 1–7 formları ve mürettebat/yolcu listeleri ekte sunulacaktır.\n\nSaygılarımızla,\nGemi İşletmeciliği`;
        break;
      case 'class_survey':
        subject = `Klas Sörvey Talebi — ${vName} (IMO ${vImo}) · ${port}`;
        body = `Sayın ${party} Klas Sörveyörlüğü,\n\nRef: ${ref} | Tarih: ${date}\n\n${vName} (IMO ${vImo}) gemimiz için ${port} limanında yıllık/ara sörvey ve sertifika doğrulaması yapılmasını talep ederiz. Uygun sörveyör planlaması ve tahmini ücret teyidini (${amt}) bekleriz.\n\nSaygılarımızla,\nTeknik Filo Yönetimi`;
        break;
      case 'supplier_delay':
        subject = `Teslimat Gecikmesi İhtarı — Ref ${ref} · ${vName}`;
        body = `Sayın ${party},\n\nRef: ${ref} | Tarih: ${date}\n\n${vName} gemimiz için ${port} limanında taahhüt ettiğiniz hizmet/ikmal teslimatının geciktiğini tespit etmiş bulunuyoruz. Operasyonel zararların önlenmesi adına ivedi teslimat planınızı bildirmenizi, sözleşmesel haklarımızın saklı olduğunu ihtaren bildiririz.\n\nSaygılarımızla,\nSatınalma ve Operasyon`;
        break;
      case 'passenger_refund_1177':
        subject = `Yolcu İade ve Tazminat Başvurusu Yanıtı (AB 1177/2010) — Ref ${ref}`;
        body = `Sayın ${party},\n\nRef: ${ref} | Tarih: ${date}\n\n${vName} gemimizin ${port} seferine ilişkin ${delayMin} dakikalık gecikme başvurunuz AB (EU) 1177/2010 sayılı Deniz Yolcu Hakları Yönetmeliği kapsamında incelenmiştir.\n• Bilet tutarı: ${amt}\n• Md. 18 İade / Alternatif Taşıma Hakkı: ${eu1177!.refundEligible ? 'Uygun (>90 dk)' : 'Eşik altında'}\n• Md. 19 Tazminat Oranı: %${eu1177!.compensationPct} → Hesaplanan tazminat: ${eu1177!.compensationEur.toFixed(2)} EUR (olağanüstü hava/emniyet istisnası Md. 20(4) incelemesi saklıdır).\n\nSaygılarımızla,\nMüşteri İlişkileri ve Hukuk`;
        break;
      case 'supplier_dispute':
        subject = `Fatura ve Hizmet Uyuşmazlığı Yanıtı — Ref ${ref}`;
        body = `Sayın ${party},\n\nRef: ${ref} | Tarih: ${date}\n\n${port} limanında ${vName} gemimize düzenlenen ${amt} tutarlı faturaya ilişkin ihtilaf incelememiz tamamlanmıştır. Sözleşme tarifesi ve onaylı hizmet tutanakları esas alınarak yalnızca mutabık kalınan kalemlerin ödenebileceğini bildiririz.\n\nSaygılarımızla,\nFinans ve Hukuk Birimi`;
        break;
      case 'liability_disclaimer':
        subject = `Mücbir Sebep ve İhtirazi Kayıt Bildirimi — ${vName} · ${port}`;
        body = `Sayın ${party},\n\nRef: ${ref} | Tarih: ${date}\n\n${vName} (IMO ${vImo}) gemimizin ${port} seferinde kontrolümüz dışındaki seyir/meteoroloji koşulları nedeniyle oluşan sapmalar için hiçbir sorumluluk kabul edilmediğini ve tüm sözleşmesel/yasal haklarımızı ihtirazi kayıtla saklı tuttuğumuzu bildiririz.\n\nSaygılarımızla,\nKaptanlık / İşletme Yönetimi`;
        break;
    }
  } else if (lang === 'en') {
    switch (templateId) {
      case 'agent_nomination':
        subject = `Letter of Agency Nomination — M/V ${vName} (IMO ${vImo}) · ${port}`;
        body = `Dear ${party},\n\nRef: ${ref} | Date: ${date}\n\nWe hereby appoint your office as port agents for M/V ${vName} (IMO ${vImo}) calling at ${port}. Please attend to FAL 1–7 pre-arrival formalities, berth allocation, and proforma disbursement account coordination (PDA: ${amt}).\n\nYours faithfully,\nMarine Operations`;
        break;
      case 'port_prenotice':
        subject = `24-Hour Pre-Arrival Notice — M/V ${vName} (IMO ${vImo}) · ${port}`;
        body = `Dear Port Authority of ${port},\n\nRef: ${ref} | Date: ${date}\n\nIn accordance with the IMO FAL Convention, please accept this 24-hour pre-arrival notice for M/V ${vName} (IMO ${vImo}) calling at ${port}. Standard FAL 1–7 declarations will be lodged accordingly.\n\nYours faithfully,\nVessel Operations`;
        break;
      case 'class_survey':
        subject = `Request for Class Survey Attendance — M/V ${vName} (IMO ${vImo})`;
        body = `Dear ${party} Survey Office,\n\nRef: ${ref} | Date: ${date}\n\nWe respectfully request attendance of a surveyor at ${port} for annual/intermediate statutory and class survey of M/V ${vName} (IMO ${vImo}). Please confirm surveyor availability and fee estimate (${amt}).\n\nYours faithfully,\nTechnical Fleet Management`;
        break;
      case 'supplier_delay':
        subject = `Formal Notice of Delivery Delay — Ref ${ref} · M/V ${vName}`;
        body = `Dear ${party},\n\nRef: ${ref} | Date: ${date}\n\nDelivery of contracted services/supplies for M/V ${vName} at ${port} is overdue. Please provide an immediate revised delivery schedule. All contractual rights and remedies remain expressly reserved.\n\nYours faithfully,\nProcurement & Operations`;
        break;
      case 'passenger_refund_1177':
        subject = `Passenger Refund & Compensation Response (Reg. EU 1177/2010) — Ref ${ref}`;
        body = `Dear ${party},\n\nRef: ${ref} | Date: ${date}\n\nYour claim regarding the ${delayMin}-minute delay of M/V ${vName} (${port}) has been reviewed under Regulation (EU) No 1177/2010.\n• Ticket price: ${amt}\n• Art. 18 Reimbursement / Rerouting: ${eu1177!.refundEligible ? 'Eligible (>90 min)' : 'Below threshold'}\n• Art. 19 Compensation tier: ${eu1177!.compensationPct}% → Calculated amount: ${eu1177!.compensationEur.toFixed(2)} EUR (subject to Art. 20(4) weather/safety exemption review).\n\nYours faithfully,\nCustomer Relations & Legal`;
        break;
      case 'supplier_dispute':
        subject = `Response to Invoice / Service Dispute — Ref ${ref}`;
        body = `Dear ${party},\n\nRef: ${ref} | Date: ${date}\n\nFollowing review of invoice amount ${amt} for M/V ${vName} at ${port}, we dispute unverified charges not supported by signed service receipts or agreed tariff rates. Undisputed amounts will be settled per contract terms.\n\nYours faithfully,\nFinance & Legal Desk`;
        break;
      case 'liability_disclaimer':
        subject = `Notice of Force Majeure & Reservation of Rights — M/V ${vName}`;
        body = `Dear ${party},\n\nRef: ${ref} | Date: ${date}\n\nPlease take notice that any operational deviation affecting M/V ${vName} (IMO ${vImo}) at ${port} arising from adverse weather or force majeure occurs without admission of liability, and all legal and contractual rights remain strictly reserved.\n\nYours faithfully,\nMaster / Ship Management`;
        break;
    }
  } else if (lang === 'el') {
    switch (templateId) {
      case 'agent_nomination':
        subject = `Επιστολή Ορισμού Ναυτικού Πράκτορα — ${vName} (IMO ${vImo}) · ${port}`;
        body = `Αξιότιμοι κύριοι (${party}),\n\nΑρ. Πρωτ.: ${ref} | Ημερομηνία: ${date}\n\nΜε την παρούσα σας ορίζουμε ως ναυτικό πράκτορα του πλοίου μας ${vName} (IMO ${vImo}) για την προσέγγιση στον λιμένα ${port}. Παρακαλούμε για τη διεκπεραίωση των δηλώσεων FAL 1–7, την εξασφάλιση θέσης πρόσδεσης και την επιβεβαίωση του προτιμολογίου λιμενικών εξόδων (PDA: ${amt}).\n\nΜε εκτίμηση,\nΔιεύθυνση Επιχειρήσεων`;
        break;
      case 'port_prenotice':
        subject = `Προειδοποίηση Άφιξης Πλοίου (24 Ώρες) — ${vName} (IMO ${vImo}) · ${port}`;
        body = `Προς τη Λιμενική Αρχή ${port},\n\nΑρ. Πρωτ.: ${ref} | Ημερομηνία: ${date}\n\nΣύμφωνα με τη Σύμβαση IMO FAL, σας γνωστοποιούμε εκ των προτέρων (24 ώρες) την προγραμματισμένη άφιξη του πλοίου ${vName} (IMO ${vImo}) στον λιμένα ${port}. Τα έντυπα FAL 1–7 θα υποβληθούν εγκαίρως.\n\nΜε εκτίμηση,\nΔιαχείριση Πλοίου`;
        break;
      case 'class_survey':
        subject = `Αίτημα Επιθεώρησης Νηογνώμονα — ${vName} (IMO ${vImo})`;
        body = `Αξιότιμοι κύριοι (${party}),\n\nΑρ. Πρωτ.: ${ref} | Ημερομηνία: ${date}\n\nΠαρακαλούμε για τον προγραμματισμό ετήσιας/ενδιάμεσης επιθεώρησης του πλοίου ${vName} (IMO ${vImo}) στον λιμένα ${port} και την επιβεβαίωση του εκτιμώμενου κόστους (${amt}).\n\nΜε εκτίμηση,\nΤεχνική Διεύθυνση Στόλου`;
        break;
      case 'supplier_delay':
        subject = `Επίσημη Όχληση Καθυστέρησης Παράδοσης — Αρ. ${ref}`;
        body = `Αξιότιμοι κύριοι (${party}),\n\nΑρ. Πρωτ.: ${ref} | Ημερομηνία: ${date}\n\nΔιαπιστώνουμε καθυστέρηση στην παράδοση των συμφωνηθέντων υπηρεσιών/εφοδίων για το πλοίο ${vName} στον λιμένα ${port}. Παρακαλούμε για άμεσο χρονοδιάγραμμα παράδοσης, με ρητή επιφύλαξη παντός συμβατικού και νομίμου δικαιώματός μας.\n\nΜε εκτίμηση,\nΤμήμα Προμηθειών`;
        break;
      case 'passenger_refund_1177':
        subject = `Απάντηση σε Αίτημα Επιστροφής / Αποζημίωσης Επιβάτη (Καν. ΕΕ 1177/2010) — ${ref}`;
        body = `Αξιότιμε/η ${party},\n\nΑρ. Πρωτ.: ${ref} | Ημερομηνία: ${date}\n\nΤο αίτημά σας σχετικά με την καθυστέρηση ${delayMin} λεπτών του πλοίου ${vName} (${port}) εξετάστηκε βάσει του Κανονισμού (ΕΕ) 1177/2010.\n• Τιμή εισιτηρίου: ${amt}\n• Άρθρο 18 Επιστροφή / Εναλλακτική μεταφορά: ${eu1177!.refundEligible ? 'Δικαιούται (>90 λεπτά)' : 'Κάτω από το όριο'}\n• Άρθρο 19 Αποζημίωση: ${eu1177!.compensationPct}% → Υπολογιζόμενο ποσό: ${eu1177!.compensationEur.toFixed(2)} EUR (με επιφύλαξη εξαιρέσεων καιρού/ασφάλειας Άρθρου 20 παρ. 4).\n\nΜε εκτίμηση,\nΕξυπηρέτηση Επιβατών & Νομικό Τμήμα`;
        break;
      case 'supplier_dispute':
        subject = `Απάντηση σε Αμφισβήτηση Τιμολογίου — Αρ. ${ref}`;
        body = `Αξιότιμοι κύριοι (${party}),\n\nΑρ. Πρωτ.: ${ref} | Ημερομηνία: ${date}\n\nΚατόπιν ελέγχου του τιμολογίου ποσού ${amt} για το πλοίο ${vName} στον λιμένα ${port}, αμφισβητούμε χρεώσεις που δεν τεκμηριώνονται από υπογεγραμμένα δελτία υπηρεσιών και το συμφωνημένο τιμολόγιο.\n\nΜε εκτίμηση,\nΟικονομική & Νομική Υπηρεσία`;
        break;
      case 'liability_disclaimer':
        subject = `Δήλωση Ανωτέρας Βίας και Επιφύλαξης Δικαιωμάτων — ${vName}`;
        body = `Αξιότιμοι κύριοι (${party}),\n\nΑρ. Πρωτ.: ${ref} | Ημερομηνία: ${date}\n\nΣας γνωστοποιούμε ότι τυχόν επιχειρησιακή απόκλιση του πλοίου ${vName} (IMO ${vImo}) στον λιμένα ${port} λόγω δυσμενών καιρικών συνθηκών ή ανωτέρας βίας δεν συνιστά αποδοχή ευθύνης και επιφυλασσόμαστε παντός νομίμου δικαιώματός μας.\n\nΜε εκτίμηση,\nΠλοιαρχία / Διαχείριση`;
        break;
    }
  } else {
    // fr
    switch (templateId) {
      case 'agent_nomination':
        subject = `Lettre de nomination d'agent maritime — Navire ${vName} (IMO ${vImo}) · ${port}`;
        body = `Madame, Monsieur (${party}),\n\nRéf. : ${ref} | Date : ${date}\n\nNous vous confirmons votre nomination en qualité d'agent maritime pour l'escale du navire ${vName} (IMO ${vImo}) au port de ${port}. Nous vous prions d'assurer les formalités préalables FAL 1–7, l'attribution du quai ainsi que la coordination du compte d'escale proforma (PDA : ${amt}).\n\nVeuillez agréer nos salutations distinguées,\nDirection des Opérations Maritimes`;
        break;
      case 'port_prenotice':
        subject = `Préavis d'arrivée portuaire (24 h) — Navire ${vName} (IMO ${vImo}) · ${port}`;
        body = `Madame, Monsieur l'Autorité Portuaire de ${port},\n\nRéf. : ${ref} | Date : ${date}\n\nConformément à la Convention IMO FAL, nous vous adressons le préavis d'arrivée de 24 heures pour le navire ${vName} (IMO ${vImo}) à destination de ${port}. Les déclarations FAL 1–7 seront transmises dans les délais réglementaires.\n\nVeuillez agréer nos salutations distinguées,\nExploitation Maritime`;
        break;
      case 'class_survey':
        subject = `Demande de visite de classification — Navire ${vName} (IMO ${vImo})`;
        body = `Madame, Monsieur (${party}),\n\nRéf. : ${ref} | Date : ${date}\n\nNous sollicitons l'intervention d'un inspecteur au port de ${port} pour la visite annuelle/intermédiaire de classification du navire ${vName} (IMO ${vImo}). Merci de confirmer la disponibilité ainsi que l'estimation des honoraires (${amt}).\n\nVeuillez agréer nos salutations distinguées,\nDirection Technique Flotte`;
        break;
      case 'supplier_delay':
        subject = `Mise en demeure pour retard de livraison — Réf. ${ref}`;
        body = `Madame, Monsieur (${party}),\n\nRéf. : ${ref} | Date : ${date}\n\nNous constatons un retard dans l'exécution des prestations convenues pour le navire ${vName} au port de ${port}. Merci de nous communiquer immédiatement votre calendrier de livraison révisé, sous toute réserve de nos droits contractuels.\n\nVeuillez agréer nos salutations distinguées,\nAchats et Opérations`;
        break;
      case 'passenger_refund_1177':
        subject = `Réponse à demande de remboursement / indemnisation (Règl. UE 1177/2010) — Réf. ${ref}`;
        body = `Madame, Monsieur (${party}),\n\nRéf. : ${ref} | Date : ${date}\n\nVotre réclamation relative au retard de ${delayMin} minutes du navire ${vName} (${port}) a été examinée conformément au Règlement (UE) n° 1177/2010.\n• Prix du billet : ${amt}\n• Art. 18 Remboursement / Réacheminement : ${eu1177!.refundEligible ? 'Éligible (>90 min)' : 'Sous le seuil'}\n• Art. 19 Indemnisation : ${eu1177!.compensationPct} % → Montant calculé : ${eu1177!.compensationEur.toFixed(2)} EUR (sous réserve des exemptions météorologiques/sécurité de l'Art. 20 §4).\n\nVeuillez agréer nos salutations distinguées,\nRelations Passagers & Service Juridique`;
        break;
      case 'supplier_dispute':
        subject = `Réponse à contestation de facture — Réf. ${ref}`;
        body = `Madame, Monsieur (${party}),\n\nRéf. : ${ref} | Date : ${date}\n\nAprès vérification de la facture de ${amt} relative au navire ${vName} au port de ${port}, nous contestons les postes non justifiés par des bons de prestation signés ou par le barème contractuel.\n\nVeuillez agréer nos salutations distinguées,\nDirection Financière et Juridique`;
        break;
      case 'liability_disclaimer':
        subject = `Notification de force majeure et réserve de droits — Navire ${vName}`;
        body = `Madame, Monsieur (${party}),\n\nRéf. : ${ref} | Date : ${date}\n\nNous vous notifions que tout écart opérationnel affectant le navire ${vName} (IMO ${vImo}) au port de ${port} résultant de conditions météorologiques défavorables ou d'un cas de force majeure intervient sans reconnaissance de responsabilité, tous nos droits demeurant expressément réservés.\n\nVeuillez agréer nos salutations distinguées,\nCommandement / Armateur`;
        break;
    }
  }

  const SUBJECT_LABEL: Record<CorrespondenceLang, string> = {
    tr: 'Konu',
    en: 'Subject',
    el: 'Θέμα',
    fr: 'Objet',
  };
  const disclaimer = LEGAL_DISCLAIMER[lang];
  const fullText = `${SUBJECT_LABEL[lang]}: ${subject}\n\n${body}\n\n---\n${disclaimer}`;
  return { subject, body, disclaimer, fullText, eu1177 };
}
