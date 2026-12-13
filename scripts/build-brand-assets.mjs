#!/usr/bin/env node
/**
 * CAELUS OS — Logo & Marka Varlık Otomasyonu (public/brand/ + src/brand/caelusLogo.ts)
 * Tek kaynaklı "Büyük Daire" amblemini (pusula çerçevesi içinde küre ve iki liman arası büyük daire rotası)
 * bu dosyadaki geometriden üretir; public/brand/caelus-logo.svg de buradan yazılır:
 *  - Favicon paketi: favicon.svg, favicon-16x16.png, favicon-32x32.png, favicon-48x48.png, favicon.ico, apple-touch-icon.png
 *  - PWA ikon paketi: caelus-pwa-192.png, caelus-pwa-512.png, caelus-pwa-maskable-512.png + public/manifest.webmanifest
 *  - ECDIS Köprüüstü varyantları: caelus-logo-day.{svg,png}, caelus-logo-dusk.{svg,png}, caelus-logo-night.{svg,png}
 *  - PDF / HTML Rapor Anteti: caelus-report-letterhead.{svg,png}, caelus-report-letterhead-dark.svg
 *  - PDF gömülü modül: src/brand/caelusLogo.ts + src/brand/caelus-logo.png
 */
import { execFileSync } from 'node:child_process';
import os from 'node:os';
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

// CAELUS "Büyük Daire" amblemi (256×256 viewBox, merkez 128):
// küre çemberi, meridyen elipsi, ekvator ve iki liman arasında pirinç büyük daire rotası.
const GLOBE_R = 80;
const ROUTE_D = 'M 68 170 Q 123.6 50.2 192.4 88';
const ROUTE_ORIGIN = { x: 68, y: 170 };
const ROUTE_DEST = { x: 192.4, y: 88 };

const COMPASS_TICKS_FULL = `
    <g stroke="__CARDINAL__" stroke-linecap="square">
      <line x1="128" y1="6" x2="128" y2="17" stroke-width="1.8" />
      <line x1="128" y1="239" x2="128" y2="250" stroke-width="1.8" />
      <line x1="6" y1="128" x2="17" y2="128" stroke-width="1.8" />
      <line x1="239" y1="128" x2="250" y2="128" stroke-width="1.8" />
    </g>
    <g stroke="__MINOR__" stroke-opacity="0.62" stroke-width="1.1" stroke-linecap="square">
      <line x1="188.5" y1="23.2" x2="185.5" y2="28.4" />
      <line x1="232.8" y1="67.5" x2="227.6" y2="70.5" />
      <line x1="232.8" y1="188.5" x2="227.6" y2="185.5" />
      <line x1="188.5" y1="232.8" x2="185.5" y2="227.6" />
      <line x1="67.5" y1="232.8" x2="70.5" y2="227.6" />
      <line x1="23.2" y1="188.5" x2="28.4" y2="185.5" />
      <line x1="23.2" y1="67.5" x2="28.4" y2="70.5" />
      <line x1="67.5" y1="23.2" x2="70.5" y2="28.4" />
    </g>`;

const COMPASS_TICKS_COMPACT = `
    <g stroke="__CARDINAL__" stroke-linecap="square">
      <line x1="128" y1="8" x2="128" y2="22" stroke-width="4" />
      <line x1="128" y1="234" x2="128" y2="248" stroke-width="4" />
      <line x1="8" y1="128" x2="22" y2="128" stroke-width="4" />
      <line x1="234" y1="128" x2="248" y2="128" stroke-width="4" />
    </g>`;

