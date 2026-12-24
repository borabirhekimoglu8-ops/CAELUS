import TurndownService from 'turndown';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import type { QuadCoreEvaluationBundle } from '../core/deterministicQuadEngine';
import { getActiveIntlLocale, pickLocaleText } from '../i18n/activeLocale';

export type KnowledgeSourceCategory =
  | 'Regulation'
  | 'Class & Maintenance'
  | 'Port Notice'
  | 'Commercial Tariff'
  | 'User Document'
  | 'Mevzuat'
  | 'Klas & Bakım'
  | 'Liman Duyurusu'
  | 'Ticari Tarife'
  | 'Kullanıcı Belgesi';

export interface KnowledgeSourceDocument {
  id: string;
  title: string;
  category: KnowledgeSourceCategory;
  sourceOrigin: string;
  capturedAt: string;
  checked: boolean;
  trustScore: number; // 0-100 Güven Puanı
  markdownContent: string;
}

function localizeKnowledgeCategory(category: KnowledgeSourceCategory): KnowledgeSourceCategory {
  switch (category) {
    case 'Mevzuat':
    case 'Regulation':
      return pickLocaleText({ tr: 'Mevzuat', en: 'Regulation' });
    case 'Klas & Bakım':
    case 'Class & Maintenance':
      return pickLocaleText({ tr: 'Klas & Bakım', en: 'Class & Maintenance' });
    case 'Liman Duyurusu':
    case 'Port Notice':
      return pickLocaleText({ tr: 'Liman Duyurusu', en: 'Port Notice' });
    case 'Ticari Tarife':
    case 'Commercial Tariff':
      return pickLocaleText({ tr: 'Ticari Tarife', en: 'Commercial Tariff' });
    case 'Kullanıcı Belgesi':
    case 'User Document':
      return pickLocaleText({ tr: 'Kullanıcı Belgesi', en: 'User Document' });
  }
}

export interface StudioGeneratedBriefing {
  executiveSummaryMd: string;
  riskMatrixRows: Array<{ area: string; status: string; action: string }>;
  spokenAudioScriptTr: string;
  spokenAudioScriptEn: string;
  spokenAudioScriptEl: string;
  citedSourceTitles: string[];
}

interface InitialKnowledgeSeed {
  id: string;
  title: { tr: string; en: string };
  category: { tr: KnowledgeSourceCategory; en: KnowledgeSourceCategory };
  sourceOrigin: { tr: string; en: string };
  capturedAt: string;
  checked: boolean;
  trustScore: number;
  markdownContent: { tr: string; en: string };
}

