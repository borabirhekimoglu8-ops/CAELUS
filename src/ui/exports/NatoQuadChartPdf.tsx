import React, { useEffect, useState } from 'react';
import type { PDFFont, PDFPage, RGB } from 'pdf-lib';
import { CAELUS_LOGO_ASPECT, caelusLogoPngBytes } from '../../brand/caelusLogo';
import { browserFontLoader, type FontLoader } from '../../exports/pdfKit';
import { assessTrl, loadTrlEvidence, type TrlEvidence } from '../../exports/trlEvidence';
import { loadPrebuiltSbom, summarizeSbom, type CycloneDxBom, type SbomSummary } from '../../exports/sbom';
import { MIME, downloadBytes } from '../../exports/download';
import { useFinding } from '../../screens/finding';
import { REPORT_FINDINGS } from '../../screens/reportFindings';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import type { BaseContext } from '../../platform/types';
import {
  FreshnessBadge,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
  fmtEur,
  fmtPct,
} from '../primitives';
import { getActiveLocale, pickLocaleText, useI18n } from '../../i18n';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

/** A4 Landscape dimensions (pt). */
export const A4_LANDSCAPE_W = 841.89;
export const A4_LANDSCAPE_H = 595.28;

let rgbColorFn: (r: number, g: number, b: number) => RGB = (r, g, b) =>
  ({ type: 'RGB', red: r, green: g, blue: b }) as unknown as RGB;

const INK = () => rgbColorFn(0.07, 0.1, 0.16);
const MUTED = () => rgbColorFn(0.35, 0.4, 0.46);
const BRAND = () => rgbColorFn(0.047, 0.325, 0.608);
const BRASS = () => rgbColorFn(0.58, 0.47, 0.27);
const LINE = () => rgbColorFn(0.8, 0.83, 0.87);
const FILL_HEAD = () => rgbColorFn(0.94, 0.96, 0.98);