function buildEmblemSvg({
  size = 256,
  gradId = 'caelusBg',
  bgCenter = '#0F2B4C',
  bgMid = '#071729',
  bgEdge = '#040B14',
  ringStart = '#F5E7C6',
  ringMid = '#C4A66F',
  ringEnd = '#83673D',
  innerRingStroke = '#C4A66F',
  cardinalTickColor = '#EBD8AC',
  minorTickColor = '#C4A66F',
  outerStart = '#F2F5FA',
  outerMid = '#D5DEEA',
  outerEnd = '#A9B8CC',
  middleStart = '#F5E7C6',
  middleMid = '#C4A66F',
  middleEnd = '#83673D',
  innerStart = '#FCF3DC',
  innerEnd = '#BFA068',
  ariaLabel = 'CAELUS Official Emblem',
  maskableSafePadding = false,
  opticalSmall = false,
}) {
  const innerTransform = maskableSafePadding
    ? ' transform="translate(28.16 28.16) scale(0.78)"'
    : '';
  const fullBleedRect = maskableSafePadding
    ? `<rect width="256" height="256" fill="${bgEdge}" />\n  `
    : '';
  const outerStrokeW = opticalSmall ? '5.5' : '2.2';
  const globeW = opticalSmall ? 13 : 7;
  const routeW = opticalSmall ? 18 : 11;
  const globeMarkup = [
    `<circle class="caelus-globe" cx="128" cy="128" r="${GLOBE_R}" fill="none" stroke="url(#${gradId}Outer)" stroke-width="${globeW}" />`,
    opticalSmall
      ? ''
      : `<ellipse cx="128" cy="128" rx="34" ry="${GLOBE_R}" fill="none" stroke="url(#${gradId}Outer)" stroke-width="3.5" stroke-opacity="0.55" />
    <line x1="${128 - GLOBE_R}" y1="128" x2="${128 + GLOBE_R}" y2="128" stroke="url(#${gradId}Outer)" stroke-width="3.5" stroke-opacity="0.55" />`,
    `<path class="caelus-route" d="${ROUTE_D}" fill="none" stroke="url(#${gradId}Mid)" stroke-width="${routeW}" stroke-linecap="round" />`,
    `<circle cx="${ROUTE_ORIGIN.x}" cy="${ROUTE_ORIGIN.y}" r="${opticalSmall ? 15 : 10}" fill="url(#${gradId}Inner)" />`,
    `<circle cx="${ROUTE_DEST.x}" cy="${ROUTE_DEST.y}" r="${opticalSmall ? 17 : 13}" fill="${bgMid}" stroke="url(#${gradId}Inner)" stroke-width="${opticalSmall ? 9 : 6.5}" />`,
  ]
    .filter(Boolean)
    .join('\n    ');
  const ticksMarkup = (opticalSmall ? COMPASS_TICKS_COMPACT : COMPASS_TICKS_FULL)
    .replace(/__CARDINAL__/g, cardinalTickColor)
    .replace(/__MINOR__/g, minorTickColor);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="${size}" height="${size}" role="img" aria-label="${ariaLabel}">
  <defs>
    <radialGradient id="${gradId}" cx="46%" cy="38%" r="64%">
      <stop offset="0%" stop-color="${bgCenter}" />
      <stop offset="58%" stop-color="${bgMid}" />
      <stop offset="100%" stop-color="${bgEdge}" />
    </radialGradient>
    <linearGradient id="${gradId}Ring" x1="15%" y1="10%" x2="85%" y2="90%">
      <stop offset="0%" stop-color="${ringStart}" />
      <stop offset="48%" stop-color="${ringMid}" />
      <stop offset="100%" stop-color="${ringEnd}" />
    </linearGradient>
    <linearGradient id="${gradId}Outer" x1="20%" y1="10%" x2="80%" y2="90%">
      <stop offset="0%" stop-color="${outerStart}" />
      <stop offset="55%" stop-color="${outerMid}" />
      <stop offset="100%" stop-color="${outerEnd}" />
    </linearGradient>
    <linearGradient id="${gradId}Mid" x1="15%" y1="10%" x2="85%" y2="90%">
      <stop offset="0%" stop-color="${middleStart}" />
      <stop offset="48%" stop-color="${middleMid}" />
      <stop offset="100%" stop-color="${middleEnd}" />
    </linearGradient>
    <linearGradient id="${gradId}Inner" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${innerStart}" />
      <stop offset="100%" stop-color="${innerEnd}" />
    </linearGradient>
  </defs>
  ${fullBleedRect}<g${innerTransform}>
    <circle cx="128" cy="128" r="124" fill="url(#${gradId})" />
    <circle cx="128" cy="128" r="122" fill="none" stroke="url(#${gradId}Ring)" stroke-width="${outerStrokeW}" />
    ${opticalSmall ? '' : `<circle cx="128" cy="128" r="113" fill="none" stroke="${innerRingStroke}" stroke-opacity="0.34" stroke-width="1" />`}${ticksMarkup}
    ${globeMarkup}
  </g>
</svg>\n`;
}

// 1. Köprüüstü ECDIS Varyantları (Açık Zemin/Gündüz, Koyu/Alacakaranlık, Kırmızı-Amber Gece Görüşü)
const SVG_DAY = buildEmblemSvg({
  gradId: 'caelusDayBg',
  bgCenter: '#FFFFFF',
  bgMid: '#F4F7FB',
  bgEdge: '#E6EDF5',
  ringStart: '#00205B',
  ringMid: '#0F2B4C',
  ringEnd: '#040B14',
  innerRingStroke: '#00205B',
  cardinalTickColor: '#00205B',
  minorTickColor: '#5B6D82',
  outerStart: '#00205B',
  outerMid: '#0C4685',
  outerEnd: '#1B6BB8',
  middleStart: '#B99252',
  middleMid: '#9B753A',
  middleEnd: '#6E5125',
  innerStart: '#D8B67A',
  innerEnd: '#A68042',
  ariaLabel: 'CAELUS Corporate Light Emblem',
});

const SVG_DUSK = buildEmblemSvg({
  gradId: 'caelusDuskBg',
  bgCenter: '#0F2B4C',
  bgMid: '#071729',
  bgEdge: '#040B14',
  ariaLabel: 'CAELUS Corporate Dark Emblem',
});

const SVG_NIGHT = buildEmblemSvg({
  gradId: 'caelusNightBg',
  bgCenter: '#1D0A07',
  bgMid: '#100504',
  bgEdge: '#050202',
  ringStart: '#E8A571',
  ringMid: '#C87D4B',
  ringEnd: '#7B3E1D',
  innerRingStroke: '#C87D4B',
  cardinalTickColor: '#E8A571',
  minorTickColor: '#9C562C',
  outerStart: '#B5381E',
  outerMid: '#8F2916',
  outerEnd: '#4F140A',
  middleStart: '#E8A571',
  middleMid: '#C87D4B',
  middleEnd: '#854B24',
  innerStart: '#F5C498',
  innerEnd: '#C98350',
  ariaLabel: 'CAELUS Bridge Night-Vision Emblem',
});

const SVG_MASKABLE = buildEmblemSvg({
  size: 512,
  gradId: 'caelusMaskableBg',
  bgCenter: '#0F2B4C',
  bgMid: '#071729',
  bgEdge: '#040B14',
  ariaLabel: 'CAELUS Application Icon',
  maskableSafePadding: true,
});

const SVG_FAVICON = buildEmblemSvg({
  size: 64,
  gradId: 'caelusFavBg',
  bgCenter: '#0F2B4C',
  bgMid: '#071729',
  bgEdge: '#040B14',
  ringStart: '#FAF0D7',
  ringMid: '#D4B57B',
  ringEnd: '#987B49',
  ariaLabel: 'CAELUS Tab Icon',
  opticalSmall: true,
});

// 2. PDF / HTML Rapor Antet SVG'leri (Açık Kağıt Baskı ve Koyu Yönetici Görünümü)
function buildReportLetterheadSvg({ darkTheme = false }) {
  const titleColor = darkTheme ? '#E5CE9F' : '#0B1F33';
  const subColor = darkTheme ? '#ACACAC' : '#3C4F62';
  const metaColor = darkTheme ? '#B4996F' : '#7A623B';
  const bgRect = darkTheme ? '<rect width="840" height="116" rx="0" fill="#000000" />' : '';
  const innerEmblem = SVG_DUSK
    .replace(/<svg[^>]*>/, '')
    .replace('</svg>', '')
    .replace(/caelusDuskBg/g, darkTheme ? 'caelusLhDark' : 'caelusLhPrint');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 116" width="840" height="116" role="img" aria-label="CAELUS Official Report Letterhead">
  ${bgRect}
  <g transform="translate(14, 12) scale(0.328125)">
    ${innerEmblem}
  </g>
  <text x="114" y="54" font-family="'Inter Display', Inter, 'Segoe UI', Arial, sans-serif" font-size="36" font-weight="600" letter-spacing="7" fill="${titleColor}">CAELUS</text>
  <text x="116" y="77" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-size="12" font-weight="500" letter-spacing="3.6" fill="${subColor}">MARITIME INTELLIGENCE</text>
  <text x="824" y="52" text-anchor="end" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-size="11" font-weight="700" letter-spacing="1.1" fill="${metaColor}">CORPORATE MARITIME LETTERHEAD</text>
  <text x="824" y="74" text-anchor="end" font-family="'JetBrains Mono', Consolas, monospace" font-size="10.5" fill="${subColor}">IMO • IACS • UN/LOCODE • SOLAS VERIFIED</text>
  <line x1="14" y1="104" x2="826" y2="104" stroke="#0C539B" stroke-width="2.2" />
  <line x1="14" y1="109" x2="826" y2="109" stroke="#B4996F" stroke-width="1" stroke-opacity="0.85" />
</svg>\n`;
}