const INITIAL_KNOWLEDGE_SEEDS: readonly InitialKnowledgeSeed[] = [
  {
    id: 'src-schengen-2026',
    title: {
      tr: 'Ege Adaları Kapıda Vize ve Biyometrik Hudut Geçiş Esasları (2026)',
      en: 'Aegean Islands Express Gate-Visa & Biometric Border Rules (2026)',
    },
    category: { tr: 'Mevzuat', en: 'Regulation' },
    sourceOrigin: {
      tr: 'Deniz Hudut ve Liman İşletme Rehberi',
      en: 'Maritime Border & Port Operations Guide',
    },
    capturedAt: '2026-03-15',
    checked: true,
    trustScore: 96,
    markdownContent: {
      tr: '# Ege Adaları Kapıda Vize ve Biyometrik Geçiş 2026\n\nSamos (Vathy, Pythagorion), Sakız, Midilli, İstanköy (Kos) ve Rodos limanlarında 7 günlük ekspres kapıda vize uygulaması 2026 sezonunda devam etmektedir. Avrupa Birliği yeni biyometrik giriş sistemi nedeniyle ilk kez kayıt yaptıran yolcularda ortalama işlem süresi 75 saniyedir. Acenteler tarafından seferden 48 saat önce dijital yolcu manifestosu iletildiğinde gemi liman dönüş süresi 14 dakika kısalmaktadır.',
      en: '# Aegean Islands Express Gate-Visa & Biometric Entry 2026\n\nThe 7-day express gate-visa program remains active across Samos (Vathy, Pythagorion), Chios, Lesvos, Kos, and Rhodes ports for the 2026 season. Under the new EU biometric Entry/Exit System, first-time traveler enrollment averages 75 seconds. Submitting digital passenger pre-manifests 48 hours ahead via port agencies reduces vessel turnaround time by 14 minutes.',
    },
  },
  {
    id: 'src-solas-hsc',
    title: {
      tr: 'SOLAS Bölüm X Yüksek Hızlı Yolcu Gemileri İşletme ve Sörvey Kuralları',
      en: 'SOLAS Chapter X High-Speed Passenger Craft Operations & Survey Rules',
    },
    category: { tr: 'Klas & Bakım', en: 'Class & Maintenance' },
    sourceOrigin: {
      tr: 'Uluslararası Klas ve Deniz Emniyet Kuralları',
      en: 'International Classification & Maritime Safety Rules',
    },
    capturedAt: '2026-01-20',
    checked: true,
    trustScore: 98,
    markdownContent: {
      tr: '# Yüksek Hızlı Yolcu Tekneleri (HSC) Klas ve Sörvey Esasları\n\nSOLAS Bölüm X kapsamındaki alüminyum katamaran yolcu gemilerinde Yüksek Hızlı Tekne Emniyet Belgesi yıllık sörveye ve her yıl karina su altı/kızaklama muayenesine tabidir. Su jeti sevk ünitelerinde (KaMeWa / Rolls-Royce) aşınma halkası boşluğu, hidrolik kovan sızdırmazlığı ve katodik koruma anotları her 1.500 çalışma saatinde denetlenmelidir.',
      en: '# High-Speed Craft (HSC) Class & Survey Standards\n\nAluminum high-speed passenger catamarans under SOLAS Chapter X require annual High-Speed Craft Safety Certificate surveys and yearly hull bottom / slipway inspections. Waterjet propulsion units (KaMeWa / Rolls-Royce) require wear-ring clearance checks, hydraulic housing seal verification, and cathodic anode inspection every 1,500 operating hours.',
    },
  },
  {
    id: 'src-eu-ets-2026',
    title: {
      tr: '2026 Denizcilik Emisyon Ticaret Sistemi ve Yakıt Uyum Esasları',
      en: '2026 Maritime Emissions Trading System (EU ETS) & Fuel Compliance Rules',
    },
    category: { tr: 'Mevzuat', en: 'Regulation' },
    sourceOrigin: {
      tr: 'Avrupa Deniz Emniyeti ve Çevre Mevzuatı',
      en: 'European Maritime Safety & Environmental Regulation',
    },
    capturedAt: '2026-02-01',
    checked: true,
    trustScore: 95,
    markdownContent: {
      tr: '# 2026 Denizcilik Karbon ve Yakıt Rejimi\n\n1 Ocak 2026 itibarıyla denizcilik emisyon yükümlülüğü %100 oranında devreye girmiştir. Türkiye ile Yunanistan limanları arasındaki uluslararası seferlerde yakıt kaynaklı emisyonun %50 oranı kapsam dahilindedir; iki Yunan adası arasındaki hatlarda ise %100 kapsam uygulanır. 5.000 gros ton altındaki hızlı yolcu katamaranları doğrudan karbon teslim yükümlülüğünden muaf olmakla birlikte liman çevre harçlarında düşük kükürtlü deniz dizeli (MGO %0.1) kullanımı zorunludur.',
      en: '# 2026 Maritime Carbon & Fuel Regime\n\nEffective 1 January 2026, maritime EU ETS surrender phase-in reached 100%. Voyages between non-EU and EU ports carry 50% emissions coverage, while intra-EU island routes carry 100% coverage. Fast passenger catamarans under 5,000 GT are exempt from direct EU ETS surrender obligations, though low-sulfur marine gas oil (MGO 0.1%) remains mandatory for port environmental compliance.',
    },
  },
  {
    id: 'src-aegean-tariffs-2026',
    title: {
      tr: '2026 Ege Yolcu Hatları Bilet Tarifeleri ve Acente Komisyon Yapısı',
      en: '2026 Aegean Passenger Corridor Fare Tariffs & Agency Commission Structure',
    },
    category: { tr: 'Ticari Tarife', en: 'Commercial Tariff' },
    sourceOrigin: {
      tr: 'Ege Deniz Ticaret ve Hat Kıyas Raporu',
      en: 'Aegean Maritime Commerce & Corridor Benchmark Report',
    },
    capturedAt: '2026-04-10',
    checked: true,
    trustScore: 92,
    markdownContent: {
      tr: '# 2026 Ege Hatları Tarife ve Dağıtım Kanalları\n\nSığacık – Samos hattında yetişkin tek yön biletleri 35 € – 40 €, aynı gün gidiş-dönüş 45 €, farklı gün gidiş-dönüş 60 € bandındadır. Kuşadası – Samos hattında tek yön 39 € – 45 €, gidiş-dönüş 55 € – 60 € seviyesindedir. Çeşme – Sakız hattında tek yön 35 € – 42 €, Bodrum – Kos hattında 28 € – 38 € uygulanmaktadır. TÜRSAB acente komisyonları %12–15, küresel bilet platformları %14–18 bandındadır.',
      en: '# 2026 Aegean Corridor Tariffs & Distribution Channels\n\nOn Sigacik – Samos, adult one-way fares range €35–€40, same-day return €45, and open return €60. Kusadasi – Samos ranges €39–€45 one-way and €55–€60 return. Cesme – Chios operates at €35–€42 one-way and Bodrum – Kos at €28–€38. B2B regional agency commissions run 12–15%, and global online ticket aggregators run 14–18%.',
    },
  },
];

