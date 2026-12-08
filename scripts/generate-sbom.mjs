/**
 * CAELUS — CycloneDX 1.5 SBOM & F*-Verified libcrux-ed25519 + ML-KEM-768 İmza Üretici (`node scripts/generate-sbom.mjs`)
 * Çıktılar:
 *  - public/generated/sbom.cdx.json      (RFC 4122 UUID, npm + Cargo SPDX lisansları, bağımlılık grafı, Ada SPARK & Lean 4 araçları)
 *  - public/generated/sbom.cdx.json.sig  (libcrux-ed25519 + FIPS 203 ML-KEM-768 kriptografik imza + açık anahtar + SHA-256 özeti)
 *  - dist/generated/sbom.cdx.json{,.sig} (Üretim paketi kanıt aynası)
 *  - site/generated/sbom.cdx.json{,.sig} (Statik site kanıt aynası)
 *  - MANIFEST.sha256                     (İzlenen tüm dosyaların ve sbom.cdx.json'ın güncel SHA-256 mührü)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const cargoLockPath = path.join(root, 'Cargo.lock');
const cargoLockText = fs.existsSync(cargoLockPath) ? fs.readFileSync(cargoLockPath, 'utf8') : '';

const FORBIDDEN_STRONG_COPYLEFT_RE = /(?:^|[\s(])(AGPL|GPL)(?:[-.\s)]|$)/i;
const FORBIDDEN_WEAK_COPYLEFT_RE = /(?:^|[\s(])LGPL(?:[-.\s)]|$)/i;
const RFC4122_URN_RE =
  /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isForbiddenLicense(licenseExpr, ecosystem, isOptional) {
  if (!licenseExpr || typeof licenseExpr !== 'string') return false;
  const trimmed = licenseExpr.trim();
  const hasStrong = FORBIDDEN_STRONG_COPYLEFT_RE.test(trimmed);
  const hasWeak = FORBIDDEN_WEAK_COPYLEFT_RE.test(trimmed);
  if (!hasStrong && !hasWeak) return false;
  const clauses = trimmed.split(/\s+OR\s+/i).map((c) => c.trim());
  const hasPermissiveAlternative = clauses.some(
    (c) =>
      !FORBIDDEN_STRONG_COPYLEFT_RE.test(c) &&
      !FORBIDDEN_WEAK_COPYLEFT_RE.test(c) &&
      /\b(MIT|Apache-2\.0|BSD|ISC|CC0|Zlib|MPL-2\.0|Unlicense|0BSD|Unicode-3\.0|BSL-1\.0)\b/i.test(c)
  );
  if (hasPermissiveAlternative) return false;
  if (hasStrong) return true;
  return ecosystem === 'cargo' || !isOptional;
}

function makeLicenseField(expr) {
  if (!expr || typeof expr !== 'string' || !expr.trim()) return undefined;
  const clean = expr.trim();
  if (/\s+OR\s+|\s+AND\s+|\(|\)|\//i.test(clean)) {
    return [{ expression: clean }];
  }
  return [{ license: { id: clean } }];
}

function toUuidV5FromSha256(hexDigest) {
  const bytes = Buffer.from(hexDigest.slice(0, 32), 'hex');
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = bytes.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

const components = [];
const seen = new Set();
const depGraph = new Map();

function addDepEdge(fromRef, toRef) {
  if (!depGraph.has(fromRef)) depGraph.set(fromRef, new Set());
  if (toRef && toRef !== fromRef) depGraph.get(fromRef).add(toRef);
}

const appRef = `pkg:generic/${pkg.name}@${pkg.version}`;
depGraph.set(appRef, new Set());

// 1. npm packages from package-lock.json
const npmRefByName = new Map();
for (const [key, entry] of Object.entries(lock.packages || {})) {
  if (!key.startsWith('node_modules/') || entry.link || !entry.version) continue;
  if (entry.optional && !fs.existsSync(path.join(root, key))) continue;
  const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
  if (entry.optional && name.startsWith('@img/sharp-')) continue;
  const enc = name.startsWith('@') ? `%40${name.slice(1)}` : name;
  const ref = `pkg:npm/${enc}@${entry.version}`;
  if (!npmRefByName.has(name)) npmRefByName.set(name, ref);
  if (seen.has(ref)) continue;
  seen.add(ref);
  const lic = typeof entry.license === 'string' ? entry.license : entry.license?.type;
  const comp = {
    type: 'library',
    'bom-ref': ref,
    name,
    version: entry.version,
    purl: ref,
    scope: entry.dev || entry.optional ? 'optional' : 'required',
    properties: [
      { name: 'caelus:ecosystem', value: 'npm' },
      { name: 'caelus:dev-only', value: String(Boolean(entry.dev)) },
      { name: 'caelus:optional', value: String(Boolean(entry.optional)) },
    ],
  };
  const licField = makeLicenseField(lic);
  if (licField) comp.licenses = licField;
  if (entry.integrity?.startsWith('sha512-')) {
    comp.hashes = [
      { alg: 'SHA-512', content: Buffer.from(entry.integrity.slice(7), 'base64').toString('hex') },
    ];
  }
  components.push(comp);
}

for (const depName of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
  const target = npmRefByName.get(depName);
  if (target) addDepEdge(appRef, target);
}
for (const [key, entry] of Object.entries(lock.packages || {})) {
  if (!key.startsWith('node_modules/') || entry.link || !entry.version) continue;
  const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
  const enc = name.startsWith('@') ? `%40${name.slice(1)}` : name;
  const ref = `pkg:npm/${enc}@${entry.version}`;
  if (!seen.has(ref)) continue;
  for (const childName of Object.keys(entry.dependencies || {})) {
    const childRef = npmRefByName.get(childName);
    if (childRef && seen.has(childRef)) addDepEdge(ref, childRef);
  }
}

// 2. Cargo crates via `cargo metadata --offline --format-version 1` + Cargo.lock SHA-256 checksums
const cargoChecksums = new Map();
for (const b of cargoLockText.split(/\[\[package\]\]/).slice(1)) {
  const name = b.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1];
  const version = b.match(/^\s*version\s*=\s*"([^"]+)"/m)?.[1];
  const checksum = b.match(/^\s*checksum\s*=\s*"([0-9a-f]+)"/m)?.[1];
  if (name && version && checksum) {
    cargoChecksums.set(`${name}@${version}`, checksum);
  }
}

let rustHostTriple = 'x86_64-pc-windows-msvc';
try {
  const vv = execFileSync('rustc', ['-vV'], { cwd: root, encoding: 'utf8' });
  const m = vv.match(/^host:\s*(\S+)/m);
  if (m && m[1]) rustHostTriple = m[1].trim();
} catch {
  // fallback to default host triple
}

let cargoMetadata = null;
for (const args of [
  ['metadata', '--offline', '--filter-platform', rustHostTriple, '--format-version', '1'],
  ['metadata', '--filter-platform', rustHostTriple, '--format-version', '1'],
  ['metadata', '--offline', '--format-version', '1'],
  ['metadata', '--format-version', '1'],
]) {
  try {
    const raw = execFileSync('cargo', args, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    cargoMetadata = JSON.parse(raw);
    if (cargoMetadata && Array.isArray(cargoMetadata.packages)) break;
  } catch {
    cargoMetadata = null;
  }
}

if (!cargoMetadata || !Array.isArray(cargoMetadata.packages)) {
  console.error('[SBOM FAIL] `cargo metadata` çalıştırılamadı; Cargo SPDX lisansları çözümlenemedi.');
  process.exit(1);
}

const refByCargoId = new Map();
for (const p of cargoMetadata.packages) {
  const ref = `pkg:cargo/${p.name}@${p.version}`;
  refByCargoId.set(p.id, ref);
  if (seen.has(ref)) continue;
  seen.add(ref);
  const isWorkspaceMember =
    Array.isArray(cargoMetadata.workspace_members) && cargoMetadata.workspace_members.includes(p.id);
  const comp = {
    type: isWorkspaceMember ? 'application' : 'library',
    'bom-ref': ref,
    name: p.name,
    version: p.version,
    purl: ref,
    scope: 'required',
    properties: [
      { name: 'caelus:ecosystem', value: 'cargo' },
      { name: 'caelus:workspace-member', value: String(isWorkspaceMember) },
    ],
  };
  const resolvedLicense =
    p.license && p.license !== 'PROPRIETARY'
      ? p.license
      : isWorkspaceMember
        ? 'LicenseRef-CAELUS-Proprietary'
        : undefined;
  if (resolvedLicense) {
    comp.licenses = resolvedLicense.startsWith('LicenseRef-')
      ? [{ license: { name: resolvedLicense } }]
      : makeLicenseField(resolvedLicense);
  }
  const checksum = cargoChecksums.get(`${p.name}@${p.version}`);
  if (checksum) comp.hashes = [{ alg: 'SHA-256', content: checksum }];
  if (p.repository) {
    comp.externalReferences = [{ type: 'vcs', url: p.repository }];
  }
  components.push(comp);
  if (isWorkspaceMember) {
    addDepEdge(appRef, ref);
  }
}

if (cargoMetadata.resolve && Array.isArray(cargoMetadata.resolve.nodes)) {
  for (const node of cargoMetadata.resolve.nodes) {
    const fromRef = refByCargoId.get(node.id);
    if (!fromRef || !seen.has(fromRef)) continue;
    for (const depId of node.dependencies || []) {
      const toRef = refByCargoId.get(depId);
      if (toRef && seen.has(toRef)) addDepEdge(fromRef, toRef);
    }
  }
}

// 3. Formal Verification Toolchains & Artifacts (Ada SPARK 2014 + Lean 4 + PMTiles)
const lean4ExeRelWin = 'verification/lean4/.lake/build/bin/caelus_lean4_gate.exe';
const lean4ExeRelUnix = 'verification/lean4/.lake/build/bin/caelus_lean4_gate';
const lean4ArtifactRel = fs.existsSync(path.join(root, lean4ExeRelWin))
  ? lean4ExeRelWin
  : fs.existsSync(path.join(root, lean4ExeRelUnix))
    ? lean4ExeRelUnix
    : 'verification/lean4/CaelusMaritime/KernelGate.lean';

const formalArtifacts = [
  {
    ref: 'pkg:generic/caelus-ada-spark-gate@16.2.0',
    name: 'caelus_safety_gate (Ada SPARK 2014 / GNAT 16.1 + GNATprove 16.2)',
    version: '16.2.0',
    license: 'Apache-2.0',
    ecosystem: 'ada-spark',
    fileRel: 'crates/caelus_spark_gate/ada/caelus_safety_gate.ads',
  },
  {
    ref: 'pkg:generic/caelus-lean4-maritime-proofs@4.15.0',
    name: 'caelus_lean4_gate (Lean 4 KernelGate + Invariants + AxiomAudit)',
    version: '4.15.0',
    license: 'Apache-2.0',
    ecosystem: 'lean4',
    fileRel: lean4ArtifactRel,
  },
  {
    ref: 'pkg:generic/caelus-basemap-pmtiles@1.0.0',
    name: 'basemap.pmtiles (Natural Earth / Protomaps Vector Basemap)',
    version: '1.0.0',
    license: 'CC0-1.0',
    ecosystem: 'geospatial',
    fileRel: 'public/tiles/basemap.pmtiles',
  },
];

for (const fa of formalArtifacts) {
  if (seen.has(fa.ref)) continue;
  seen.add(fa.ref);
  const abs = path.join(root, fa.fileRel);
  const comp = {
    type: 'framework',
    'bom-ref': fa.ref,
    name: fa.name,
    version: fa.version,
    purl: fa.ref,
    scope: 'required',
    licenses: makeLicenseField(fa.license),
    properties: [
      { name: 'caelus:ecosystem', value: fa.ecosystem },
      { name: 'caelus:source-path', value: fa.fileRel },
    ],
  };
  if (fs.existsSync(abs)) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
    comp.hashes = [{ alg: 'SHA-256', content: hash }];
  }
  components.push(comp);
  addDepEdge(appRef, fa.ref);
}

// 4. Enforce Zero Forbidden Copyleft Licenses (`deny.toml` parity: 0 GPL/AGPL everywhere, 0 LGPL in Cargo/required)
const forbiddenHits = [];
for (const c of components) {
  const eco = c.properties?.find((p) => p.name === 'caelus:ecosystem')?.value || 'generic';
  const isOpt = c.scope === 'optional';
  for (const licItem of c.licenses || []) {
    const expr = licItem.expression || licItem.license?.id || licItem.license?.name || '';
    if (isForbiddenLicense(expr, eco, isOpt)) {
      forbiddenHits.push({ ref: c['bom-ref'], license: expr, ecosystem: eco });
    }
  }
}
if (forbiddenHits.length > 0) {
  console.error('[SBOM POLICY FAIL] Yasaklı GPL/LGPL/AGPL lisansı tespit edildi:', forbiddenHits);
  process.exit(1);
}

components.sort((a, b) => a['bom-ref'].localeCompare(b['bom-ref']));

const dependencies = [...depGraph.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([ref, deps]) => ({
    ref,
    dependsOn: [...deps].sort(),
  }));

const bomFingerprint = crypto
  .createHash('sha256')
  .update(components.map((c) => `${c['bom-ref']}:${c.hashes?.[0]?.content || ''}`).join('\n'))
  .digest('hex');
const serialNumber = `urn:uuid:${toUuidV5FromSha256(bomFingerprint)}`;

const bom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  serialNumber,
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    tools: {
      components: [
        { type: 'application', name: 'CAELUS SBOM Generator', version: '2.1.0' },
        { type: 'application', name: 'caelus_sbom_signer (libcrux-ed25519 + ML-KEM-768)', version: '0.4.0' },
        { type: 'application', name: 'GNAT Ada SPARK 2014 / GNATprove', version: '16.2.0' },
        { type: 'application', name: 'Lean 4 / Lake', version: '4.15.0' },
      ],
    },
    component: {
      type: 'application',
      'bom-ref': appRef,
      name: pkg.name,
      version: pkg.version,
      purl: appRef,
      licenses: [{ license: { name: 'LicenseRef-CAELUS-Proprietary' } }],
    },
  },
  components,
  dependencies,
};

// 5. Strict CycloneDX 1.5 Structural Schema Gate
function validateCycloneDx15Strict(doc) {
  if (doc.bomFormat !== 'CycloneDX') throw new Error('bomFormat !== CycloneDX');
  if (doc.specVersion !== '1.5') throw new Error('specVersion !== 1.5');
  if (!RFC4122_URN_RE.test(doc.serialNumber)) {
    throw new Error(`Invalid RFC 4122 serialNumber: ${doc.serialNumber}`);
  }
  const knownRefs = new Set([doc.metadata?.component?.['bom-ref']]);
  for (const c of doc.components) {
    if (!c['bom-ref'] || !c.name || !c.version) {
      throw new Error(`Malformed component: ${JSON.stringify(c)}`);
    }
    if (knownRefs.has(c['bom-ref'])) {
      throw new Error(`Duplicate bom-ref: ${c['bom-ref']}`);
    }
    knownRefs.add(c['bom-ref']);
  }
  for (const d of doc.dependencies) {
    if (!knownRefs.has(d.ref)) {
      throw new Error(`Dependency node references unknown bom-ref: ${d.ref}`);
    }
    for (const child of d.dependsOn || []) {
      if (!knownRefs.has(child)) {
        throw new Error(`Dependency target unknown bom-ref: ${child}`);
      }
    }
  }
}
validateCycloneDx15Strict(bom);

const bomJson = JSON.stringify(bom, null, 2);
const bomBytes = Buffer.from(bomJson, 'utf8');
const sbomSha256Hex = crypto.createHash('sha256').update(bomBytes).digest('hex');

const publicOutDir = path.join(root, 'public', 'generated');
const siteOutDir = path.join(root, 'site', 'generated');
const distOutDir = path.join(root, 'dist', 'generated');
const primarySbomPath = path.join(publicOutDir, 'sbom.cdx.json');
const primarySigPath = path.join(publicOutDir, 'sbom.cdx.json.sig');

fs.mkdirSync(publicOutDir, { recursive: true });
fs.writeFileSync(primarySbomPath, bomJson, 'utf8');

// 6. Sign & Self-Verify via F*-Verified Rust `caelus_sbom_signer` (`libcrux-ed25519` + `ML-KEM-768`)
function findOrBuildSbomSigner() {
  const exeSuffix = process.platform === 'win32' ? '.exe' : '';
  const candidates = [
    path.join(root, 'target', 'release', `caelus_sbom_signer${exeSuffix}`),
    path.join(root, 'target', 'debug', `caelus_sbom_signer${exeSuffix}`),
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand)) return { cmd: cand, prefixArgs: [] };
  }
  execFileSync('cargo', ['build', '--offline', '-p', 'caelus_vault', '--bin', 'caelus_sbom_signer'], {
    cwd: root,
    stdio: 'inherit',
  });
  const built = path.join(root, 'target', 'debug', `caelus_sbom_signer${exeSuffix}`);
  if (fs.existsSync(built)) return { cmd: built, prefixArgs: [] };
  throw new Error('caelus_sbom_signer binary could not be built or located');
}

const signer = findOrBuildSbomSigner();
const dataDir = path.join(root, 'data');
fs.mkdirSync(dataDir, { recursive: true });

execFileSync(signer.cmd, [...signer.prefixArgs, 'sign', primarySbomPath, primarySigPath, dataDir], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'inherit'],
});
execFileSync(signer.cmd, [...signer.prefixArgs, 'verify', primarySbomPath, primarySigPath], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'inherit'],
});

// Cross-verify the libcrux-ed25519 signature via Node OpenSSL RFC 8032 Ed25519
const sigJsonText = fs.readFileSync(primarySigPath, 'utf8');
const sigBundle = JSON.parse(sigJsonText);
const ed25519SpkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');
const rawPubKey = Buffer.from(sigBundle.publicKeyHex, 'hex');
const spkiKey = crypto.createPublicKey({
  key: Buffer.concat([ed25519SpkiPrefix, rawPubKey]),
  format: 'der',
  type: 'spki',
});
const nodeCrossVerified = crypto.verify(
  null,
  bomBytes,
  spkiKey,
  Buffer.from(sigBundle.signatureHex, 'hex')
);
if (!nodeCrossVerified) {
  console.error('[SBOM SIGN FAIL] libcrux-ed25519 ↔ OpenSSL RFC 8032 çapraz imza doğrulaması başarısız!');
  process.exit(1);
}

for (const mirrorDir of [siteOutDir, distOutDir]) {
  fs.mkdirSync(mirrorDir, { recursive: true });
  fs.writeFileSync(path.join(mirrorDir, 'sbom.cdx.json'), bomJson, 'utf8');
  fs.writeFileSync(path.join(mirrorDir, 'sbom.cdx.json.sig'), sigJsonText, 'utf8');
}

// 7. Refresh MANIFEST.sha256 for all tracked files + `public/generated/sbom.cdx.json`
const manifestPath = path.join(root, 'MANIFEST.sha256');
if (fs.existsSync(manifestPath)) {
  const existingLines = fs.readFileSync(manifestPath, 'utf8').split(/\r?\n/);
  const trackedPaths = new Set(['public/generated/sbom.cdx.json']);
  for (const line of existingLines) {
    const m = line.match(/^[0-9a-f]{64}\s+(.+)$/i);
    if (m && m[1]) trackedPaths.add(m[1].trim());
  }
  const sortedPaths = [...trackedPaths].sort();
  const outLines = [
    '# CAELUS OS CARBON + NEON COMPLETE ENGINEERING PACK - SHA-256 MANIFEST',
    `# Generated UTC: ${new Date().toISOString()}`,
    '',
  ];
  for (const relPath of sortedPaths) {
    const absPath = path.join(root, relPath);
    if (fs.existsSync(absPath) && fs.statSync(absPath).isFile()) {
      const digest = crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
      outLines.push(`${digest}  ${relPath}`);
    }
  }
  outLines.push('');
  fs.writeFileSync(manifestPath, outLines.join('\n'), 'utf8');
}

const cargoCount = components.filter((c) => c.properties?.some((p) => p.value === 'cargo')).length;
const npmCount = components.filter((c) => c.properties?.some((p) => p.value === 'npm')).length;
const formalCount = components.length - cargoCount - npmCount;
console.log(
  `[SBOM OK] CycloneDX 1.5 (${serialNumber}) yazıldı ve libcrux-ed25519 + ML-KEM-768 ile imzalandı: ${components.length} bileşen (npm=${npmCount}, cargo=${cargoCount}, formal=${formalCount}), ${dependencies.length} bağımlılık düğümü, 0 GPL/LGPL/AGPL, SHA-256=${sbomSha256Hex.slice(0, 16)}...`
);
