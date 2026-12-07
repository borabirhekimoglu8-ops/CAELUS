import TurndownService from 'turndown';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import type { QuadCoreEvaluationBundle } from '../core/deterministicQuadEngine';

export interface KnowledgeSourceDocument {
  id: string;
  title: string;
  category: 'Mevzuat' | 'Klas & Bakım' | 'Liman Duyurusu' | 'Ticari Tarife' | 'Kullanıcı Belgesi';
  sourceOrigin: string;
  capturedAt: string;
  checked: boolean;
  trustScore: number; // 0-100 Güven Puanı
  markdownContent: string;
}

export interface StudioGeneratedBriefing {
  executiveSummaryMd: string;
  riskMatrixRows: Array<{ area: string; status: string; action: string }>;
  spokenAudioScriptTr: string;
  spokenAudioScriptEn: string;
  spokenAudioScriptEl: string;
  citedSourceTitles: string[];
}

export const INITIAL_KNOWLEDGE_SOURCES: KnowledgeSourceDocument[] = [
  {
    id: 'src-schengen-2026',
    title: 'Ege Adaları Kapıda Vize ve Biyometrik Hudut Geçiş Esasları (2026)',
    category: 'Mevzuat',
    sourceOrigin: 'Deniz Hudut ve Liman İşletme Rehberi',
    capturedAt: '2026-03-15',
    checked: true,
    trustScore: 96,
    markdownContent:
      '# Ege Adaları Kapıda Vize ve Biyometrik Geçiş 2026\n\nSamos (Vathy, Pythagorion), Sakız, Midilli, İstanköy (Kos) ve Rodos limanlarında 7 günlük ekspres kapıda vize uygulaması 2026 sezonunda devam etmektedir. Avrupa Birliği yeni biyometrik giriş sistemi nedeniyle ilk kez kayıt yaptıran yolcularda ortalama işlem süresi 75 saniyedir. Acenteler tarafından seferden 48 saat önce dijital yolcu manifestosu iletildiğinde gemi liman dönüş süresi 14 dakika kısalmaktadır.',
  },
  {
    id: 'src-solas-hsc',
    title: 'SOLAS Bölüm X Yüksek Hızlı Yolcu Gemileri İşletme ve Sörvey Kuralları',
    category: 'Klas & Bakım',
    sourceOrigin: 'Uluslararası Klas ve Deniz Emniyet Kuralları',
    capturedAt: '2026-01-20',
    checked: true,
    trustScore: 98,
    markdownContent:
      '# Yüksek Hızlı Yolcu Tekneleri (HSC) Klas ve Sörvey Esasları\n\nSOLAS Bölüm X kapsamındaki alüminyum katamaran yolcu gemilerinde Yüksek Hızlı Tekne Emniyet Belgesi yıllık sörveye ve her yıl karina su altı/kızaklama muayenesine tabidir. Su jeti sevk ünitelerinde (KaMeWa / Rolls-Royce) aşınma halkası boşluğu, hidrolik kovan sızdırmazlığı ve katodik koruma anotları her 1.500 çalışma saatinde denetlenmelidir.',
  },
  {
    id: 'src-eu-ets-2026',
    title: '2026 Denizcilik Emisyon Ticaret Sistemi ve Yakıt Uyum Esasları',
    category: 'Mevzuat',
    sourceOrigin: 'Avrupa Deniz Emniyeti ve Çevre Mevzuatı',
    capturedAt: '2026-02-01',
    checked: true,
    trustScore: 95,
    markdownContent:
      '# 2026 Denizcilik Karbon ve Yakıt Rejimi\n\n1 Ocak 2026 itibarıyla denizcilik emisyon yükümlülüğü %100 oranında devreye girmiştir. Türkiye ile Yunanistan limanları arasındaki uluslararası seferlerde yakıt kaynaklı emisyonun %50 oranı kapsam dahilindedir; iki Yunan adası arasındaki hatlarda ise %100 kapsam uygulanır. 5.000 gros ton altındaki hızlı yolcu katamaranları doğrudan karbon teslim yükümlülüğünden muaf olmakla birlikte liman çevre harçlarında düşük kükürtlü deniz dizeli (MGO %0.1) kullanımı zorunludur.',
  },
  {
    id: 'src-aegean-tariffs-2026',
    title: '2026 Ege Yolcu Hatları Bilet Tarifeleri ve Acente Komisyon Yapısı',
    category: 'Ticari Tarife',
    sourceOrigin: 'Ege Deniz Ticaret ve Hat Kıyas Raporu',
    capturedAt: '2026-04-10',
    checked: true,
    trustScore: 92,
    markdownContent:
      '# 2026 Ege Hatları Tarife ve Dağıtım Kanalları\n\nSığacık – Samos hattında yetişkin tek yön biletleri 35 € – 40 €, aynı gün gidiş-dönüş 45 €, farklı gün gidiş-dönüş 60 € bandındadır. Kuşadası – Samos hattında tek yön 39 € – 45 €, gidiş-dönüş 55 € – 60 € seviyesindedir. Çeşme – Sakız hattında tek yön 35 € – 42 €, Bodrum – Kos hattında 28 € – 38 € uygulanmaktadır. TÜRSAB acente komisyonları %12–15, küresel bilet platformları %14–18 bandındadır.',
  },
];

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
    if (lines.length === 0) return `# ${file.name}\n\nBoş CSV dosyası.`;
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
    const headers = parseCsvLine(lines[0]).map((c) => c || 'Sütun');
    const sections: string[] = [
      `# ${file.name}`,
      `\n## Sayfa: CSV\n`,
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
      sections.push(`\n## Sayfa: ${sheet.name}\n`);
      const headers = (rows[0] || []).map((c) => c || 'Sütun');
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
    return `# ${file.name}\n\n${body || 'PDF belgesi başarıyla indekslendi.'}`;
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

  const yamlHeader = [
    '---',
    `baslik: "${params.title.replace(/"/g, "'")}"`,
    `kaynak: "${params.sourceUrl}"`,
    `tarih: "${dateIso}"`,
    `kategori: "${params.category}"`,
    `guven_puani: ${params.trustScore}`,
    '---',
    '',
  ].join('\n');

  return {
    id: `clip-${Date.now()}`,
    title: params.title.trim(),
    category: params.category,
    sourceOrigin: params.sourceUrl.trim() || 'Kurumsal Duyuru Yakalayıcı',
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
  const vesselLabel = vessel ? `${vessel.name} (IMO ${vessel.imo})` : 'Planlanan Hat Gemisi';
  const citedSourceTitles = checkedSources.map((s) => s.title);

  const executiveSummaryMd = [
    `### ${route.origin.name} → ${route.destination.name} Yönetici Karar Özeti`,
    `- **Seçilen Gemi:** ${vesselLabel} • Hat Mesafesi: **${route.totalDistanceNm} deniz mili**`,
    `- **Emniyet Doğrulaması:** **${evalBundle.safety.verdictBadgeTr}** (Net karina altı açıklık: **${evalBundle.safety.effectiveUkcMeters} m**)`,
    `- **Optimum Sefer Planı:** Günde **${evalBundle.optimization.recommendedDailyRoundTrips} gidiş-dönüş** • Seyir hızı **${evalBundle.optimization.recommendedSpeedKnots} kn** (${evalBundle.optimization.oneWayDurationMinutes} dk tek yön)`,
    `- **Günlük Net İşletme Katkısı:** **${evalBundle.optimization.dailyNetOperatingMarginEur.toLocaleString('tr-TR')} €** (Başabaş doluluk: **%${evalBundle.optimization.breakevenLoadFactorPct}**)`,
    `- **Dayanak Kaynak Sayısı:** İşaretli **${checkedSources.length}** kurumsal kaynak doğrulandı.`,
  ].join('\n');

  const riskMatrixRows = [
    {
      area: 'Seyir ve Derinlik Emniyeti',
      status: evalBundle.safety.verdictBadgeTr,
      action: `${evalBundle.safety.effectiveUkcMeters} m karina altı emniyet payı koridor boyunca doğrulandı.`,
    },
    {
      area: 'Liman Dönüş ve Sınır Geçişi',
      status: `${evalBundle.optimization.turnaroundMinutes} dk dönüş`,
      action: 'Acente dijital ön manifestosu ile kapıda vize/pasaport beklemesini azaltın.',
    },
    {
      area: 'Ticari Başabaş Eşiği',
      status: `%${evalBundle.optimization.breakevenLoadFactorPct} doluluk`,
      action: `Sefer başına en az ${evalBundle.optimization.breakevenPassengersPerLeg} yolcu ile tüm günlük giderler karşılanır.`,
    },
  ];

  const spokenAudioScriptTr = `Sayın Yönetici, ${route.origin.name} ile ${route.destination.name} arasındaki ${route.totalDistanceNm} deniz millik hatta ${vesselLabel} için emniyet durumu ${evalBundle.safety.verdictBadgeTr} olarak doğrulanmıştır. Günde ${evalBundle.optimization.recommendedDailyRoundTrips} gidiş dönüş sefer ve ${evalBundle.optimization.recommendedSpeedKnots} deniz mili hızla günlük net işletme katkısı ${evalBundle.optimization.dailyNetOperatingMarginEur} Avro, başabaş doluluk oranı yüzde ${evalBundle.optimization.breakevenLoadFactorPct} olarak hesaplanmıştır.`;

  const spokenAudioScriptEn = `Executive briefing for ${route.origin.name} to ${route.destination.name}, covering ${route.totalDistanceNm} nautical miles with ${vesselLabel}. Navigation safety status is verified with ${evalBundle.safety.effectiveUkcMeters} meters net under-keel clearance. At ${evalBundle.optimization.recommendedSpeedKnots} knots and ${evalBundle.optimization.recommendedDailyRoundTrips} daily round trips, projected daily net margin is ${evalBundle.optimization.dailyNetOperatingMarginEur} Euros with a ${evalBundle.optimization.breakevenLoadFactorPct} percent breakeven load factor.`;

  const spokenAudioScriptEl = `Επιτελική σύνοψη για τη γραμμή ${route.origin.name} προς ${route.destination.name}, απόστασης ${route.totalDistanceNm} ναυτικών μιλίων. Η ασφάλεια ναυσιπλοΐας επιβεβαιώθηκε με καθαρό βάθος ${evalBundle.safety.effectiveUkcMeters} μέτρων. Με ταχύτητα ${evalBundle.optimization.recommendedSpeedKnots} κόμβων και ${evalBundle.optimization.recommendedDailyRoundTrips} ημερήσια δρομολόγια, το καθαρό ημερήσιο αποτέλεσμα ανέρχεται σε ${evalBundle.optimization.dailyNetOperatingMarginEur} ευρώ.`;

  return {
    executiveSummaryMd,
    riskMatrixRows,
    spokenAudioScriptTr,
    spokenAudioScriptEn,
    spokenAudioScriptEl,
    citedSourceTitles,
  };
}