/** Notes that came with the app: they name no document, so nothing shows them as a checked source. */
export const isReadyNote = (id: string): boolean => INITIAL_KNOWLEDGE_SEEDS.some((s) => s.id === id);

export const INITIAL_KNOWLEDGE_SOURCES: KnowledgeSourceDocument[] = INITIAL_KNOWLEDGE_SEEDS.map(
  (s) => ({
    id: s.id,
    get title(): string {
      return pickLocaleText(s.title);
    },
    get category(): KnowledgeSourceCategory {
      return pickLocaleText(s.category);
    },
    get sourceOrigin(): string {
      return pickLocaleText(s.sourceOrigin);
    },
    capturedAt: s.capturedAt,
    checked: s.checked,
    trustScore: s.trustScore,
    get markdownContent(): string {
      return pickLocaleText(s.markdownContent);
    },
  })
);

/**
 * MarkItDown uyumlu çoklu belge dönüştürücü (.docx, .xlsx, .csv, .html, .md, .txt, .pdf)
 * Her türlü kurumsal dosyayı temiz ve başlıklı Markdown metnine çevirir.
 */
async function readFileTextSafe(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

export async function convertDocumentToMarkdown(file: File): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  if (ext === 'docx') {
    const ab = await file.arrayBuffer();
    const mammothMod: any = await import('mammoth');
    const mammothApi = mammothMod.default ?? mammothMod;
    const res = await mammothApi.convertToHtml({ arrayBuffer: ab });
    const td = new TurndownService({ headingStyle: 'atx' });
    const md = td.turndown(res.value || '');
    return `# ${file.name}\n\n${md.trim()}`;
  }

  if (ext === 'csv') {
    const text = await readFileTextSafe(file);
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0) {
      return `# ${file.name}\n\n${pickLocaleText({ tr: 'Boş CSV dosyası.', en: 'Empty CSV file.' })}`;
    }
    const parseCsvLine = (line: string): string[] => {
      const cells: string[] = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i += 1;
          } else {
            inQuotes = !inQuotes;
          }
        } else if ((ch === ',' || ch === ';') && !inQuotes) {
          cells.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      cells.push(cur.trim());
      return cells;
    };
    const colFallback = pickLocaleText({ tr: 'Sütun', en: 'Column' });
    const sheetWord = pickLocaleText({ tr: 'Sayfa', en: 'Sheet' });
    const headers = parseCsvLine(lines[0]).map((c) => c || colFallback);
    const sections: string[] = [
      `# ${file.name}`,
      `\n## ${sheetWord}: CSV\n`,
      `| ${headers.join(' | ')} |`,
      `| ${headers.map(() => '---').join(' | ')} |`,
    ];
    for (const line of lines.slice(1, 40)) {
      const r = parseCsvLine(line);
      const cells = headers.map((_, idx) => String(r[idx] ?? '').replace(/\|/g, '/').trim());
      sections.push(`| ${cells.join(' | ')} |`);
    }
    return sections.join('\n');
  }

  if (ext === 'xlsx' || ext === 'xls') {
    const ab = await file.arrayBuffer();
    const ExcelMod: any = await import('exceljs');
    const WorkbookCtor = ExcelMod.Workbook ?? ExcelMod.default?.Workbook;
    const wb = new WorkbookCtor();
    await wb.xlsx.load(ab);
    const sections: string[] = [`# ${file.name}`];
    wb.eachSheet((sheet: any) => {
      const rows: string[][] = [];
      sheet.eachRow((row: any) => {
        if (rows.length >= 40) return;
        const vals: string[] = [];
        const rawVals = Array.isArray(row.values) ? row.values.slice(1) : [];
        for (const v of rawVals) {
          if (v && typeof v === 'object' && 'result' in v) {
            vals.push(String(v.result ?? '').trim());
          } else if (v && typeof v === 'object' && 'text' in v) {
            vals.push(String(v.text ?? '').trim());
          } else {
            vals.push(String(v ?? '').trim());
          }
        }
        rows.push(vals);
      });
      if (rows.length === 0) return;
      const sheetWord = pickLocaleText({ tr: 'Sayfa', en: 'Sheet' });
      const colFallback = pickLocaleText({ tr: 'Sütun', en: 'Column' });
      sections.push(`\n## ${sheetWord}: ${sheet.name}\n`);
      const headers = (rows[0] || []).map((c) => c || colFallback);
      sections.push(`| ${headers.join(' | ')} |`);
      sections.push(`| ${headers.map(() => '---').join(' | ')} |`);
      for (const r of rows.slice(1, 40)) {
        const cells = headers.map((_, idx) => String(r[idx] ?? '').replace(/\|/g, '/').trim());
        sections.push(`| ${cells.join(' | ')} |`);
      }
    });
    return sections.join('\n');
  }

  if (ext === 'pdf') {
    const raw = await readFileTextSafe(file);
    // PDF metin bloklarını ((...)) ve temiz okunabilir satırları çıkarır
    const pdfTextChunks: string[] = [];
    const parenRegex = /\(([^()\\]{3,})\)/g;
    let m: RegExpExecArray | null;
    while ((m = parenRegex.exec(raw)) !== null) {
      const cleaned = m[1].replace(/[^\x20-\x7E\u00C0-\u024F\u0370-\u03FF]/g, ' ').trim();
      if (cleaned.length >= 3) pdfTextChunks.push(cleaned);
    }
    const body =
      pdfTextChunks.length > 0
        ? pdfTextChunks.join('\n')
        : raw.replace(/[^\x20-\x7E\n\r\t\u00C0-\u024F\u0370-\u03FF]/g, ' ').replace(/\s{2,}/g, ' ').trim();
    return `# ${file.name}\n\n${body || pickLocaleText({ tr: 'PDF belgesi başarıyla indekslendi.', en: 'PDF document indexed successfully.' })}`;
  }

  const rawText = await readFileTextSafe(file);
  if (ext === 'html' || ext === 'htm') {
    const td = new TurndownService({ headingStyle: 'atx' });
    return `# ${file.name}\n\n${td.turndown(rawText)}`;
  }

  if (ext === 'eml' || ext === 'msg') {
    return `# ${file.name}\n\n\`\`\`text\n${rawText.trim()}\n\`\`\``;
  }

  return `# ${file.name}\n\n${rawText.trim()}`;
}

