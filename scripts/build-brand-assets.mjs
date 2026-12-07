#!/usr/bin/env node
/**
 * CAELUS OS — Logo & Marka Varlık Otomasyonu (public/brand/ + src/brand/caelusLogo.ts)
 * Tek kaynaklı resmi 3-hilal vektör ambleminden (public/brand/caelus-logo.svg) otomatik üretir:
 *  - Favicon paketi: favicon.svg, favicon-16x16.png, favicon-32x32.png, favicon-48x48.png, favicon.ico, apple-touch-icon.png
 *  - PWA ikon paketi: caelus-pwa-192.png, caelus-pwa-512.png, caelus-pwa-maskable-512.png + public/manifest.webmanifest
 *  - ECDIS Köprüüstü varyantları: caelus-logo-day.{svg,png}, caelus-logo-dusk.{svg,png}, caelus-logo-night.{svg,png}
 *  - PDF / HTML Rapor Anteti: caelus-report-letterhead.{svg,png}, caelus-report-letterhead-dark.svg
 *  - PDF gömülü modül: src/brand/caelusLogo.ts + src/brand/caelus-logo.png
 */
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const brandDir = path.join(root, 'public', 'brand');
fs.mkdirSync(brandDir, { recursive: true });
fs.mkdirSync(path.join(root, 'src', 'brand'), { recursive: true });

if (process.argv.includes('--verify')) {
  const manifestFile = path.join(brandDir, 'brand_manifest.json');
  const pwaFile = path.join(root, 'public', 'manifest.webmanifest');
  const logoTsFile = path.join(root, 'src', 'brand', 'caelusLogo.ts');
  for (const requiredFile of [manifestFile, pwaFile, logoTsFile]) {
    if (!fs.existsSync(requiredFile)) {
      console.error(`[BRAND VERIFY FAIL] Eksik dosya: ${requiredFile}`);
      process.exit(1);
    }
  }
  const parsed = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const assets = Array.isArray(parsed.assets) ? parsed.assets : [];
  if (assets.length === 0) {
    console.error('[BRAND VERIFY FAIL] brand_manifest.json içinde varlık kaydı yok.');
    process.exit(1);
  }
  for (const item of assets) {
    const abs = path.join(root, item.file);
    if (!fs.existsSync(abs)) {
      console.error(`[BRAND VERIFY FAIL] Varlık bulunamadı: ${item.file}`);
      process.exit(1);
    }
    const bytes = fs.readFileSync(abs);
    const actualSha = crypto.createHash('sha256').update(bytes).digest('hex');
    if (actualSha !== item.sha256) {
      console.error(`[BRAND VERIFY FAIL] SHA-256 uyuşmazlığı: ${item.file} (${actualSha} !== ${item.sha256})`);
      process.exit(1);
    }
  }
  console.log(`[BRAND VERIFY OK] ${assets.length} marka varlığı SHA-256 ile doğrulandı.`);
  process.exit(0);
}

const EDGE_OR_CHROME = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
]
  .filter(Boolean)
  .find((p) => fs.existsSync(p));

// Resmi CAELUS 3-Hilal Vektör Amblemi (public/brand/caelus-logo.svg kaynağından okunur)
const OFFICIAL_SVG = fs.readFileSync(path.join(brandDir, 'caelus-logo.svg'), 'utf8');

// Kaynak SVG içindeki resmi 3 hilal <path d="..."> dizilerini birebir çıkar
const pathMatches = [...OFFICIAL_SVG.matchAll(/d="([^"]+)"/g)].map((m) => m[1]);
if (pathMatches.length < 3) {
  throw new Error('public/brand/caelus-logo.svg içinde resmi 3-hilal vektör yolları bulunamadı.');
}
const [CRESCENT_OUTER_D, CRESCENT_MIDDLE_D, CRESCENT_INNER_D] = pathMatches;

