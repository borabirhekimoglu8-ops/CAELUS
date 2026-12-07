import React, { useEffect, useState } from 'react';
import type { PDFFont, PDFPage, RGB } from 'pdf-lib';
import { CAELUS_LOGO_ASPECT, caelusLogoPngBytes } from '../../brand/caelusLogo';
import { browserFontLoader, type FontLoader } from '../../exports/pdfKit';
import { assessTrl, loadTrlEvidence, type TrlEvidence } from '../../exports/trlEvidence';
import { loadPrebuiltSbom, summarizeSbom, type CycloneDxBom, type SbomSummary } from '../../exports/sbom';
import { MIME, downloadBytes } from '../../exports/download';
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

/** A4 Yatay (Landscape) boyutları (pt). */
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
 * Tek sayfa A4 Yatay NATO DIANA Quad Chart PDF üretir (KESİNLİKLE 1 SAYFA).
 * Gerçek TRL kanıtı ve SBOM metrikleriyle doldurulur; doğrulanmamış TRL 5+ iddia edilmez.
 */
export async function buildNatoQuadChartPdf(
  ctx: BaseContext,
  opts: QuadChartOptions = {}
): Promise<Uint8Array> {
  const now = opts.now ?? ctx.now();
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

  // Üst şerit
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
    : 'Küresel Denizcilik Koridoru';
  const sub = `Öz Değerlendirme: TRL ${trl.claimed} · Çevrimdışı Deterministik Karar Çekirdeği · ${routeLabel} · ${now.toISOString().slice(0, 10)}`;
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

  // 2×2 Quad Izgarası (tam 1 sayfaya sığar)
  const topY = A4_LANDSCAPE_H - M - logoH - 14;
  const bottomY = M + 22;
  const gap = 12;
  const qW = (A4_LANDSCAPE_W - 2 * M - gap) / 2;
  const qH = (topY - bottomY - gap) / 2;

  const opt = ctx.evalBundle?.optimization;
  const sbom = opts.sbomSummary;
  const ev = opts.trlEvidence;

  const q1 = [
    'Denizcilik ve kritik kıyı operasyonlarında parçalı veri, kopuk bağlantı ve tahmin hatası operasyonel risk yaratır.',
    'Sığ su emniyeti (UKC/squat), boğaz trafiği, liman dönüş kuyrukları ve yakıt/emisyon kararları deterministik kanıt gerektirir.',
    'İkili kullanım (Dual-Use): sivil yolcu/RoPax hatları ile sahil güvenlik, insani yardım ve lojistik sevk güvenliği aynı çekirdeği paylaşır.',
    'Tam çevrimdışı (air-gapped) çalışma zorunluluğu — dış bulut servisine bağımlı olmadan köprüüstünde anlık karar üretimi.',
  ];

  const q2 = [
    `Mevcut Olgunluk: TRL ${trl.claimed} (Öz Değerlendirme — ${ev ? `${ev.testCases} otomatik test, ${ev.engineFiles} saf motor` : 'depo taraması'}).`,
    ev?.lastRun
      ? `Son doğrulama koşusu: ${ev.lastRun.passed}/${ev.lastRun.total} test geçti (${ev.lastRun.atIso.slice(0, 10)}).`
      : 'TRL 5+ (saha pilotu) henüz yapılmadığı için iddia edilmemektedir.',
    'Sıfır halüsinasyon mimarisi: her sayısal çıktı formül + girdi + kaynak güven puanıyla tıklanabilir hesaplama kanıtı sunar.',
    sbom
      ? `CycloneDX 1.5 SBOM: ${sbom.total} bileşen (npm ${sbom.npm}, Cargo ${sbom.cargo}; lisans kapsamı ${sbom.withLicense}/${sbom.total}).`
      : 'CycloneDX 1.5 SBOM (npm + Cargo) veri odasına dahil edilir.',
    'Veri egemenliği: yerel depolama, imzalı seyir defteri ve SHA-256 doğrulamalı kurul / veri odası paketleri.',
  ];

  const q3 = [
    `Aktif koridor (${routeLabel}) yıllık net gelir modeli: ${fmtEur(ctx.commercial.annualTotalNetRevenueEur)} · bakım: ${fmtEur(ctx.maintenance.totalAnnualMaintenanceEur)}.`,
    opt
      ? `Günlük net işletme marjı: ${fmtEur(opt.dailyNetOperatingMarginEur)} · başa-baş doluluk: ${fmtPct(opt.breakevenLoadFactorPct, 1)}.`
      : '6 kanallı gelir, 52 haftalık nakit şelalesi, 10 yıllık NPV/IRR ve kur hedge analizi tek platformda.',
    'Operasyonel hazırlık: tek tıkla IMO FAL 1–7 Liman Ziyareti Dosyası, STCW dinlenme denetimi ve SOPEP/SAR/LOF acil eylem kartları.',
    'Regülasyon uyumu: AB ETS, IMO CII 2026–2035 yörüngesi, AB 1177/2010 yolcu hakları ve IACS klas takvimi.',
  ];

  const q4 = [
    'Ay 1–3 (TRL 4→5 hazırlık): 2 sivil feribot/RoPax işletmecisiyle canlı AIS/yakıt akışı üzerinde gölge (shadow) pilot.',
    'Ay 4–6 (Saha Doğrulama): Liman otoritesi / acente FAL 1–7 entegrasyonu ve bağımsız siber güvenlik / SBOM denetimi.',
    'Ay 7–9 (İkili Kullanım Testi): Çevrimdışı (air-gapped) köprüüstü donanımında SAR/diversion tatbikat doğrulaması.',
    'Ay 10–12 (Ölçekleme): Doğu Akdeniz ve Kuzey Avrupa koridorlarına ticari kurulum; NATO DIANA test merkezi doğrulaması.',
    'Aranan destek: NATO DIANA hızlandırıcı hibesi, saha test erişimi ve bağımsız TRL 5 sertifikasyon sponsorluğu.',
  ];

  drawQuadBox(page, M, bottomY + qH + gap, qW, qH, '1. OPERASYONEL PROBLEM & İKİLİ KULLANIM İHTİYACI', q1, regular, bold);
  drawQuadBox(page, M + qW + gap, bottomY + qH + gap, qW, qH, '2. TEKNİK ÇÖZÜM, TRL KANITI & SBOM GÜVENCESİ', q2, regular, bold);
  drawQuadBox(page, M, bottomY, qW, qH, '3. TİCARİ ETKİ & DENİZCİLİK HAZIRLIĞI', q3, regular, bold);
  drawQuadBox(page, M + qW + gap, bottomY, qW, qH, '4. 12 AYLIK YOL HARİTASI & PİLOT HEDEFİ', q4, regular, bold);

  // Alt bilgi
  page.drawLine({ start: { x: M, y: M + 14 }, end: { x: A4_LANDSCAPE_W - M, y: M + 14 }, thickness: 0.5, color: LINE() });
  page.drawText('CAELUS OS · Tek Sayfa NATO DIANA Quad Chart · Öz değerlendirme metrikleri depo kanıtından türetilmiştir.', {
    x: M,
    y: M + 3,
    size: 7.5,
    font: regular,
    color: BRASS(),
  });
  const pgLabel = 'Sayfa 1 / 1';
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
 * Lloyd's 5-Dakikalık Yönetici Sunumu (5 slayt, A4 Yatay PDF, her sayfada CAELUS logosu).
 */
export async function buildLloydsPitchPdf(
  ctx: BaseContext,
  opts: QuadChartOptions = {}
): Promise<Uint8Array> {
  const now = opts.now ?? ctx.now();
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

  doc.setTitle("CAELUS OS — Lloyd's 5-Dakikalık Yönetici Sunumu");
  doc.setAuthor('CAELUS OS');
  doc.setCreationDate(now);

  const trl = assessTrl(opts.trlEvidence ?? null);
  const opt = ctx.evalBundle?.optimization;
  const routeLabel = ctx.route
    ? `${ctx.route.origin.name} → ${ctx.route.destination.name} (${ctx.route.totalDistanceNm} NM)`
    : 'Örnek Deniz Koridoru';

  const slides: { title: string; subtitle: string; points: string[] }[] = [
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
      subtitle: '≥%85 açık 3B deniz haritası üzerinde Bloomberg/Linear netliğinde kurumsal arayüz',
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
  ];

  const M = 42;
  const logoH = 26;
  const logoW = logoH * CAELUS_LOGO_ASPECT;
  slides.forEach((sl, idx) => {
    const page = doc.addPage([A4_LANDSCAPE_W, A4_LANDSCAPE_H]);
    page.drawImage(logo, { x: M, y: A4_LANDSCAPE_H - M - logoH, width: logoW, height: logoH });
    const hdr = "CAELUS OS · Lloyd's 5-Dakikalık Yönetici Sunumu";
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
    const pg = `Slayt ${idx + 1} / ${slides.length}`;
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
/*  Etkileşimli Ekran Bileşeni (NATO DIANA + Lloyd's Pitch + M&A Veri Odası)  */
/* -------------------------------------------------------------------------- */

export const NatoQuadChartPdf: React.FC<{ fontLoader?: FontLoader }> = ({ fontLoader }) => {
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
  const sbomSummary = sbom ? summarizeSbom(sbom) : null;
  const prov = modelProvenance('NATO DIANA / Yatırımcı Veri Odası Paketi', now, trlEv ? 92 : 70);

  const runExport = async (kind: 'quad' | 'pitch' | 'dataroom') => {
    setBusy(kind);
    setError(null);
    setStatus('Belge paketi oluşturuluyor…');
    try {
      const dateStr = ctx.now().toISOString().slice(0, 10);
      if (kind === 'quad') {
        const bytes = await buildNatoQuadChartPdf(ctx, {
          fontLoader,
          trlEvidence: trlEv,
          sbomSummary,
          now: ctx.now(),
        });
        downloadBytes(bytes, `CAELUS_NATO_DIANA_Quad_Chart_${dateStr}.pdf`, MIME.pdf);
        setStatus('Tek sayfa A4 NATO DIANA Quad Chart PDF indirildi.');
      } else if (kind === 'pitch') {
        const bytes = await buildLloydsPitchPdf(ctx, {
          fontLoader,
          trlEvidence: trlEv,
          sbomSummary,
          now: ctx.now(),
        });
        downloadBytes(bytes, `CAELUS_Lloyds_5Dk_Pitch_${dateStr}.pdf`, MIME.pdf);
        setStatus("Lloyd's 5-Dakikalık Yönetici Sunumu PDF indirildi.");
      } else {
        const { buildMaDataRoomZip } = await import('./MaDataRoomPackager');
        const room = await buildMaDataRoomZip(ctx, {
          fontLoader,
          trlEvidence: trlEv,
          sbom,
          now: ctx.now(),
        });
        downloadBytes(room.zip, `CAELUS_MA_Veri_Odasi_${dateStr}.zip`, MIME.zip);
        setStatus(`M&A Veri Odası ZIP indirildi (${room.files.length} dosya, SHA-256 doğrulamalı).`);
      }
    } catch {
      setError('Dışa aktarım sırasında hata oluştu. Lütfen tekrar deneyin.');
      setStatus('');
    } finally {
      setBusy(null);
    }
  };

  return (
    <ScreenRoot testId="screen-nato-dataroom">
      <Section
        title="NATO DIANA Quad Chart, Lloyd's Pitch ve M&A Veri Odası"
        subtitle="Gerçek depo TRL kanıtı, CycloneDX SBOM ve canlı formüllü finans modeli tek pakette"
        right={<Pill tone="info">TRL {trl.claimed} (Öz Değerlendirme)</Pill>}
      >
        <Note>{trl.basisTr}</Note>
        <Kpis
          items={[
            {
              labelTr: 'Teknik olgunluk (TRL)',
              value: `TRL ${trl.claimed}`,
              sub: trlEv ? `${trlEv.testCases} test · ${trlEv.engineFiles} motor` : 'Kanıt dosyası bekleniyor',
            },
            {
              labelTr: 'SBOM bileşen sayısı',
              value: sbomSummary ? String(sbomSummary.total) : 'Hazır değil',
              sub: sbomSummary ? `npm ${sbomSummary.npm} · Cargo ${sbomSummary.cargo}` : 'Derleme betiğiyle üretilir',
            },
          ]}
        />
        <FreshnessBadge
          provenance={prov}
          evidence={{
            titleTr: 'TRL ve SBOM kanıt özeti',
            formulaTr: 'TRL 4 = ≥20 otomatik test + son koşu 0 hata · TRL 5 = gerçek saha pilotu (henüz yapılmadı)',
            inputs: trl.levels.map((l) => ({
              labelTr: `TRL ${l.level} — ${l.titleTr}`,
              value: l.met ? 'Karşılandı' : 'Henüz değil',
            })),
            resultLabelTr: 'Raporlanan seviye',
            resultValue: `TRL ${trl.claimed}`,
            basisTr: trl.basisTr,
          }}
        />
      </Section>

      <Section title="Tek tıkla dışa aktar">
        <div className="cx-stack-sm">
          <button
            type="button"
            className="cx-btn primary"
            data-testid="download-quad-chart-btn"
            disabled={busy !== null}
            onClick={() => runExport('quad')}
          >
            {busy === 'quad' ? 'Hazırlanıyor…' : 'NATO DIANA Quad Chart İndir (Tek A4 PDF)'}
          </button>
          <button
            type="button"
            className="cx-btn"
            data-testid="download-pitch-btn"
            disabled={busy !== null}
            onClick={() => runExport('pitch')}
          >
            {busy === 'pitch' ? 'Hazırlanıyor…' : "Lloyd's 5-Dakikalık Pitch İndir (5 Slayt PDF)"}
          </button>
          <button
            type="button"
            className="cx-btn"
            data-testid="download-dataroom-btn"
            disabled={busy !== null}
            onClick={() => runExport('dataroom')}
          >
            {busy === 'dataroom' ? 'Hazırlanıyor…' : 'M&A / Yatırımcı / Hibe Veri Odası İndir (ZIP)'}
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

      <Section title="Veri odası klasör yapısı (ZIP)">
        <ul className="cx-note" style={{ paddingLeft: 16, margin: 0 }}>
          <li>00_INDEX_MANIFEST.json — Tüm dosyaların SHA-256 bütünlük özetleri</li>
          <li>01_Executive/ — CAELUS Logolu Kurul Paketi (PDF + HTML)</li>
          <li>02_Financial_Model/ — Canlı formüllü Excel finans modeli (.xlsx)</li>
          <li>03_Defence_Grant/ — Tek A4 NATO DIANA Quad Chart + Lloyd&apos;s 5-Dk Pitch</li>
          <li>04_Compliance_Tech/ — CycloneDX 1.5 SBOM + TRL kanıt dosyası + Dizin notu</li>
        </ul>
      </Section>
    </ScreenRoot>
  );
};