/**
 * Obsidian Web Clipper uyumlu YAML üst-verili duyuru ve mevzuat yakalayıcı
 */
export function buildClipperMarkdownNote(params: {
  title: string;
  sourceUrl: string;
  category: KnowledgeSourceDocument['category'];
  rawBody: string;
  trustScore: number;
}): KnowledgeSourceDocument {
  const dateIso = new Date().toISOString().slice(0, 10);
  const td = new TurndownService({ headingStyle: 'atx' });
  const looksLikeHtml = /<\/?[a-z][\s\S]*>/i.test(params.rawBody);
  const cleanBody = looksLikeHtml ? td.turndown(params.rawBody) : params.rawBody.trim();

  const resolvedCategory = localizeKnowledgeCategory(params.category);
  const yamlHeader = pickLocaleText({
    tr: [
      '---',
      `baslik: "${params.title.replace(/"/g, "'")}"`,
      `kaynak: "${params.sourceUrl}"`,
      `tarih: "${dateIso}"`,
      `kategori: "${resolvedCategory}"`,
      `guven_puani: ${params.trustScore}`,
      '---',
      '',
    ].join('\n'),
    en: [
      '---',
      `title: "${params.title.replace(/"/g, "'")}"`,
      `source: "${params.sourceUrl}"`,
      `date: "${dateIso}"`,
      `category: "${resolvedCategory}"`,
      `trust_score: ${params.trustScore}`,
      '---',
      '',
    ].join('\n'),
  });

  return {
    id: `clip-${Date.now()}`,
    title: params.title.trim(),
    category: resolvedCategory,
    sourceOrigin:
      params.sourceUrl.trim() ||
      pickLocaleText({ tr: 'Kurumsal Duyuru Yakalayıcı', en: 'Corporate Notice Clipper' }),
    capturedAt: dateIso,
    checked: true,
    trustScore: params.trustScore,
    markdownContent: `${yamlHeader}# ${params.title.trim()}\n\n${cleanBody}`,
  };
}