const SVG_LETTERHEAD_PRINT = buildReportLetterheadSvg({ darkTheme: false });
const SVG_LETTERHEAD_DARK = buildReportLetterheadSvg({ darkTheme: true });

// Resmi amblem (public/brand/caelus-logo.svg) artık bu geometriden yazılır
const SVG_OFFICIAL = buildEmblemSvg({ gradId: 'caelusLogo', ariaLabel: 'CAELUS Official Emblem' });

// PDF Kit yatay kilitli logo (src/brand/caelusLogo.ts uyumluluğu korunur)
const MARK_PDF = buildEmblemSvg({ size: 96, gradId: 'caelusPdf', ariaLabel: 'CAELUS Emblem' }).replace(
  /<svg[^>]*>/,
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="96" height="96">'
);
const INNER_PDF = MARK_PDF.replace(/<svg[^>]*>/, '').replace('</svg>', '');
const LOCKUP_PDF = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 96" width="420" height="96">
  <g transform="scale(0.375)">${INNER_PDF}</g>
  <text x="116" y="56" font-family="'Inter Display', Inter, 'Segoe UI', Arial, sans-serif" font-size="44" font-weight="600" letter-spacing="8" fill="#0B1F33">CAELUS</text>
  <text x="118" y="80" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-size="12.5" font-weight="500" letter-spacing="4" fill="#3C4F62">MARITIME INTELLIGENCE</text>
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
  ['caelus-logo.svg', SVG_OFFICIAL],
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
// Kök public/favicon.svg dosyasını da optik netlikli sekme simgesiyle eşitle
fs.writeFileSync(path.join(root, 'public', 'favicon.svg'), SVG_FAVICON, 'utf8');