function buildEmblemSvg({
  size = 256,
  gradId = 'caelusBg',
  bgCenter = '#071622',
  bgEdge = '#030A0E',
  ringStroke = '#B4996F',
  outerFill = '#0C539B',
  middleFill = '#B4996F',
  innerFill = '#E5CE9F',
  ariaLabel = 'CAELUS Resmi Amblemi',
  maskableSafePadding = false,
}) {
  const innerTransform = maskableSafePadding
    ? ' transform="translate(28.16 28.16) scale(0.78)"'
    : '';
  const fullBleedRect = maskableSafePadding
    ? `<rect width="256" height="256" fill="${bgEdge}" />\n  `
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="${size}" height="${size}" role="img" aria-label="${ariaLabel}">
  <defs>
    <radialGradient id="${gradId}" cx="50%" cy="45%" r="58%">
      <stop offset="0%" stop-color="${bgCenter}" />
      <stop offset="100%" stop-color="${bgEdge}" />
    </radialGradient>
  </defs>
  ${fullBleedRect}<g${innerTransform}>
    <circle cx="128" cy="128" r="122" fill="url(#${gradId})" />
    <circle cx="128" cy="128" r="118" fill="none" stroke="${ringStroke}" stroke-opacity="0.76" stroke-width="6" />
    <path d="${CRESCENT_OUTER_D}" fill="${outerFill}" />
    <path d="${CRESCENT_MIDDLE_D}" fill="${middleFill}" />
    <path d="${CRESCENT_INNER_D}" fill="${innerFill}" />
  </g>
</svg>\n`;
}

// 1. Köprüüstü ECDIS Varyantları (Gündüz, Alacakaranlık, Kırmızı-Amber Gece Görüşü)
const SVG_DAY = buildEmblemSvg({
  gradId: 'caelusDayBg',
  bgCenter: '#0D2231',
  bgEdge: '#061520',
  ringStroke: '#B4996F',
  outerFill: '#0C539B',
  middleFill: '#B4996F',
  innerFill: '#E5CE9F',
  ariaLabel: 'CAELUS Kurumsal Gündüz Amblemi',
});

const SVG_DUSK = buildEmblemSvg({
  gradId: 'caelusDuskBg',
  bgCenter: '#071622',
  bgEdge: '#030A0E',
  ringStroke: '#B4996F',
  outerFill: '#0C539B',
  middleFill: '#B4996F',
  innerFill: '#E5CE9F',
  ariaLabel: 'CAELUS Alacakaranlık Amblemi',
});

const SVG_NIGHT = buildEmblemSvg({
  gradId: 'caelusNightBg',
  bgCenter: '#160806',
  bgEdge: '#050202',
  ringStroke: '#C87D4B',
  outerFill: '#8F2916',
  middleFill: '#C87D4B',
  innerFill: '#E59F68',
  ariaLabel: 'CAELUS Köprüüstü Gece Görüşü Amblemi',
});

const SVG_MASKABLE = buildEmblemSvg({
  size: 512,
  gradId: 'caelusMaskableBg',
  bgCenter: '#071622',
  bgEdge: '#030A0E',
  ringStroke: '#B4996F',
  outerFill: '#0C539B',
  middleFill: '#B4996F',
  innerFill: '#E5CE9F',
  ariaLabel: 'CAELUS Uygulama Simgesi',
  maskableSafePadding: true,
});

const SVG_FAVICON = buildEmblemSvg({
  size: 64,
  gradId: 'caelusFavBg',
  bgCenter: '#081A28',
  bgEdge: '#030A0E',
  ringStroke: '#E5CE9F',
  outerFill: '#0C539B',
  middleFill: '#B4996F',
  innerFill: '#E5CE9F',
  ariaLabel: 'CAELUS Sekme Simgesi',
});

// 2. PDF / HTML Rapor Antet SVG'leri (Açık Kağıt Baskı ve Koyu Yönetici Görünümü)
function buildReportLetterheadSvg({ darkTheme = false }) {
  const titleColor = darkTheme ? '#E5CE9F' : '#0B1F33';
  const subColor = darkTheme ? '#ACACAC' : '#3C4F62';
  const metaColor = darkTheme ? '#B4996F' : '#7A623B';
  const bgRect = darkTheme ? '<rect width="840" height="116" rx="10" fill="#030A0E" />' : '';
  const innerEmblem = SVG_DUSK
    .replace(/<svg[^>]*>/, '')
    .replace('</svg>', '')
    .replace(/caelusDuskBg/g, darkTheme ? 'caelusLhDark' : 'caelusLhPrint');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 116" width="840" height="116" role="img" aria-label="CAELUS Resmi Rapor Anteti">
  ${bgRect}
  <g transform="translate(14, 12) scale(0.328125)">
    ${innerEmblem}
  </g>
  <text x="114" y="54" font-family="'Cormorant Garamond', Georgia, 'Times New Roman', serif" font-size="38" font-weight="700" letter-spacing="6" fill="${titleColor}">CAELUS</text>
  <text x="116" y="77" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-size="12.5" font-weight="600" letter-spacing="1.4" fill="${subColor}">KÜRESEL DENİZCİLİK KARAR, ROTA VE FİLO FİZİBİLİTE SİSTEMİ</text>
  <text x="824" y="52" text-anchor="end" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-size="11" font-weight="700" letter-spacing="1.1" fill="${metaColor}">KURUMSAL DENİZCİLİK ANTETİ</text>
  <text x="824" y="74" text-anchor="end" font-family="'JetBrains Mono', Consolas, monospace" font-size="10.5" fill="${subColor}">IMO • IACS • UN/LOCODE • SOLAS DOĞRULAMALI</text>
  <line x1="14" y1="104" x2="826" y2="104" stroke="#0C539B" stroke-width="2.2" />
  <line x1="14" y1="109" x2="826" y2="109" stroke="#B4996F" stroke-width="1" stroke-opacity="0.85" />
</svg>\n`;
}