function wrapText(text: string, font: PDFFont, size: number, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let line = '';
    for (const w of words) {
      const trial = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(trial, size) <= maxW) {
        line = trial;
      } else {
        if (line) out.push(line);
        line = w;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

export interface QuadChartOptions {
  fontLoader?: FontLoader;
  trlEvidence?: TrlEvidence | null;
  sbomSummary?: SbomSummary | null;
  now?: Date;
  locale?: ActiveLocaleCode;
}

function drawQuadBox(
  page: PDFPage,
  x: number,
  yBottom: number,
  w: number,
  h: number,
  heading: string,
  bullets: readonly string[],
  regular: PDFFont,
  bold: PDFFont
) {
  const pad = 10;
  const headH = 22;
  page.drawRectangle({ x, y: yBottom, width: w, height: h, borderColor: LINE(), borderWidth: 0.8 });
  page.drawRectangle({ x, y: yBottom + h - headH, width: w, height: headH, color: FILL_HEAD() });
  page.drawLine({
    start: { x, y: yBottom + h - headH },
    end: { x: x + w, y: yBottom + h - headH },
    thickness: 0.8,
    color: BRAND(),
  });
  page.drawText(heading, {
    x: x + pad,
    y: yBottom + h - 15,
    size: 9.5,
    font: bold,
    color: BRAND(),
  });

  let cy = yBottom + h - headH - 13;
  const minY = yBottom + 8;
  const size = 8.2;
  const leading = 11.2;
  for (const b of bullets) {
    const lines = wrapText(`• ${b}`, regular, size, w - 2 * pad);
    for (const l of lines) {
      if (cy < minY) return;
      page.drawText(l, { x: x + pad, y: cy, size, font: regular, color: INK() });
      cy -= leading;
    }
    cy -= 3;
  }
}

/**
 * Generates a strict 1-page A4 Landscape NATO DIANA Quad Chart PDF.
 * Populated with real repository TRL evidence and SBOM metrics; unverified TRL 5+ is never claimed.
 */
export async function buildNatoQuadChartPdf(
  ctx: BaseContext,
  opts: QuadChartOptions = {}
): Promise<Uint8Array> {
  const now = opts.now ?? ctx.now();
  const loc = opts.locale ?? getActiveLocale();
  const [{ PDFDocument, rgb }, fontkitMod] = await Promise.all([
    import('pdf-lib'),
    import('@pdf-lib/fontkit'),
  ]);
  rgbColorFn = rgb;
  const fontkit: any = (fontkitMod as any).default ?? fontkitMod;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fonts = await (opts.fontLoader ?? browserFontLoader)();
  const regular = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  const logo = await doc.embedPng(caelusLogoPngBytes());

  doc.setTitle('CAELUS OS — NATO DIANA Quad Chart (A4)');
  doc.setAuthor('CAELUS OS');
  doc.setCreationDate(now);

  const page = doc.addPage([A4_LANDSCAPE_W, A4_LANDSCAPE_H]);
  const M = 28;
  const logoH = 28;
  const logoW = logoH * CAELUS_LOGO_ASPECT;

  page.drawImage(logo, { x: M, y: A4_LANDSCAPE_H - M - logoH, width: logoW, height: logoH });
  const headerTitle = 'NATO DIANA QUAD CHART — CAELUS OS MARITIME DECISION ENGINE';
  page.drawText(headerTitle, {
    x: M + logoW + 14,
    y: A4_LANDSCAPE_H - M - 12,
    size: 11.5,
    font: bold,
    color: INK(),
  });
  const trl = assessTrl(opts.trlEvidence ?? null);
  const routeLabel = ctx.route
    ? `${ctx.route.origin.unlocode} → ${ctx.route.destination.unlocode} (${ctx.route.totalDistanceNm} NM)`
    : pickLocaleText(
        {
          tr: 'Küresel Denizcilik Koridoru',
          en: 'Global Maritime Corridor',
          el: 'Παγκόσμιος Ναυτιλιακός Διάδρομος',
          fr: 'Corridor maritime mondial',
        },
        loc
      );
  const sub = pickLocaleText(
    {
      tr: `Öz Değerlendirme: TRL ${trl.claimed} · Çevrimdışı Deterministik Karar Çekirdeği · ${routeLabel} · ${now.toISOString().slice(0, 10)}`,
      en: `Self-Assessment: TRL ${trl.claimed} · Offline Deterministic Decision Core · ${routeLabel} · ${now.toISOString().slice(0, 10)}`,
      el: `Αυτοαξιολόγηση: TRL ${trl.claimed} · Ντετερμινιστικός Πυρήνας Αποφάσεων Εκτός Σύνδεσης · ${routeLabel} · ${now.toISOString().slice(0, 10)}`,
      fr: `Auto-évaluation : TRL ${trl.claimed} · Noyau décisionnel déterministe hors ligne · ${routeLabel} · ${now.toISOString().slice(0, 10)}`,
    },
    loc
  );
  page.drawText(sub, {
    x: M + logoW + 14,
    y: A4_LANDSCAPE_H - M - 25,
    size: 8.2,
    font: regular,
    color: MUTED(),
  });
  page.drawLine({
    start: { x: M, y: A4_LANDSCAPE_H - M - logoH - 6 },
    end: { x: A4_LANDSCAPE_W - M, y: A4_LANDSCAPE_H - M - logoH - 6 },
    thickness: 1,
    color: BRAND(),
  });

  const topY = A4_LANDSCAPE_H - M - logoH - 14;
  const bottomY = M + 22;
  const gap = 12;
  const qW = (A4_LANDSCAPE_W - 2 * M - gap) / 2;
  const qH = (topY - bottomY - gap) / 2;

  const opt = ctx.evalBundle?.optimization;
  const sbom = opts.sbomSummary;
  const ev = opts.trlEvidence;

  const q1 = pickLocaleText(
    {
      tr: [
        'Denizcilik ve kritik kıyı operasyonlarında parçalı veri, kopuk bağlantı ve tahmin hatası operasyonel risk yaratır.',
        'Sığ su emniyeti (UKC/squat), boğaz trafiği, liman dönüş kuyrukları ve yakıt/emisyon kararları deterministik kanıt gerektirir.',
        'İkili kullanım (Dual-Use): sivil yolcu/RoPax hatları ile sahil güvenlik, insani yardım ve lojistik sevk güvenliği aynı çekirdeği paylaşır.',
        'Tam çevrimdışı (air-gapped) çalışma zorunluluğu — dış bulut servisine bağımlı olmadan köprüüstünde anlık karar üretimi.',
      ],
      en: [
        'Fragmented data, intermittent connectivity, and forecast errors create operational risk across maritime and critical coastal missions.',
        'Shallow-water safety (UKC/squat), strait traffic, port turnaround queues, and fuel/emissions decisions require deterministic proof.',
        'Dual-Use architecture: civil passenger/RoPax corridors share the same verified core with coast guard, humanitarian, and logistics dispatch.',
        'Air-gapped offline requirement — immediate bridge-level decision execution without external cloud dependency.',
      ],
      el: [
        'Κατακερματισμένα δεδομένα, διακοπές συνδεσιμότητας και σφάλματα πρόβλεψης δημιουργούν επιχειρησιακό κίνδυνο.',
        'Η ασφάλεια αβαθών υδάτων (UKC/squat), η κίνηση στενών, οι ουρές λιμένων και οι αποφάσεις καυσίμων απαιτούν ντετερμινιστική απόδειξη.',
        'Διπλή χρήση (Dual-Use): επιβατηγές/RoPax γραμμές και λιμενικές/ανθρωπιστικές επιχειρήσεις μοιράζονται τον ίδιο πυρήνα.',
        'Πλήρης λειτουργία εκτός σύνδεσης (air-gapped) — άμεσες αποφάσεις στη γέφυρα χωρίς εξάρτηση από εξωτερικό cloud.',
      ],
      fr: [
        'Données fragmentées, connectivité intermittente et erreurs de prévision créent un risque opérationnel maritime et côtier.',
        'Sécurité en eaux peu profondes (UKC/squat), trafic de détroits, files portuaires et carburant/émissions exigent une preuve déterministe.',
        'Double usage (Dual-Use) : lignes civiles passagers/RoPax et missions garde-côtes, humanitaires et logistiques partagent le même noyau.',
        'Fonctionnement hors ligne (air-gapped) — exécution décisionnelle immédiate en passerelle sans dépendance cloud externe.',
      ],
    },
    loc
  );

  const q2 = pickLocaleText(
    {
      tr: [
        `Mevcut Olgunluk: TRL ${trl.claimed} (Öz Değerlendirme — ${ev ? `${ev.testCases} otomatik test, ${ev.engineFiles} saf motor` : 'depo taraması'}).`,
        ev?.lastRun
          ? `Son doğrulama koşusu: ${ev.lastRun.passed}/${ev.lastRun.total} test geçti (${ev.lastRun.atIso.slice(0, 10)}).`
          : 'TRL 5+ (saha pilotu) henüz yapılmadığı için iddia edilmemektedir.',
        'Sıfır halüsinasyon mimarisi: her sayısal çıktı formül + girdi + kaynak güven puanıyla tıklanabilir hesaplama kanıtı sunar.',
        sbom
          ? `CycloneDX 1.5 SBOM: ${sbom.total} bileşen (npm ${sbom.npm}, Cargo ${sbom.cargo}; lisans kapsamı ${sbom.withLicense}/${sbom.total}).`
          : 'CycloneDX 1.5 SBOM (npm + Cargo) veri odasına dahil edilir.',
        'Veri egemenliği: yerel depolama, imzalı seyir defteri ve SHA-256 doğrulamalı kurul / veri odası paketleri.',
      ],
      en: [
        `Current Maturity: TRL ${trl.claimed} (Self-Assessment — ${ev ? `${ev.testCases} automated tests, ${ev.engineFiles} pure engines` : 'repository scan'}).`,
        ev?.lastRun
          ? `Latest verification run: ${ev.lastRun.passed}/${ev.lastRun.total} tests passed (${ev.lastRun.atIso.slice(0, 10)}).`
          : 'TRL 5+ (field pilot) is not claimed until completed in operational service.',
        'Zero-hallucination architecture: every numeric output ships with clickable formula, input, and confidence-score proof.',
        sbom
          ? `CycloneDX 1.5 SBOM: ${sbom.total} components (npm ${sbom.npm}, Cargo ${sbom.cargo}; license coverage ${sbom.withLicense}/${sbom.total}).`
          : 'CycloneDX 1.5 SBOM (npm + Cargo) is included in the data room bundle.',
        'Data sovereignty: local vault storage, signed deck log, and SHA-256 verified board and data-room packages.',
      ],
      el: [
        `Τρέχουσα Ωριμότητα: TRL ${trl.claimed} (Αυτοαξιολόγηση — ${ev ? `${ev.testCases} αυτοματοποιημένες δοκιμές, ${ev.engineFiles} κινητήρες` : 'σάρωση αποθετηρίου'}).`,
        ev?.lastRun
          ? `Τελευταία επαλήθευση: ${ev.lastRun.passed}/${ev.lastRun.total} επιτυχείς δοκιμές (${ev.lastRun.atIso.slice(0, 10)}).`
          : 'Το TRL 5+ (πιλοτική λειτουργία πεδίου) δεν διεκδικείται πριν ολοκληρωθεί.',
        'Αρχιτεκτονική μηδενικών παραισθήσεων: κάθε αριθμητικό αποτέλεσμα συνοδεύεται από τύπο, εισόδους και βαθμό εμπιστοσύνης.',
        sbom
          ? `CycloneDX 1.5 SBOM: ${sbom.total} στοιχεία (npm ${sbom.npm}, Cargo ${sbom.cargo}· άδειες ${sbom.withLicense}/${sbom.total}).`
          : 'Το CycloneDX 1.5 SBOM (npm + Cargo) περιλαμβάνεται στο πακέτο δεδομένων.',
        'Κυριαρχία δεδομένων: τοπικό θησαυροφυλάκιο, υπογεγραμμένο ημερολόγιο και πακέτα επαληθευμένα με SHA-256.',
      ],
      fr: [
        `Maturité actuelle : TRL ${trl.claimed} (Auto-évaluation — ${ev ? `${ev.testCases} tests automatisés, ${ev.engineFiles} moteurs purs` : 'audit dépôt'}).`,
        ev?.lastRun
          ? `Dernière vérification : ${ev.lastRun.passed}/${ev.lastRun.total} tests réussis (${ev.lastRun.atIso.slice(0, 10)}).`
          : 'Le TRL 5+ (pilote terrain) n’est pas revendiqué avant réalisation.',
        'Architecture zéro hallucination : chaque valeur chiffrée expose formule, entrées et indice de confiance vérifiable.',
        sbom
          ? `CycloneDX 1.5 SBOM : ${sbom.total} composants (npm ${sbom.npm}, Cargo ${sbom.cargo} ; licences ${sbom.withLicense}/${sbom.total}).`
          : 'Le SBOM CycloneDX 1.5 (npm + Cargo) est intégré au dossier.',
        'Souveraineté des données : coffre local, journal de bord signé et dossiers vérifiés par empreinte SHA-256.',
      ],
    },
    loc
  );

  const q3 = pickLocaleText(
    {
      tr: [
        `Aktif koridor (${routeLabel}) yıllık net gelir modeli: ${fmtEur(ctx.commercial.annualTotalNetRevenueEur)} · bakım: ${fmtEur(ctx.maintenance.totalAnnualMaintenanceEur)}.`,
        opt
          ? `Günlük net işletme marjı: ${fmtEur(opt.dailyNetOperatingMarginEur)} · başa-baş doluluk: ${fmtPct(opt.breakevenLoadFactorPct, 1)}.`
          : '6 kanallı gelir, 52 haftalık nakit şelalesi, 10 yıllık NPV/IRR ve kur hedge analizi tek platformda.',
        'Operasyonel hazırlık: tek tıkla IMO FAL 1–7 Liman Ziyareti Dosyası, STCW dinlenme denetimi ve SOPEP/SAR/LOF acil eylem kartları.',
        'Regülasyon uyumu: AB ETS, IMO CII 2026–2035 yörüngesi, AB 1177/2010 yolcu hakları ve IACS klas takvimi.',
      ],
      en: [
        `Active corridor (${routeLabel}) annual net revenue model: ${fmtEur(ctx.commercial.annualTotalNetRevenueEur)} · maintenance: ${fmtEur(ctx.maintenance.totalAnnualMaintenanceEur)}.`,
        opt
          ? `Daily net operating margin: ${fmtEur(opt.dailyNetOperatingMarginEur)} · breakeven load: ${fmtPct(opt.breakevenLoadFactorPct, 1)}.`
          : '6-channel revenue, 52-week cash waterfall, 10-year NPV/IRR, and FX hedge analysis in one system.',
        'Operational readiness: one-click IMO FAL 1–7 Port Call Dossier, STCW rest audit, and SOPEP/SAR/LOF emergency cards.',
        'Regulatory compliance: EU ETS, IMO CII 2026–2035 trajectory, EU 1177/2010 passenger rights, and IACS class schedule.',
      ],
      el: [
        `Ενεργός διάδρομος (${routeLabel}) ετήσια καθαρά έσοδα: ${fmtEur(ctx.commercial.annualTotalNetRevenueEur)} · συντήρηση: ${fmtEur(ctx.maintenance.totalAnnualMaintenanceEur)}.`,
        opt
          ? `Ημερήσιο καθαρό περιθώριο: ${fmtEur(opt.dailyNetOperatingMarginEur)} · νεκρό σημείο: ${fmtPct(opt.breakevenLoadFactorPct, 1)}.`
          : 'Έσοδα 6 καναλιών, ταμειακές ροές 52 εβδομάδων, 10-ετές NPV/IRR και αντιστάθμιση FX.',
        'Επιχειρησιακή ετοιμότητα: φάκελος λιμένα IMO FAL 1–7, έλεγχος ανάπαυσης STCW και κάρτες έκτακτης ανάγκης SOPEP/SAR/LOF.',
        'Κανονιστική συμμόρφωση: EU ETS, τροχιά IMO CII 2026–2035, δικαιώματα επιβατών EU 1177/2010 και πρόγραμμα κλάσης IACS.',
      ],
      fr: [
        `Corridor actif (${routeLabel}) revenu net annuel : ${fmtEur(ctx.commercial.annualTotalNetRevenueEur)} · maintenance : ${fmtEur(ctx.maintenance.totalAnnualMaintenanceEur)}.`,
        opt
          ? `Marge nette quotidienne : ${fmtEur(opt.dailyNetOperatingMarginEur)} · seuil d’équilibre : ${fmtPct(opt.breakevenLoadFactorPct, 1)}.`
          : 'Revenus 6 canaux, trésorerie 52 semaines, VAN/TRI sur 10 ans et couverture de change unifiés.',
        'Préparation opérationnelle : dossier d’escale IMO FAL 1–7, audit repos STCW et fiches d’urgence SOPEP/SAR/LOF.',
        'Conformité réglementaire : EU ETS, trajectoire IMO CII 2026–2035, droits passagers UE 1177/2010 et calendrier IACS.',
      ],
    },
    loc
  );

  const q4 = pickLocaleText(
    {
      tr: [
        'Ay 1–3 (TRL 4→5 hazırlık): 2 sivil feribot/RoPax işletmecisiyle canlı AIS/yakıt akışı üzerinde gölge (shadow) pilot.',
        'Ay 4–6 (Saha Doğrulama): Liman otoritesi / acente FAL 1–7 entegrasyonu ve bağımsız siber güvenlik / SBOM denetimi.',
        'Ay 7–9 (İkili Kullanım Testi): Çevrimdışı (air-gapped) köprüüstü donanımında SAR/diversion tatbikat doğrulaması.',
        'Ay 10–12 (Ölçekleme): Doğu Akdeniz ve Kuzey Avrupa koridorlarına ticari kurulum; NATO DIANA test merkezi doğrulaması.',
        'Aranan destek: NATO DIANA hızlandırıcı hibesi, saha test erişimi ve bağımsız TRL 5 sertifikasyon sponsorluğu.',
      ],
      en: [
        'Months 1–3 (TRL 4→5 prep): shadow pilot over live AIS/fuel feeds with 2 civil ferry/RoPax operators.',
        'Months 4–6 (Field Validation): port authority / agent FAL 1–7 integration and independent cybersecurity / SBOM audit.',
        'Months 7–9 (Dual-Use Trial): SAR and diversion drill verification on air-gapped bridge hardware.',
        'Months 10–12 (Scale-Up): commercial deployment across Eastern Mediterranean & Northern Europe; NATO DIANA test center verification.',
        'Support requested: NATO DIANA accelerator grant, field test-bed access, and independent TRL 5 certification sponsorship.',
      ],
      el: [
        'Μήνες 1–3 (TRL 4→5): σκιώδης πιλοτική λειτουργία σε ζωντανές ροές AIS/καυσίμων με 2 ακτοπλοϊκές εταιρείες.',
        'Μήνες 4–6 (Επικύρωση Πεδίου): ενοποίηση FAL 1–7 με λιμενικές αρχές και ανεξάρτητος έλεγχος κυβερνοασφάλειας / SBOM.',
        'Μήνες 7–9 (Δοκιμή Διπλής Χρήσης): ασκήσεις SAR/εκτροπής σε εξοπλισμό γέφυρας εκτός σύνδεσης.',
        'Μήνες 10–12 (Κλιμάκωση): εμπορική ανάπτυξη σε Ανατολική Μεσόγειο & Βόρεια Ευρώπη· επικύρωση σε κέντρο δοκιμών NATO DIANA.',
        'Ζητούμενη υποστήριξη: επιχορήγηση NATO DIANA, πρόσβαση σε πεδία δοκιμών και ανεξάρτητη πιστοποίηση TRL 5.',
      ],
      fr: [
        'Mois 1–3 (préparation TRL 4→5) : pilote en parallèle sur flux AIS/carburant réels avec 2 opérateurs ferry/RoPax.',
        'Mois 4–6 (Validation terrain) : intégration FAL 1–7 autorités portuaires/agents et audit indépendant cybersécurité / SBOM.',
        'Mois 7–9 (Essai double usage) : validation d’exercices SAR/déroutement sur matériel passerelle hors ligne.',
        'Mois 10–12 (Déploiement) : déploiement commercial Méditerranée orientale & Europe du Nord ; vérification centre NATO DIANA.',
        'Soutien recherché : subvention accélérateur NATO DIANA, accès bancs d’essai et parrainage certification TRL 5.',
      ],
    },
    loc
  );

  const headings = pickLocaleText(
    {
      tr: [
        '1. OPERASYONEL PROBLEM & İKİLİ KULLANIM İHTİYACI',
        '2. TEKNİK ÇÖZÜM, TRL KANITI & SBOM GÜVENCESİ',
        '3. TİCARİ ETKİ & DENİZCİLİK HAZIRLIĞI',
        '4. 12 AYLIK YOL HARİTASI & PİLOT HEDEFİ',
      ],
      en: [
        '1. OPERATIONAL PROBLEM & DUAL-USE NEED',
        '2. TECHNICAL SOLUTION, TRL EVIDENCE & SBOM ASSURANCE',
        '3. COMMERCIAL IMPACT & MARITIME READINESS',
        '4. 12-MONTH ROADMAP & PILOT TARGET',
      ],
      el: [
        '1. ΕΠΙΧΕΙΡΗΣΙΑΚΟ ΠΡΟΒΛΗΜΑ & ΑΝΑΓΚΗ ΔΙΠΛΗΣ ΧΡΗΣΗΣ',
        '2. ΤΕΧΝΙΚΗ ΛΥΣΗ, ΤΕΚΜΗΡΙΑ TRL & ΔΙΑΣΦΑΛΙΣΗ SBOM',
        '3. ΕΜΠΟΡΙΚΟΣ ΑΝΤΙΚΤΥΠΟΣ & ΝΑΥΤΙΛΙΑΚΗ ΕΤΟΙΜΟΤΗΤΑ',
        '4. ΟΔΙΚΟΣ ΧΑΡΤΗΣ 12 ΜΗΝΩΝ & ΠΙΛΟΤΙΚΟΣ ΣΤΟΧΟΣ',
      ],
      fr: [
        '1. PROBLÈME OPÉRATIONNEL & BESOIN DOUBLE USAGE',
        '2. SOLUTION TECHNIQUE, PREUVES TRL & ASSURANCE SBOM',
        '3. IMPACT COMMERCIAL & MATURITÉ MARITIME',
        '4. FEUILLE DE ROUTE 12 MOIS & PILOTE CIBLE',
      ],
    },
    loc
  );

  drawQuadBox(page, M, bottomY + qH + gap, qW, qH, headings[0], q1, regular, bold);
  drawQuadBox(page, M + qW + gap, bottomY + qH + gap, qW, qH, headings[1], q2, regular, bold);
  drawQuadBox(page, M, bottomY, qW, qH, headings[2], q3, regular, bold);
  drawQuadBox(page, M + qW + gap, bottomY, qW, qH, headings[3], q4, regular, bold);

  page.drawLine({ start: { x: M, y: M + 14 }, end: { x: A4_LANDSCAPE_W - M, y: M + 14 }, thickness: 0.5, color: LINE() });
  page.drawText(
    pickLocaleText(
      {
        tr: 'CAELUS OS · Tek Sayfa NATO DIANA Quad Chart · Öz değerlendirme metrikleri depo kanıtından türetilmiştir.',
        en: 'CAELUS OS · Single-Page NATO DIANA Quad Chart · Self-assessment metrics derived from repository evidence.',
        el: 'CAELUS OS · Μονοσέλιδο NATO DIANA Quad Chart · Οι δείκτες προέρχονται από τεκμήρια αποθετηρίου.',
        fr: 'CAELUS OS · Quad Chart NATO DIANA 1 page · Métriques d’auto-évaluation issues des preuves du dépôt.',
      },
      loc
    ),
    {
      x: M,
      y: M + 3,
      size: 7.5,
      font: regular,
      color: BRASS(),
    }
  );
  const pgLabel = pickLocaleText(
    { tr: 'Sayfa 1 / 1', en: 'Page 1 / 1', el: 'Σελίδα 1 / 1', fr: 'Page 1 / 1' },
    loc
  );
  page.drawText(pgLabel, {
    x: A4_LANDSCAPE_W - M - regular.widthOfTextAtSize(pgLabel, 7.5),
    y: M + 3,
    size: 7.5,
    font: regular,
    color: MUTED(),
  });

  return doc.save();
}

/**
 * Lloyd's 5-Minute Executive Pitch (5 slides, A4 Landscape PDF, CAELUS logo on every slide).
 */
export async function buildLloydsPitchPdf(
  ctx: BaseContext,
  opts: QuadChartOptions = {}
): Promise<Uint8Array> {
  const now = opts.now ?? ctx.now();
  const loc = opts.locale ?? getActiveLocale();
  const [{ PDFDocument, rgb }, fontkitMod] = await Promise.all([
    import('pdf-lib'),
    import('@pdf-lib/fontkit'),
  ]);
  rgbColorFn = rgb;
  const fontkit: any = (fontkitMod as any).default ?? fontkitMod;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const fonts = await (opts.fontLoader ?? browserFontLoader)();
  const regular = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  const logo = await doc.embedPng(caelusLogoPngBytes());

  doc.setTitle(
    pickLocaleText(
      {
        tr: "CAELUS OS — Lloyd's 5-Dakikalık Yönetici Sunumu",
        en: "CAELUS OS — Lloyd's 5-Minute Executive Pitch",
        el: "CAELUS OS — 5-λεπτη Εκτελεστική Παρουσίαση Lloyd's",
        fr: "CAELUS OS — Présentation exécutive Lloyd's 5 minutes",
      },
      loc
    )
  );
  doc.setAuthor('CAELUS OS');
  doc.setCreationDate(now);

  const trl = assessTrl(opts.trlEvidence ?? null);
  const opt = ctx.evalBundle?.optimization;
  const routeLabel = ctx.route
    ? `${ctx.route.origin.name} → ${ctx.route.destination.name} (${ctx.route.totalDistanceNm} NM)`
    : pickLocaleText(
        {
          tr: 'Denizcilik Koridoru',
          en: 'Maritime Corridor',
          el: 'Ναυτιλιακός Διάδρομος',
          fr: 'Corridor maritime',
        },
        loc
      );

  const slides: { title: string; subtitle: string; points: string[] }[] = pickLocaleText(
    {
      tr: [
        {
          title: '1. Denizcilik Karar Boşluğu ve Fırsat',
          subtitle: 'Dağınık elektronik tablolar, tahmini tarife ve çevrimdışı köprüüstü ihtiyacı',
          points: [
            'Bölgesel feribot ve RoPax işletmecileri rota emniyeti, yakıt/ETS, dinamik fiyatlama ve liman uyumunu kopuk araçlarla yönetiyor.',
            'Tek bir yanlış hız, kaçırılan dönüş slotu veya kur şoku sezonluk işletme kârını hızla eritebiliyor.',
            'CAELUS OS tüm ticari, finansal, operasyonel ve klas kararlarını tek deterministik çekirdekte birleştirir.',
          ],
        },
        {
          title: '2. Ürün: Tek Çekmece, Sıfır Halüsinasyon, Tam Kanıt',
          subtitle: '≥%85 açık 3B deniz haritası üzerinde yüksek kontrastlı kurumsal arayüz',
          points: [
            'Her kayıt ve KPI yanında kaynak tazelik rozeti ve tıklanabilir formül/girdi kanıtı yer alır.',
            'Ticari: 6 kanal, 3–5 kademeli dinamik fiyatlama, RevPAX, Hub-and-Spoke ve Nash rekabet matrisi.',
            'Operasyon & Uyum: Erlang C pasaport kuyruğu, çakışmasız tarife, FAL 1–7 Liman Dosyası, STCW dinlenme ve SOPEP/SAR/LOF kartları.',
          ],
        },
        {
          title: '3. Canlı Hat Ekonomisi ve Finansal Dayanıklılık',
          subtitle: `Aktif model koridoru: ${routeLabel}`,
          points: [
            `Yıllık net toplam gelir: ${fmtEur(ctx.commercial.annualTotalNetRevenueEur)} · Yıllık klas/bakım bütçesi: ${fmtEur(ctx.maintenance.totalAnnualMaintenanceEur)}.`,
            opt
              ? `Günlük net marj: ${fmtEur(opt.dailyNetOperatingMarginEur)} · Başa-baş doluluk: ${fmtPct(opt.breakevenLoadFactorPct, 1)}.`
              : 'Günlük marj ve başa-baş doluluk rota seçimiyle anlık hesaplanır.',
            '52 haftalık nakit akışı (OTA T+15/T+30 vs peşin yakıt), 10 yıllık Alım/Kiralama/Yeni İnşa NPV-IRR, çoklu kur hedge ve 5.000 koşulu Monte Carlo stres testi.',
          ],
        },
        {
          title: '4. Teknik Olgunluk (TRL), Güvenlik ve SBOM',
          subtitle: `Öz değerlendirme: TRL ${trl.claimed} · Bağımsız denetime hazır şeffaf kanıt`,
          points: [
            opts.trlEvidence
              ? `Depo kanıtı: ${opts.trlEvidence.testCases} otomatik test (${opts.trlEvidence.testFiles} dosya) ve ${opts.trlEvidence.engineFiles} deterministik hesap motoru.`
              : 'Saf TypeScript/Rust deterministik hesap motorları ve kapsamlı birim/bileşen test paketi.',
            opts.sbomSummary
              ? `CycloneDX 1.5 SBOM: ${opts.sbomSummary.total} bileşen (npm ${opts.sbomSummary.npm}, Cargo ${opts.sbomSummary.cargo}).`
              : 'Otomatik üretilen CycloneDX 1.5 Yazılım Malzeme Listesi (SBOM).',
            'Canlı formüllü Excel (.xlsx), CAELUS logolu PDF ve SHA-256 doğrulamalı M&A Veri Odası çıktıları.',
          ],
        },
        {
          title: '5. Pilot Uygulama ve İş Birliği Talebi',
          subtitle: 'TRL 4 → TRL 5 saha pilotu ve kurumsal yayılım (12 ay)',
          points: [
            'Hedef: Doğu Ege ve Akdeniz feribot/kısa deniz taşımacılığı işletmecilerinde 90 günlük gölge (shadow) pilot.',
            'Ölçüm: Sefer sonrası kâr-zarar otopsisi ile yakıt, doluluk ve dönüş süresinde doğrulanabilir iyileşme.',
            'Çıktı paketi: Yatırımcı, banka ve hibe değerlendiricileri için tek tıkla indirilebilir M&A Veri Odası.',
          ],
        },
      ],
      en: [
        {
          title: '1. The Maritime Decision Gap & Opportunity',
          subtitle: 'Fragmented spreadsheets, guesswork tariffs, and offline bridge requirements',
          points: [
            'Regional ferry and RoPax operators manage route safety, fuel/ETS, dynamic pricing, and port compliance across disconnected tools.',
            'A single wrong speed setting, missed turnaround slot, or FX shock can rapidly erode seasonal operating profit.',
            'CAELUS OS unifies commercial, financial, operational, and class decisions in one deterministic core.',
          ],
        },
        {
          title: '2. Product: Single Drawer, Zero Hallucination, Full Proof',
          subtitle: 'High-contrast institutional interface over ≥85% unobstructed 3D sea chart',
          points: [
            'Every record and KPI carries a source freshness badge and clickable formula/input proof.',
            'Commercial: 6 channels, 3–5 tier dynamic pricing, RevPAX, Hub-and-Spoke, and Nash competitive matrix.',
            'Operations & Compliance: Erlang C passport queue, conflict-free schedule, FAL 1–7 Port Dossier, STCW rest, and SOPEP/SAR/LOF cards.',
          ],
        },
        {
          title: '3. Live Corridor Economics & Financial Resilience',
          subtitle: `Active model corridor: ${routeLabel}`,
          points: [
            `Annual net revenue: ${fmtEur(ctx.commercial.annualTotalNetRevenueEur)} · Annual class/maintenance budget: ${fmtEur(ctx.maintenance.totalAnnualMaintenanceEur)}.`,
            opt
              ? `Daily net margin: ${fmtEur(opt.dailyNetOperatingMarginEur)} · Breakeven load: ${fmtPct(opt.breakevenLoadFactorPct, 1)}.`
              : 'Daily margin and breakeven load update immediately upon route selection.',
            '52-week cash flow (OTA T+15/T+30 vs upfront fuel), 10-year Buy/Charter/Newbuild NPV-IRR, multi-currency hedge, and 5,000-run Monte Carlo stress test.',
          ],
        },
        {
          title: '4. Technology Readiness (TRL), Security & SBOM',
          subtitle: `Self-assessment: TRL ${trl.claimed} · Transparent evidence ready for independent audit`,
          points: [
            opts.trlEvidence
              ? `Repository evidence: ${opts.trlEvidence.testCases} automated tests (${opts.trlEvidence.testFiles} files) and ${opts.trlEvidence.engineFiles} deterministic engines.`
              : 'Pure TypeScript/Rust deterministic calculation engines with comprehensive unit and component test suites.',
            opts.sbomSummary
              ? `CycloneDX 1.5 SBOM: ${opts.sbomSummary.total} components (npm ${opts.sbomSummary.npm}, Cargo ${opts.sbomSummary.cargo}).`
              : 'Automatically generated CycloneDX 1.5 Software Bill of Materials (SBOM).',
            'Live-formula Excel (.xlsx), branded CAELUS PDF, and SHA-256 verified M&A Data Room exports.',
          ],
        },
        {
          title: '5. Pilot Program & Partnership Request',
          subtitle: 'TRL 4 → TRL 5 field pilot and institutional rollout (12 months)',
          points: [
            'Target: 90-day shadow pilot with Eastern Aegean & Mediterranean ferry and short-sea operators.',
            'Measurement: post-voyage P&L autopsy verifying measurable gains in fuel, load factor, and turnaround time.',
            'Deliverable: one-click downloadable M&A Data Room for investors, lenders, and grant evaluators.',
          ],
        },
      ],
      el: [
        {
          title: '1. Το Κενό Ναυτιλιακών Αποφάσεων & Ευκαιρία',
          subtitle: 'Κατακερματισμένα υπολογιστικά φύλλα, εκτιμήσεις ναύλων και ανάγκη λειτουργίας εκτός σύνδεσης',
          points: [
            'Οι περιφερειακές ακτοπλοϊκές εταιρείες διαχειρίζονται ασφάλεια διαδρομής, καύσιμα/ETS, τιμολόγηση και λιμενική συμμόρφωση με ασύνδετα εργαλεία.',
            'Μία λανθασμένη ταχύτητα ή συναλλαγματικό σοκ μπορεί να εξανεμίσει τα εποχικά λειτουργικά κέρδη.',
            'Το CAELUS OS ενοποιεί εμπορικές, οικονομικές, επιχειρησιακές και αποφάσεις κλάσης σε έναν ντετερμινιστικό πυρήνα.',
          ],
        },
        {
          title: '2. Προϊόν: Ένα Συρτάρι, Μηδενικές Παραισθήσεις, Πλήρης Απόδειξη',
          subtitle: 'Θεσμική διεπαφή υψηλής αντίθεσης πάνω από ≥85% ανοιχτό 3D ναυτικό χάρτη',
          points: [
            'Κάθε εγγραφή και KPI φέρει σήμα φρεσκάδας πηγής και επαληθεύσιμη απόδειξη τύπου/εισόδων.',
            'Εμπορικό: 6 κανάλια, δυναμική τιμολόγηση, RevPAX, Hub-and-Spoke και πίνακας ανταγωνισμού Nash.',
            'Επιχειρήσεις & Συμμόρφωση: ουρά διαβατηρίων Erlang C, πρόγραμμα χωρίς συγκρούσεις, FAL 1–7, STCW και SOPEP/SAR/LOF.',
          ],
        },
        {
          title: '3. Ζωντανά Οικονομικά Γραμμής & Ανθεκτικότητα',
          subtitle: `Ενεργός διάδρομος μοντέλου: ${routeLabel}`,
          points: [
            `Ετήσια καθαρά έσοδα: ${fmtEur(ctx.commercial.annualTotalNetRevenueEur)} · Ετήσιος προϋπολογισμός κλάσης/συντήρησης: ${fmtEur(ctx.maintenance.totalAnnualMaintenanceEur)}.`,
            opt
              ? `Ημερήσιο καθαρό περιθώριο: ${fmtEur(opt.dailyNetOperatingMarginEur)} · Νεκρό σημείο πληρότητας: ${fmtPct(opt.breakevenLoadFactorPct, 1)}.`
              : 'Το ημερήσιο περιθώριο και το νεκρό σημείο υπολογίζονται άμεσα με την επιλογή διαδρομής.',
            'Ταμειακές ροές 52 εβδομάδων, 10-ετές NPV-IRR, αντιστάθμιση FX και προσομοίωση Monte Carlo 5.000 επαναλήψεων.',
          ],
        },
        {
          title: '4. Τεχνολογική Ετοιμότητα (TRL), Ασφάλεια & SBOM',
          subtitle: `Αυτοαξιολόγηση: TRL ${trl.claimed} · Διαφανή τεκμήρια έτοιμα για ανεξάρτητο έλεγχο`,
          points: [
            opts.trlEvidence
              ? `Τεκμήρια αποθετηρίου: ${opts.trlEvidence.testCases} δοκιμές (${opts.trlEvidence.testFiles} αρχεία) και ${opts.trlEvidence.engineFiles} ντετερμινιστικοί κινητήρες.`
              : 'Καθαροί ντετερμινιστικοί κινητήρες TypeScript/Rust με εκτενή σουίτα δοκιμών.',
            opts.sbomSummary
              ? `CycloneDX 1.5 SBOM: ${opts.sbomSummary.total} στοιχεία (npm ${opts.sbomSummary.npm}, Cargo ${opts.sbomSummary.cargo}).`
              : 'Αυτόματα παραγόμενο CycloneDX 1.5 SBOM.',
            'Excel με ενεργούς τύπους (.xlsx), επώνυμα PDF CAELUS και πακέτο M&A Data Room με SHA-256.',
          ],
        },
        {
          title: '5. Πιλοτικό Πρόγραμμα & Αίτημα Συνεργασίας',
          subtitle: 'Πιλοτική λειτουργία TRL 4 → TRL 5 και θεσμική ανάπτυξη (12 μήνες)',
          points: [
            'Στόχος: σκιώδης πιλοτική λειτουργία 90 ημερών σε ακτοπλοϊκές εταιρείες Ανατολικού Αιγαίου & Μεσογείου.',
            'Μέτρηση: μετα-ταξιδιωτική ανάλυση κερδών-ζημιών για καύσιμα, πληρότητα και χρόνο παραμονής.',
            'Παραδοτέο: M&A Data Room με ένα κλικ για επενδυτές, τράπεζες και αξιολογητές.',
          ],
        },
      ],
      fr: [
        {
          title: '1. Déficit décisionnel maritime et opportunité',
          subtitle: 'Tableurs fragmentés, tarification approximative et exigences hors ligne en passerelle',
          points: [
            'Les opérateurs ferry et RoPax gèrent sécurité de route, carburant/ETS, tarification et conformité portuaire via des outils cloisonnés.',
            'Une mauvaise vitesse, un créneau manqué ou un choc de change peut éroder rapidement la marge saisonnière.',
            'CAELUS OS unifie décisions commerciales, financières, opérationnelles et de classe dans un noyau déterministe.',
          ],
        },
        {
          title: '2. Produit : tiroir unique, zéro hallucination, preuve complète',
          subtitle: 'Interface institutionnelle à fort contraste sur ≥85% de carte marine 3D libre',
          points: [
            'Chaque donnée et KPI inclut un badge de fraîcheur et une preuve de formule/entrées cliquable.',
            'Commercial : 6 canaux, tarification dynamique, RevPAX, Hub-and-Spoke et matrice de Nash.',
            'Opérations & Conformité : file passeports Erlang C, horaire sans conflit, dossier FAL 1–7, repos STCW et fiches SOPEP/SAR/LOF.',
          ],
        },
        {
          title: '3. Économie de ligne en direct et résilience financière',
          subtitle: `Corridor modèle actif : ${routeLabel}`,
          points: [
            `Revenu net annuel : ${fmtEur(ctx.commercial.annualTotalNetRevenueEur)} · Budget classe/maintenance : ${fmtEur(ctx.maintenance.totalAnnualMaintenanceEur)}.`,
            opt
              ? `Marge nette quotidienne : ${fmtEur(opt.dailyNetOperatingMarginEur)} · Seuil d’équilibre : ${fmtPct(opt.breakevenLoadFactorPct, 1)}.`
              : 'La marge quotidienne et le seuil d’équilibre sont calculés instantanément.',
            'Trésorerie 52 semaines (OTA T+15/T+30 vs carburant comptant), VAN/TRI 10 ans, couverture de change et Monte Carlo 5 000 tirages.',
          ],
        },
        {
          title: '4. Maturité technologique (TRL), sécurité et SBOM',
          subtitle: `Auto-évaluation : TRL ${trl.claimed} · Preuves transparentes prêtes pour audit indépendant`,
          points: [
            opts.trlEvidence
              ? `Preuves dépôt : ${opts.trlEvidence.testCases} tests automatisés (${opts.trlEvidence.testFiles} fichiers) et ${opts.trlEvidence.engineFiles} moteurs déterministes.`
              : 'Moteurs déterministes TypeScript/Rust et suite complète de tests unitaires et composants.',
            opts.sbomSummary
              ? `CycloneDX 1.5 SBOM : ${opts.sbomSummary.total} composants (npm ${opts.sbomSummary.npm}, Cargo ${opts.sbomSummary.cargo}).`
              : 'Nomenclature logicielle CycloneDX 1.5 (SBOM) générée automatiquement.',
            'Exports Excel à formules dynamiques (.xlsx), PDF CAELUS et salle de données M&A vérifiée SHA-256.',
          ],
        },
        {
          title: '5. Programme pilote et demande de partenariat',
          subtitle: 'Pilote terrain TRL 4 → TRL 5 et déploiement institutionnel (12 mois)',
          points: [
            'Cible : pilote en parallèle de 90 jours avec des opérateurs ferry/cabotage en Méditerranée orientale.',
            'Mesure : autopsie P&L post-voyage vérifiant les gains en carburant, remplissage et rotation.',
            'Livrable : salle de données M&A téléchargeable en un clic pour investisseurs, banques et bailleurs.',
          ],
        },
      ],
    },
    loc
  );

  const M = 42;
  const logoH = 26;
  const logoW = logoH * CAELUS_LOGO_ASPECT;
  const hdr = pickLocaleText(
    {
      tr: "CAELUS OS · Lloyd's 5-Dakikalık Yönetici Sunumu",
      en: "CAELUS OS · Lloyd's 5-Minute Executive Pitch",
      el: "CAELUS OS · 5-λεπτη Εκτελεστική Παρουσίαση Lloyd's",
      fr: "CAELUS OS · Présentation exécutive Lloyd's 5 min",
    },
    loc
  );
  slides.forEach((sl, idx) => {
    const page = doc.addPage([A4_LANDSCAPE_W, A4_LANDSCAPE_H]);
    page.drawImage(logo, { x: M, y: A4_LANDSCAPE_H - M - logoH, width: logoW, height: logoH });
    page.drawText(hdr, {
      x: A4_LANDSCAPE_W - M - regular.widthOfTextAtSize(hdr, 9),
      y: A4_LANDSCAPE_H - M - 16,
      size: 9,
      font: regular,
      color: MUTED(),
    });
    page.drawLine({
      start: { x: M, y: A4_LANDSCAPE_H - M - logoH - 8 },
      end: { x: A4_LANDSCAPE_W - M, y: A4_LANDSCAPE_H - M - logoH - 8 },
      thickness: 0.8,
      color: BRAND(),
    });

    page.drawText(sl.title, { x: M, y: A4_LANDSCAPE_H - M - logoH - 42, size: 20, font: bold, color: INK() });
    page.drawText(sl.subtitle, { x: M, y: A4_LANDSCAPE_H - M - logoH - 64, size: 11, font: regular, color: MUTED() });

    let cy = A4_LANDSCAPE_H - M - logoH - 104;
    for (const pt of sl.points) {
      const lines = wrapText(`•  ${pt}`, regular, 12.5, A4_LANDSCAPE_W - 2 * M - 16);
      for (const l of lines) {
        page.drawText(l, { x: M + 8, y: cy, size: 12.5, font: regular, color: INK() });
        cy -= 20;
      }
      cy -= 12;
    }

    page.drawLine({ start: { x: M, y: M + 14 }, end: { x: A4_LANDSCAPE_W - M, y: M + 14 }, thickness: 0.5, color: LINE() });
    page.drawText(`CAELUS OS · ${now.toISOString().slice(0, 10)}`, { x: M, y: M, size: 8, font: regular, color: BRASS() });
    const pg = pickLocaleText(
      {
        tr: `Slayt ${idx + 1} / ${slides.length}`,
        en: `Slide ${idx + 1} / ${slides.length}`,
        el: `Διαφάνεια ${idx + 1} / ${slides.length}`,
        fr: `Diapositive ${idx + 1} / ${slides.length}`,
      },
      loc
    );
    page.drawText(pg, {
      x: A4_LANDSCAPE_W - M - regular.widthOfTextAtSize(pg, 8),
      y: M,
      size: 8,
      font: regular,
      color: MUTED(),
    });
  });

  return doc.save();
}

/* -------------------------------------------------------------------------- */
/*  Interactive Screen Component (NATO DIANA + Lloyd's Pitch + M&A Data Room) */
/* -------------------------------------------------------------------------- */

export const NatoQuadChartPdf: React.FC<{ fontLoader?: FontLoader }> = ({ fontLoader }) => {
  const { t, locale } = useI18n();
  const ctx = useBaseCaelus();
  const now = ctx.now();
  const [trlEv, setTrlEv] = useState<TrlEvidence | null>(null);
  const [sbom, setSbom] = useState<CycloneDxBom | null>(null);
  const [busy, setBusy] = useState<'quad' | 'pitch' | 'dataroom' | null>(null);
  const [status, setStatus] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadTrlEvidence().then((e) => alive && setTrlEv(e));
    loadPrebuiltSbom().then((b) => alive && setSbom(b));
    return () => {
      alive = false;
    };
  }, []);

  const trl = assessTrl(trlEv);
  useFinding({ title: REPORT_FINDINGS[locale].room.trl(String(trl.claimed)), lead: REPORT_FINDINGS[locale].room.lead });
  const trlBasis = locale === 'tr' ? trl.basisTr : trl.basisEn;
  const sbomSummary = sbom ? summarizeSbom(sbom) : null;
  const prov = modelProvenance(
    pickLocaleText(
      {
        tr: 'NATO DIANA / Yatırımcı Veri Odası Paketi',
        en: 'NATO DIANA / Investor Data Room Bundle',
        el: 'Πακέτο Δωματίου Δεδομένων NATO DIANA / Επενδυτών',
        fr: 'Pack Salle de données NATO DIANA / Investisseurs',
      },
      locale
    ),
    now,
    trlEv ? 92 : 70
  );

  const runExport = async (kind: 'quad' | 'pitch' | 'dataroom') => {
    setBusy(kind);
    setError(null);
    setStatus(
      pickLocaleText(
        {
          tr: 'Belge paketi oluşturuluyor…',
          en: 'Generating document bundle…',
          el: 'Δημιουργία πακέτου εγγράφων…',
          fr: 'Génération du dossier…',
        },
        locale
      )
    );
    try {
      const dateStr = ctx.now().toISOString().slice(0, 10);
      if (kind === 'quad') {
        const bytes = await buildNatoQuadChartPdf(ctx, {
          fontLoader,
          trlEvidence: trlEv,
          sbomSummary,
          now: ctx.now(),
          locale,
        });
        downloadBytes(bytes, `CAELUS_NATO_DIANA_Quad_Chart_${dateStr}.pdf`, MIME.pdf);
        setStatus(
          pickLocaleText(
            {
              tr: 'Tek sayfa A4 NATO DIANA Quad Chart PDF indirildi.',
              en: 'Single-page A4 NATO DIANA Quad Chart PDF downloaded.',
              el: 'Το μονοσέλιδο A4 NATO DIANA Quad Chart PDF λήφθηκε.',
              fr: 'Quad Chart NATO DIANA A4 (PDF) téléchargé.',
            },
            locale
          )
        );
      } else if (kind === 'pitch') {
        const bytes = await buildLloydsPitchPdf(ctx, {
          fontLoader,
          trlEvidence: trlEv,
          sbomSummary,
          now: ctx.now(),
          locale,
        });
        downloadBytes(bytes, `CAELUS_Lloyds_5Min_Pitch_${dateStr}.pdf`, MIME.pdf);
        setStatus(
          pickLocaleText(
            {
              tr: "Lloyd's 5-Dakikalık Yönetici Sunumu PDF indirildi.",
              en: "Lloyd's 5-Minute Executive Pitch PDF downloaded.",
              el: "Η 5-λεπτη Εκτελεστική Παρουσίαση Lloyd's PDF λήφθηκε.",
              fr: "Présentation exécutive Lloyd's 5 min (PDF) téléchargée.",
            },
            locale
          )
        );
      } else {
        const { buildMaDataRoomZip } = await import('./MaDataRoomPackager');
        const room = await buildMaDataRoomZip(ctx, {
          fontLoader,
          trlEvidence: trlEv,
          sbom,
          now: ctx.now(),
          locale,
        });
        downloadBytes(room.zip, `CAELUS_MA_Data_Room_${dateStr}.zip`, MIME.zip);
        setStatus(
          pickLocaleText(
            {
              tr: `M&A Veri Odası ZIP indirildi (${room.files.length} dosya, SHA-256 doğrulamalı).`,
              en: `M&A Data Room ZIP downloaded (${room.files.length} files, SHA-256 verified).`,
              el: `Το ZIP Δωματίου Δεδομένων M&A λήφθηκε (${room.files.length} αρχεία, επαληθευμένο με SHA-256).`,
              fr: `Archive ZIP Salle de données M&A téléchargée (${room.files.length} fichiers, vérifiés SHA-256).`,
            },
            locale
          )
        );
      }
    } catch {
      setError(
        pickLocaleText(
          {
            tr: 'Dışa aktarım sırasında hata oluştu. Lütfen tekrar deneyin.',
            en: 'Export failed. Please try again.',
            el: 'Σφάλμα κατά την εξαγωγή. Δοκιμάστε ξανά.',
            fr: 'Erreur lors de l’exportation. Veuillez réessayer.',
          },
          locale
        )
      );
      setStatus('');
    } finally {
      setBusy(null);
    }
  };

  const preparingLabel = pickLocaleText(
    { tr: 'Hazırlanıyor…', en: 'Preparing…', el: 'Προετοιμασία…', fr: 'Préparation…' },
    locale
  );

  return (
    <ScreenRoot testId="screen-nato-dataroom">
      <Section
        title={t('ui.natoQuadRoomTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Gerçek depo TRL kanıtı, CycloneDX SBOM ve canlı formüllü finans modeli tek pakette',
            en: 'Live repository TRL evidence, CycloneDX SBOM, and live-formula financial model in one package',
            el: 'Πραγματικά τεκμήρια TRL, CycloneDX SBOM και χρηματοοικονομικό μοντέλο σε ένα πακέτο',
            fr: 'Preuves TRL du dépôt, SBOM CycloneDX et modèle financier dynamique dans un seul pack',
          },
          locale
        )}
        right={<Pill tone="info">{t('ui.labelTrl')} {trl.claimed} {t('ui.selfAssessmentParen')}</Pill>}
      >
        <Note>{trlBasis}</Note>
        <Kpis
          items={[
            {
              labelTr: pickLocaleText(
                {
                  tr: 'Teknik olgunluk (TRL)',
                  en: 'Technology readiness (TRL)',
                  el: 'Τεχνολογική ετοιμότητα (TRL)',
                  fr: 'Maturité technologique (TRL)',
                },
                locale
              ),
              value: `TRL ${trl.claimed}`,
              sub: trlEv
                ? pickLocaleText(
                    {
                      tr: `${trlEv.testCases} test · ${trlEv.engineFiles} motor`,
                      en: `${trlEv.testCases} tests · ${trlEv.engineFiles} engines`,
                      el: `${trlEv.testCases} δοκιμές · ${trlEv.engineFiles} κινητήρες`,
                      fr: `${trlEv.testCases} tests · ${trlEv.engineFiles} moteurs`,
                    },
                    locale
                  )
                : pickLocaleText(
                    {
                      tr: 'Kanıt dosyası bekleniyor',
                      en: 'Awaiting evidence file',
                      el: 'Αναμονή αρχείου τεκμηρίων',
                      fr: 'Fichier de preuves en attente',
                    },
                    locale
                  ),
            },
            {
              labelTr: pickLocaleText(
                {
                  tr: 'SBOM bileşen sayısı',
                  en: 'SBOM component count',
                  el: 'Αριθμός στοιχείων SBOM',
                  fr: 'Nombre de composants SBOM',
                },
                locale
              ),
              value: sbomSummary
                ? String(sbomSummary.total)
                : pickLocaleText(
                    { tr: 'Hazır değil', en: 'Not ready', el: 'Μη διαθέσιμο', fr: 'Non prêt' },
                    locale
                  ),
              sub: sbomSummary
                ? `npm ${sbomSummary.npm} · Cargo ${sbomSummary.cargo}`
                : pickLocaleText(
                    {
                      tr: 'Derleme betiğiyle üretilir',
                      en: 'Generated by build script',
                      el: 'Παράγεται από σενάριο δόμησης',
                      fr: 'Généré par le script de build',
                    },
                    locale
                  ),
            },
          ]}
        />
        <FreshnessBadge
          provenance={prov}
          evidence={{
            titleTr: pickLocaleText(
              {
                tr: 'TRL ve SBOM kanıt özeti',
                en: 'TRL & SBOM evidence summary',
                el: 'Σύνοψη τεκμηρίων TRL & SBOM',
                fr: 'Synthèse des preuves TRL et SBOM',
              },
              locale
            ),
            formulaTr: pickLocaleText(
              {
                tr: 'TRL 4 = ≥20 otomatik test + son koşu 0 hata · TRL 5 = gerçek saha pilotu (henüz yapılmadı)',
                en: 'TRL 4 = ≥20 automated tests + 0 failures on last run · TRL 5 = real field pilot (not yet run)',
                el: 'TRL 4 = ≥20 δοκιμές + 0 σφάλματα · TRL 5 = πραγματική πιλοτική δοκιμή πεδίου (δεν έχει εκτελεστεί)',
                fr: 'TRL 4 = ≥20 tests automatisés + 0 échec · TRL 5 = pilote terrain réel (non encore exécuté)',
              },
              locale
            ),
            inputs: trl.levels.map((l) => ({
              labelTr: `TRL ${l.level} — ${locale === 'tr' ? l.titleTr : l.titleEn}`,
              value: l.met
                ? pickLocaleText({ tr: 'Karşılandı', en: 'Met', el: 'Πληρούται', fr: 'Satisfait' }, locale)
                : pickLocaleText({ tr: 'Henüz değil', en: 'Not yet', el: 'Όχι ακόμη', fr: 'Pas encore' }, locale),
            })),
            resultLabelTr: pickLocaleText(
              { tr: 'Raporlanan seviye', en: 'Reported level', el: 'Αναφερόμενο επίπεδο', fr: 'Niveau déclaré' },
              locale
            ),
            resultValue: `TRL ${trl.claimed}`,
            basisTr: trlBasis,
          }}
        />
      </Section>

      <Section title={t('ui.oneClickExportTitle')}>
        <div className="cx-stack-sm">
          <button
            type="button"
            className="cx-btn primary"
            data-testid="download-quad-chart-btn"
            disabled={busy !== null}
            onClick={() => runExport('quad')}
          >
            {busy === 'quad'
              ? preparingLabel
              : pickLocaleText(
                  {
                    tr: 'NATO DIANA Quad Chart İndir (Tek A4 PDF)',
                    en: 'Download NATO DIANA Quad Chart (Single A4 PDF)',
                    el: 'Λήψη NATO DIANA Quad Chart (Μονό A4 PDF)',
                    fr: 'Télécharger NATO DIANA Quad Chart (PDF A4)',
                  },
                  locale
                )}
          </button>
          <button
            type="button"
            className="cx-btn"
            data-testid="download-pitch-btn"
            disabled={busy !== null}
            onClick={() => runExport('pitch')}
          >
            {busy === 'pitch'
              ? preparingLabel
              : pickLocaleText(
                  {
                    tr: "Lloyd's 5-Dakikalık Pitch İndir (5 Slayt PDF)",
                    en: "Download Lloyd's 5-Minute Pitch (5-Slide PDF)",
                    el: "Λήψη 5-λεπτης Παρουσίασης Lloyd's (5 Διαφάνειες PDF)",
                    fr: "Télécharger la présentation Lloyd's 5 min (PDF 5 slides)",
                  },
                  locale
                )}
          </button>
          <button
            type="button"
            className="cx-btn"
            data-testid="download-dataroom-btn"
            disabled={busy !== null}
            onClick={() => runExport('dataroom')}
          >
            {busy === 'dataroom'
              ? preparingLabel
              : pickLocaleText(
                  {
                    tr: 'M&A / Yatırımcı / Hibe Veri Odası İndir (ZIP)',
                    en: 'Download M&A / Investor / Grant Data Room (ZIP)',
                    el: 'Λήψη Δωματίου Δεδομένων M&A / Επενδυτών (ZIP)',
                    fr: 'Télécharger la Salle de données M&A / Investisseurs (ZIP)',
                  },
                  locale
                )}
          </button>
        </div>

        <div aria-live="polite">
          {status ? <Note>{status}</Note> : null}
          {error ? (
            <p className="cx-note" style={{ color: 'var(--cx-risk)', margin: 0 }}>
              {error}
            </p>
          ) : null}
        </div>
      </Section>

      <Section title={t('ui.dataRoomZipTitle')}>
        <ul className="cx-note" style={{ paddingLeft: 16, margin: 0 }}>
          <li>{t('ui.dataRoom00')}</li>
          <li>{t('ui.dataRoom01')}</li>
          <li>{t('ui.dataRoom02')}</li>
          <li>{t('ui.dataRoom03')}</li>
          <li>{t('ui.dataRoom04')}</li>
        </ul>
      </Section>
    </ScreenRoot>
  );
};