// SVG -> PNG: yerel Edge/Chrome varsa puppeteer, yoksa ffmpeg (librsvg) kullanılır.
let browser = null;
let page = null;
if (EDGE_OR_CHROME) {
  const { default: puppeteer } = await import('puppeteer-core');
  browser = await puppeteer.launch({ executablePath: EDGE_OR_CHROME, headless: true });
  page = await browser.newPage();
} else {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  } catch {
    throw new Error('SVG -> PNG için yerel Edge/Chrome ya da ffmpeg bulunamadı.');
  }
}
const rasterTmp = browser ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'caelus-brand-'));

async function renderSvgToPngBuffer(svgMarkup, width, height, scale = 1) {
  if (!browser) {
    const outW = Math.round(width * scale);
    const outH = Math.round(height * scale);
    const sized = svgMarkup
      .replace(/width="[^"]*"/, `width="${outW}"`)
      .replace(/height="[^"]*"/, `height="${outH}"`);
    const inFile = path.join(rasterTmp, 'in.svg');
    const outFile = path.join(rasterTmp, 'out.png');
    fs.writeFileSync(inFile, sized, 'utf8');
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', inFile, '-pix_fmt', 'rgba', outFile]);
    return fs.readFileSync(outFile);
  }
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

if (browser) await browser.close();
if (rasterTmp) fs.rmSync(rasterTmp, { recursive: true, force: true });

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
  name: 'CAELUS Maritime Intelligence',
  short_name: 'CAELUS',
  description: 'Deterministic maritime routing, safety verification, fleet engineering, and feasibility platform.',
  lang: 'en',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'any',
  background_color: '#000000',
  theme_color: '#000000',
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