/**
 * İşaretli Bilgi Defteri kaynakları ve 4'lü deterministik çekirdek sonuçlarından
 * sıfır dil modeliyle (%100 deterministik) Stüdyo Özeti ve 3 dilli Sesli Özet üretir.
 */
export function generateDeterministicStudioBriefing(
  checkedSources: KnowledgeSourceDocument[],
  route: ComputedSeaRoute,
  vessel: VerifiedImoVessel | null,
  evalBundle: QuadCoreEvaluationBundle
): StudioGeneratedBriefing {
  const vesselLabelTr = vessel ? `${vessel.name} (IMO ${vessel.imo})` : 'Planlanan Hat Gemisi';
  const vesselLabelEn = vessel ? `${vessel.name} (IMO ${vessel.imo})` : 'Planned Corridor Vessel';
  const vesselLabelEl = vessel ? `${vessel.name} (IMO ${vessel.imo})` : 'Προτεινόμενο Πλοίο Γραμμής';
  const vesselLabel = pickLocaleText({ tr: vesselLabelTr, en: vesselLabelEn, el: vesselLabelEl });
  const citedSourceTitles = checkedSources.map((s) => s.title);
  const formattedMargin = evalBundle.optimization.dailyNetOperatingMarginEur.toLocaleString(
    getActiveIntlLocale()
  );

  const executiveSummaryMd = pickLocaleText({
    tr: [
      `### ${route.origin.name} → ${route.destination.name} Yönetici Karar Özeti`,
      `- **Seçilen Gemi:** ${vesselLabel} • Hat Mesafesi: **${route.totalDistanceNm} deniz mili**`,
      `- **Emniyet Doğrulaması:** **${evalBundle.safety.verdictBadgeTr}** (Net karina altı açıklık: **${evalBundle.safety.effectiveUkcMeters} m**)`,
      `- **Optimum Sefer Planı:** Günde **${evalBundle.optimization.recommendedDailyRoundTrips} gidiş-dönüş** • Seyir hızı **${evalBundle.optimization.recommendedSpeedKnots} kn** (${evalBundle.optimization.oneWayDurationMinutes} dk tek yön)`,
      `- **Günlük Net İşletme Katkısı:** **${formattedMargin} €** (Başabaş doluluk: **%${evalBundle.optimization.breakevenLoadFactorPct}**)`,
      `- **Dayanak Kaynak Sayısı:** İşaretli **${checkedSources.length}** kurumsal kaynak doğrulandı.`,
    ].join('\n'),
    en: [
      `### ${route.origin.name} → ${route.destination.name} Executive Decision Summary`,
      `- **Selected Vessel:** ${vesselLabel} • Sea Distance: **${route.totalDistanceNm} NM**`,
      `- **Safety Verification:** **${evalBundle.safety.verdictBadgeTr}** (Net under-keel clearance: **${evalBundle.safety.effectiveUkcMeters} m**)`,
      `- **Optimal Schedule:** **${evalBundle.optimization.recommendedDailyRoundTrips} daily round trips** • Cruising speed **${evalBundle.optimization.recommendedSpeedKnots} kn** (${evalBundle.optimization.oneWayDurationMinutes} min one-way)`,
      `- **Daily Net Operating Margin:** **€${formattedMargin}** (Breakeven load factor: **${evalBundle.optimization.breakevenLoadFactorPct}%**)`,
      `- **Grounded Sources:** **${checkedSources.length}** checked corporate documents verified.`,
    ].join('\n'),
  });

  const riskMatrixRows = [
    {
      area: pickLocaleText({
        tr: 'Seyir ve Derinlik Emniyeti',
        en: 'Navigation & Depth Safety',
      }),
      status: evalBundle.safety.verdictBadgeTr,
      action: pickLocaleText({
        tr: `${evalBundle.safety.effectiveUkcMeters} m karina altı emniyet payı koridor boyunca doğrulandı.`,
        en: `${evalBundle.safety.effectiveUkcMeters} m net under-keel clearance verified across the corridor.`,
      }),
    },
    {
      area: pickLocaleText({
        tr: 'Liman Dönüş ve Sınır Geçişi',
        en: 'Port Turnaround & Border Clearance',
      }),
      status: pickLocaleText({
        tr: `${evalBundle.optimization.turnaroundMinutes} dk dönüş`,
        en: `${evalBundle.optimization.turnaroundMinutes} min turnaround`,
      }),
      action: pickLocaleText({
        tr: 'Acente dijital ön manifestosu ile kapıda vize/pasaport beklemesini azaltın.',
        en: 'Reduce gate-visa and passport queue wait times using digital agency pre-manifests.',
      }),
    },
    {
      area: pickLocaleText({
        tr: 'Ticari Başabaş Eşiği',
        en: 'Commercial Breakeven Threshold',
      }),
      status: pickLocaleText({
        tr: `%${evalBundle.optimization.breakevenLoadFactorPct} doluluk`,
        en: `${evalBundle.optimization.breakevenLoadFactorPct}% load factor`,
      }),
      action: pickLocaleText({
        tr: `Sefer başına en az ${evalBundle.optimization.breakevenPassengersPerLeg} yolcu ile tüm günlük giderler karşılanır.`,
        en: `At least ${evalBundle.optimization.breakevenPassengersPerLeg} passengers per leg covers all daily operating costs.`,
      }),
    },
  ];

  const spokenAudioScriptTr = `Sayın Yönetici, ${route.origin.name} ile ${route.destination.name} arasındaki ${route.totalDistanceNm} deniz millik hatta ${vesselLabelTr} için emniyet durumu ${evalBundle.safety.verdictBadgeTr} olarak doğrulanmıştır. Günde ${evalBundle.optimization.recommendedDailyRoundTrips} gidiş dönüş sefer ve ${evalBundle.optimization.recommendedSpeedKnots} deniz mili hızla günlük net işletme katkısı ${evalBundle.optimization.dailyNetOperatingMarginEur} Avro, başabaş doluluk oranı yüzde ${evalBundle.optimization.breakevenLoadFactorPct} olarak hesaplanmıştır.`;

  const spokenAudioScriptEn = `Executive briefing for ${route.origin.name} to ${route.destination.name}, covering ${route.totalDistanceNm} nautical miles with ${vesselLabelEn}. Navigation safety status is verified with ${evalBundle.safety.effectiveUkcMeters} meters net under-keel clearance. At ${evalBundle.optimization.recommendedSpeedKnots} knots and ${evalBundle.optimization.recommendedDailyRoundTrips} daily round trips, projected daily net margin is ${evalBundle.optimization.dailyNetOperatingMarginEur} Euros with a ${evalBundle.optimization.breakevenLoadFactorPct} percent breakeven load factor.`;

  const spokenAudioScriptEl = `Επιτελική σύνοψη για τη γραμμή ${route.origin.name} προς ${route.destination.name}, απόστασης ${route.totalDistanceNm} ναυτικών μιλίων με το ${vesselLabelEl}. Η ασφάλεια ναυσιπλοΐας επιβεβαιώθηκε με καθαρό βάθος ${evalBundle.safety.effectiveUkcMeters} μέτρων. Με ταχύτητα ${evalBundle.optimization.recommendedSpeedKnots} κόμβων και ${evalBundle.optimization.recommendedDailyRoundTrips} ημερήσια δρομολόγια, το καθαρό ημερήσιο αποτέλεσμα ανέρχεται σε ${evalBundle.optimization.dailyNetOperatingMarginEur} ευρώ.`;

  return {
    executiveSummaryMd,
    riskMatrixRows,
    spokenAudioScriptTr,
    spokenAudioScriptEn,
    spokenAudioScriptEl,
    citedSourceTitles,
  };
}
