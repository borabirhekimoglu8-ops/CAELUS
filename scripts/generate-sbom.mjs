/**
 * SBOM üretici (saf Node ESM): `node scripts/generate-sbom.mjs`
 * Çıktı: public/generated/sbom.cdx.json (CycloneDX 1.5; npm + Cargo).
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const cargoPath = path.join(root, 'Cargo.lock');
const cargoText = fs.existsSync(cargoPath) ? fs.readFileSync(cargoPath, 'utf8') : '';

const components = [];
const seen = new Set();

for (const [key, entry] of Object.entries(lock.packages || {})) {
  if (!key.startsWith('node_modules/') || entry.link || !entry.version) continue;
  const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
  const enc = name.startsWith('@') ? `%40${name.slice(1)}` : name;
  const ref = `pkg:npm/${enc}@${entry.version}`;
  if (seen.has(ref)) continue;
  seen.add(ref);
  const lic = typeof entry.license === 'string' ? entry.license : entry.license?.type;
  const comp = {
    type: 'library',
    'bom-ref': ref,
    name,
    version: entry.version,
    purl: ref,
    scope: entry.dev ? 'optional' : 'required',
    properties: [
      { name: 'caelus:ecosystem', value: 'npm' },
      { name: 'caelus:dev-only', value: String(Boolean(entry.dev)) },
    ],
  };
  if (lic) comp.licenses = [{ license: /\s|\(|\)/.test(lic) ? { name: lic } : { id: lic } }];
  if (entry.integrity?.startsWith('sha512-')) {
    comp.hashes = [{ alg: 'SHA-512', content: Buffer.from(entry.integrity.slice(7), 'base64').toString('hex') }];
  }
  components.push(comp);
}

for (const b of cargoText.split(/\[\[package\]\]/).slice(1)) {
  const name = b.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1];
  const version = b.match(/^\s*version\s*=\s*"([^"]+)"/m)?.[1];
  if (!name || !version) continue;
  const ref = `pkg:cargo/${name}@${version}`;
  if (seen.has(ref)) continue;
  seen.add(ref);
  const checksum = b.match(/^\s*checksum\s*=\s*"([0-9a-f]+)"/m)?.[1];
  const comp = {
    type: 'library',
    'bom-ref': ref,
    name,
    version,
    purl: ref,
    scope: 'required',
    properties: [{ name: 'caelus:ecosystem', value: 'cargo' }],
  };
  if (checksum) comp.hashes = [{ alg: 'SHA-256', content: checksum }];
  components.push(comp);
}

components.sort((a, b) => a['bom-ref'].localeCompare(b['bom-ref']));
const appRef = `pkg:generic/${pkg.name}@${pkg.version}`;
const bom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  serialNumber: `urn:uuid:caelus-2026-12-01-${components.length}`,
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    tools: [{ vendor: 'CAELUS', name: 'CAELUS SBOM Oluşturucu', version: '1.0.0' }],
    component: { type: 'application', 'bom-ref': appRef, name: pkg.name, version: pkg.version, purl: appRef },
  },
  components,
};

const outDir = path.join(root, 'public', 'generated');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'sbom.cdx.json'), JSON.stringify(bom));
console.log(`sbom.cdx.json yazıldı: ${components.length} bileşen`);
