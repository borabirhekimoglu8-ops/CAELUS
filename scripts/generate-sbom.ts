/**
 * SBOM üretici betik: `npx vite-node scripts/generate-sbom.ts`
 * Çıktı: public/generated/sbom.cdx.json (CycloneDX 1.5; npm + Cargo).
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildCycloneDx, summarizeSbom } from '../src/exports/sbom';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const cargoPath = path.join(root, 'Cargo.lock');
const bom = buildCycloneDx({
  packageName: pkg.name,
  packageVersion: pkg.version,
  packageLock: lock,
  cargoLockText: fs.existsSync(cargoPath) ? fs.readFileSync(cargoPath, 'utf8') : null,
  now: new Date(),
});
const outDir = path.join(root, 'public', 'generated');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'sbom.cdx.json'), JSON.stringify(bom));
const s = summarizeSbom(bom);
console.log(`SBOM yazıldı: ${s.total} bileşen (npm ${s.npm}, cargo ${s.cargo}), lisanssız ${s.withoutLicense}, copyleft ${s.copyleft.length}`);