const SVG_LETTERHEAD_PRINT = buildReportLetterheadSvg({ darkTheme: false });
const SVG_LETTERHEAD_DARK = buildReportLetterheadSvg({ darkTheme: true });

// PDF Kit yatay kilitli logo (src/brand/caelusLogo.ts uyumluluğu korunur)
const MARK_PDF = OFFICIAL_SVG
  .replace(/<svg[^>]*>/, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="96" height="96">')
  .replace(/id="caelusCoreBg"/g, 'id="caelusCoreBgPdf"')
  .replace(/url\(#caelusCoreBg\)/g, 'url(#caelusCoreBgPdf)');
const INNER_PDF = MARK_PDF.replace(/<svg[^>]*>/, '').replace('</svg>', '');
const LOCKUP_PDF = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 96" width="420" height="96">
  <g transform="scale(0.375)">${INNER_PDF}</g>
  <text x="116" y="62" font-family="Georgia, 'Times New Roman', serif" font-size="46" font-weight="700" letter-spacing="7" fill="#0B1F33">CAELUS</text>
</svg>`;

/**
 * PNG karelerinden standart çok-çözünürlüklü Windows/Tarayıcı .ICO ikili konteyneri üretir.
 */
function packMultiSizeIco(pngFrames) {
  const count = pngFrames.length;
  const headerSize = 6 + count * 16;
  let offset = headerSize;
  const header = Buffer.alloc(headerSize);

  header.writeUInt16LE(0, 0);     // Reserved = 0
  header.writeUInt16LE(1, 2);     // Type = 1 (ICO)
  header.writeUInt16LE(count, 4); // Image count

  pngFrames.forEach((frame, idx) => {
    const pos = 6 + idx * 16;
    header.writeUInt8(frame.size >= 256 ? 0 : frame.size, pos);
    header.writeUInt8(frame.size >= 256 ? 0 : frame.size, pos + 1);
    header.writeUInt8(0, pos + 2);  // Palette
    header.writeUInt8(0, pos + 3);  // Reserved
    header.writeUInt16LE(1, pos + 4); // Color planes
    header.writeUInt16LE(32, pos + 6); // Bits per pixel (RGBA)
    header.writeUInt32LE(frame.bytes.length, pos + 8);
    header.writeUInt32LE(offset, pos + 12);
    offset += frame.bytes.length;
  });

  return Buffer.concat([header, ...pngFrames.map((f) => f.bytes)]);
}

// SVG dosyalarını diske yaz
const svgWrites = [
  ['favicon.svg', SVG_FAVICON],
  ['caelus-logo-day.svg', SVG_DAY],
  ['caelus-logo-dusk.svg', SVG_DUSK],
  ['caelus-logo-night.svg', SVG_NIGHT],
  ['caelus-report-letterhead.svg', SVG_LETTERHEAD_PRINT],
  ['caelus-report-letterhead-dark.svg', SVG_LETTERHEAD_DARK],
];

for (const [filename, content] of svgWrites) {
  fs.writeFileSync(path.join(brandDir, filename), content, 'utf8');
}

if (!EDGE_OR_CHROME) {
  throw new Error('SVG -> PNG rasterizasyonu için yerel Edge veya Chrome tarayıcısı bulunamadı.');
}

const browser = await puppeteer.launch({ executablePath: EDGE_OR_CHROME, headless: true });
const page = await browser.newPage();

async function renderSvgToPngBuffer(svgMarkup, width, height, scale = 1) {
  await page.setViewport({ width, height, deviceScaleFactor: scale });
  const scaledSvg = svgMarkup
    .replace(/width="[^"]*"/, `width="${width}"`)
    .replace(/height="[^"]*"/, `height="${height}"`);
  await page.setContent(
    `<!doctype html><html><body style="margin:0;padding:0;overflow:hidden;background:transparent">${scaledSvg}</body></html>`,
    { waitUntil: 'load' }
  );
  const shot = await page.screenshot({
    omitBackground: true,
    clip: { x: 0, y: 0, width, height },
  });
  return Buffer.from(shot);
}

const png16 = await renderSvgToPngBuffer(SVG_FAVICON, 16, 16, 1);
const png32 = await renderSvgToPngBuffer(SVG_FAVICON, 32, 32, 1);
const png48 = await renderSvgToPngBuffer(SVG_FAVICON, 48, 48, 1);
const png180 = await renderSvgToPngBuffer(SVG_DUSK, 180, 180, 1);
const png192 = await renderSvgToPngBuffer(SVG_DUSK, 192, 192, 1);
const png512 = await renderSvgToPngBuffer(SVG_DUSK, 512, 512, 1);
const pngMaskable512 = await renderSvgToPngBuffer(SVG_MASKABLE, 512, 512, 1);
const pngLogo256 = await renderSvgToPngBuffer(SVG_DUSK, 256, 256, 1);
const pngDay256 = await renderSvgToPngBuffer(SVG_DAY, 256, 256, 1);
const pngDusk256 = pngLogo256;
const pngNight256 = await renderSvgToPngBuffer(SVG_NIGHT, 256, 256, 1);
const pngLetterhead = await renderSvgToPngBuffer(SVG_LETTERHEAD_PRINT, 840, 116, 2);
const pngPdfLockup = await renderSvgToPngBuffer(LOCKUP_PDF, 420, 96, 3);

await browser.close();

const icoBuffer = packMultiSizeIco([
  { size: 16, bytes: png16 },
  { size: 32, bytes: png32 },
  { size: 48, bytes: png48 },
]);

const binaryWrites = [
  ['favicon-16x16.png', png16],
  ['favicon-32x32.png', png32],
  ['favicon-48x48.png', png48],
  ['favicon.ico', icoBuffer],
  ['apple-touch-icon.png', png180],
  ['caelus-pwa-192.png', png192],
  ['caelus-pwa-512.png', png512],
  ['caelus-pwa-maskable-512.png', pngMaskable512],
  ['caelus-logo.png', pngLogo256],
  ['caelus-logo-day.png', pngDay256],
  ['caelus-logo-dusk.png', pngDusk256],
  ['caelus-logo-night.png', pngNight256],
  ['caelus-report-letterhead.png', pngLetterhead],
];

for (const [filename, buf] of binaryWrites) {
  fs.writeFileSync(path.join(brandDir, filename), buf);
}

// PWA Web Uygulama Bildirgesi (public/manifest.webmanifest)
const pwaManifest = {
  name: 'CAELUS — Küresel Denizcilik Komuta, Harita ve Fizibilite Sistemi',
  short_name: 'CAELUS',
  description: 'Deterministik denizcilik rota, emniyet, filo mühendisliği ve fizibilite platformu.',
  lang: 'tr',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'any',
  background_color: '#030A0E',
  theme_color: '#030A0E',
  icons: [
    {
      src: '/brand/caelus-pwa-192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/brand/caelus-pwa-512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/brand/caelus-pwa-maskable-512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
};
fs.writeFileSync(
  path.join(root, 'public', 'manifest.webmanifest'),
  JSON.stringify(pwaManifest, null, 2),
  'utf8'
);

// PDF Kit gömülü logo modülü (src/brand/caelusLogo.ts)
fs.writeFileSync(path.join(root, 'src', 'brand', 'caelus-logo.png'), pngPdfLockup);
const b64 = pngPdfLockup.toString('base64');
const ts = `/* Otomatik üretildi: scripts/build-brand-assets.mjs — elle düzenlemeyin. */
export const CAELUS_LOGO_SVG = ${JSON.stringify(LOCKUP_PDF)};
export const CAELUS_MARK_SVG = ${JSON.stringify(MARK_PDF)};
export const CAELUS_LETTERHEAD_SVG = ${JSON.stringify(SVG_LETTERHEAD_PRINT)};
export const CAELUS_LETTERHEAD_DARK_SVG = ${JSON.stringify(SVG_LETTERHEAD_DARK)};
export const CAELUS_ECDIS_LOGO_PATHS = {
  day: '/brand/caelus-logo-day.svg',
  dusk: '/brand/caelus-logo-dusk.svg',
  night: '/brand/caelus-logo-night.svg',
} as const;
/** 1260×288 px, saydam arka plan, koyu lacivert yazı (açık zeminli belgeler için). */
export const CAELUS_LOGO_PNG_BASE64 = '${b64}';
export const CAELUS_LOGO_ASPECT = 420 / 96;

export function caelusLogoPngBytes(): Uint8Array {
  const bin = atob(CAELUS_LOGO_PNG_BASE64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
`;
fs.writeFileSync(path.join(root, 'src', 'brand', 'caelusLogo.ts'), ts, 'utf8');

// Marka varlık manifesti (SHA-256 doğrulamalı)
const allBrandFiles = fs
  .readdirSync(brandDir)
  .filter((f) => f !== 'brand_manifest.json')
  .sort();

const brandManifest = {
  generatedBy: 'scripts/build-brand-assets.mjs',
  sourceLogo: 'public/brand/caelus-logo.svg',
  pwaManifest: 'public/manifest.webmanifest',
  assets: allBrandFiles.map((file) => {
    const full = path.join(brandDir, file);
    const bytes = fs.readFileSync(full);
    return {
      file: `public/brand/${file}`,
      bytes: bytes.length,
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    };
  }),
};
fs.writeFileSync(
  path.join(brandDir, 'brand_manifest.json'),
  JSON.stringify(brandManifest, null, 2),
  'utf8'
);

console.log(
  `[BRAND OK] ${brandManifest.assets.length} marka varlığı üretildi (favicon.ico, 192/512 PWA, ECDIS gündüz/alacakaranlık/gece, rapor anteti).`
);
