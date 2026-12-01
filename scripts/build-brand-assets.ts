/**
 * CAELUS OS — Tek Komutlu Logo & Marka Varlık Otomasyonu (TypeScript)
 *
 * Mevcut CAELUS resmi ambleminden (`public/brand/caelus-logo.svg`):
 *   - `favicon.ico` + 16/32/48px PNG + `favicon.svg`
 *   - PWA simgeleri (`192px`, `512px`, `maskable-512px`) + `public/manifest.webmanifest`
 *   - ECDIS Gündüz / Alacakaranlık / Kırmızı-Amber Gece Köprüüstü varyantları (SVG + PNG)
 *   - PDF / HTML Rapor Anteti SVG & PNG (`caelus-report-letterhead.svg`)
 *   - SHA-256 doğrulamalı `public/brand/brand_manifest.json`
 * varlıklarını üretir veya mevcut kurulumun eksiksiz bütünlüğünü doğrular.
 *
 * Çalıştırma:
 *   node scripts/build-brand-assets.ts           (tam üretim)
 *   node scripts/build-brand-assets.ts --verify  (salt doğrulama)
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export interface BrandAssetVerificationReport {
  ok: boolean;
  missingFiles: string[];
  verifiedCount: number;
  manifestPath: string;
}

export const REQUIRED_BRAND_ASSETS: readonly string[] = [
  'public/brand/caelus-logo.svg',
  'public/brand/caelus-logo.png',
  'public/brand/favicon.ico',
  'public/brand/favicon.svg',
  'public/brand/caelus-pwa-192.png',
  'public/brand/caelus-pwa-512.png',
  'public/brand/caelus-pwa-maskable-512.png',
  'public/brand/caelus-logo-day.svg',
  'public/brand/caelus-logo-day.png',
  'public/brand/caelus-logo-dusk.svg',
  'public/brand/caelus-logo-dusk.png',
  'public/brand/caelus-logo-night.svg',
  'public/brand/caelus-logo-night.png',
  'public/brand/caelus-report-letterhead.svg',
  'public/brand/caelus-report-letterhead-dark.svg',
  'public/brand/caelus-report-letterhead.png',
  'public/brand/brand_manifest.json',
  'public/manifest.webmanifest',
];

export function verifyBrandAssets(repoRoot: string): BrandAssetVerificationReport {
  const missingFiles: string[] = [];
  let verifiedCount = 0;

  for (const rel of REQUIRED_BRAND_ASSETS) {
    const abs = path.join(repoRoot, rel);
    if (!fs.existsSync(abs) || fs.statSync(abs).size === 0) {
      missingFiles.push(rel);
    } else {
      verifiedCount++;
    }
  }

  return {
    ok: missingFiles.length === 0,
    missingFiles,
    verifiedCount,
    manifestPath: path.join(repoRoot, 'public/brand/brand_manifest.json'),
  };
}

export function runBrandAssetPipeline(repoRoot: string, verifyOnly = false): BrandAssetVerificationReport {
  if (!verifyOnly) {
    const mjsRunner = path.join(repoRoot, 'scripts', 'build-brand-assets.mjs');
    if (fs.existsSync(mjsRunner)) {
      execFileSync(process.execPath, [mjsRunner], { cwd: repoRoot, stdio: 'inherit' });
    }
  }

  const report = verifyBrandAssets(repoRoot);
  if (!report.ok) {
    throw new Error(`Eksik marka varlıkları: ${report.missingFiles.join(', ')}`);
  }

  // Manifest SHA-256 tutarlılığını ek olarak doğrula
  const manifestRaw = JSON.parse(fs.readFileSync(report.manifestPath, 'utf8'));
  for (const entry of manifestRaw.assets || []) {
    const abs = path.join(repoRoot, entry.file);
    if (!fs.existsSync(abs)) {
      throw new Error(`Manifest dosyası eksik: ${entry.file}`);
    }
    const sha = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
    if (entry.sha256 && sha !== entry.sha256) {
      throw new Error(`SHA-256 uyuşmazlığı: ${entry.file}`);
    }
  }

  return report;
}

const isMain =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const verifyOnly = process.argv.includes('--verify');
  const res = runBrandAssetPipeline(repoRoot, verifyOnly);
  console.log(`[CAELUS BRAND TS] ${res.verifiedCount}/${REQUIRED_BRAND_ASSETS.length} varlık doğrulandı.`);
}
