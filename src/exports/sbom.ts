/**
 * SBOM (Yazılım Malzeme Listesi) — CycloneDX 1.5 JSON.
 * Kaynaklar: package-lock.json (npm) ve Cargo.lock (Rust). Saf fonksiyonlar; Node ve tarayıcıda çalışır.
 */

import { pickLocaleText } from '../i18n/activeLocale';

export interface SbomComponent {
  type: 'library' | 'application';
  'bom-ref': string;
  name: string;
  version: string;
  purl: string;
  scope?: 'required' | 'optional';
  licenses?: { license: { id?: string; name?: string } }[];
  hashes?: { alg: string; content: string }[];
  properties?: { name: string; value: string }[];
}

export interface CycloneDxBom {
  bomFormat: 'CycloneDX';
  specVersion: '1.5';
  serialNumber: string;
  version: 1;
  metadata: {
    timestamp: string;
    tools: { vendor: string; name: string; version: string }[];
    component: SbomComponent;
  };
  components: SbomComponent[];
}

interface LockPackage {
  version?: string;
  license?: string | { type?: string };
  integrity?: string;
  dev?: boolean;
  optional?: boolean;
  link?: boolean;
}

export interface NpmLockLike {
  packages?: Record<string, LockPackage>;
}

export interface BuildSbomInput {
  packageName: string;
  packageVersion: string;
  packageLock?: NpmLockLike | null;
  cargoLockText?: string | null;
  now: Date;
}

function base64ToHex(b64: string): string {
  const bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
  let out = '';
  for (let i = 0; i < bin.length; i++) out += bin.charCodeAt(i).toString(16).padStart(2, '0');
  return out;
}

function npmPurl(name: string, version: string): string {
  const enc = name.startsWith('@') ? `%40${name.slice(1)}` : name;
  return `pkg:npm/${enc}@${version}`;
}

/** Deterministik seri numarası (aynı girdi → aynı UUID biçimli kimlik). */
function deterministicUuid(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < seed.length; i++) {
    h1 = Math.imul(h1 ^ seed.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 + seed.charCodeAt(i), 0x85ebca6b) >>> 0;
  }
  const hex = (n: number) => n.toString(16).padStart(8, '0');
  const a = hex(h1) + hex(h2) + hex(h1 ^ h2) + hex((h1 + h2) >>> 0);
  return `${a.slice(0, 8)}-${a.slice(8, 12)}-4${a.slice(13, 16)}-a${a.slice(17, 20)}-${a.slice(20, 32)}`;
}

export function parseCargoLock(text: string): { name: string; version: string; checksum?: string; source?: string }[] {
  const out: { name: string; version: string; checksum?: string; source?: string }[] = [];
  const blocks = text.split(/\[\[package\]\]/).slice(1);
  for (const b of blocks) {
    const name = b.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1];
    const version = b.match(/^\s*version\s*=\s*"([^"]+)"/m)?.[1];
    if (!name || !version) continue;
    out.push({
      name,
      version,
      checksum: b.match(/^\s*checksum\s*=\s*"([0-9a-f]+)"/m)?.[1],
      source: b.match(/^\s*source\s*=\s*"([^"]+)"/m)?.[1],
    });
  }
  return out;
}

export function buildCycloneDx(input: BuildSbomInput): CycloneDxBom {
  const components: SbomComponent[] = [];
  const seen = new Set<string>();

  for (const [key, pkg] of Object.entries(input.packageLock?.packages ?? {})) {
    if (!key.startsWith('node_modules/') || pkg.link || !pkg.version) continue;
    const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const ref = npmPurl(name, pkg.version);
    if (seen.has(ref)) continue;
    seen.add(ref);
    const licenseId = typeof pkg.license === 'string' ? pkg.license : pkg.license?.type;
    const comp: SbomComponent = {
      type: 'library',
      'bom-ref': ref,
      name,
      version: pkg.version,
      purl: ref,
      scope: pkg.dev ? 'optional' : 'required',
    };
    if (licenseId) comp.licenses = [{ license: /\s|\(|\)/.test(licenseId) ? { name: licenseId } : { id: licenseId } }];
    if (pkg.integrity?.startsWith('sha512-')) {
      comp.hashes = [{ alg: 'SHA-512', content: base64ToHex(pkg.integrity.slice(7)) }];
    }
    comp.properties = [
      { name: 'caelus:ecosystem', value: 'npm' },
      { name: 'caelus:dev-only', value: String(Boolean(pkg.dev)) },
    ];
    components.push(comp);
  }

  if (input.cargoLockText) {
    for (const c of parseCargoLock(input.cargoLockText)) {
      const ref = `pkg:cargo/${c.name}@${c.version}`;
      if (seen.has(ref)) continue;
      seen.add(ref);
      const comp: SbomComponent = {
        type: 'library',
        'bom-ref': ref,
        name: c.name,
        version: c.version,
        purl: ref,
        scope: 'required',
        properties: [{ name: 'caelus:ecosystem', value: 'cargo' }],
      };
      if (c.checksum) comp.hashes = [{ alg: 'SHA-256', content: c.checksum }];
      components.push(comp);
    }
  }

  components.sort((a, b) => a['bom-ref'].localeCompare(b['bom-ref']));
  const appRef = `pkg:generic/${input.packageName}@${input.packageVersion}`;
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    serialNumber: `urn:uuid:${deterministicUuid(`${appRef}|${components.length}|${input.now.toISOString().slice(0, 10)}`)}`,
    version: 1,
    metadata: {
      timestamp: input.now.toISOString(),
      tools: [
        {
          vendor: 'CAELUS',
          name: pickLocaleText({ tr: 'CAELUS SBOM Oluşturucu', en: 'CAELUS SBOM Generator' }),
          version: '1.0.0',
        },
      ],
      component: {
        type: 'application',
        'bom-ref': appRef,
        name: input.packageName,
        version: input.packageVersion,
        purl: appRef,
      },
    },
    components,
  };
}

export interface SbomSummary {
  total: number;
  npm: number;
  cargo: number;
  runtime: number;
  devOnly: number;
  withLicense: number;
  withoutLicense: number;
  withHash: number;
  /** Kopyalayıcı (copyleft) lisans içerenler — hukuki inceleme için. */
  copyleft: { name: string; version: string; license: string }[];
  topLicenses: { license: string; count: number }[];
}

const COPYLEFT = /(^|[^A-Za-z])(A?GPL|LGPL|MPL|EPL|CDDL|EUPL|OSL)/i;

export function summarizeSbom(bom: CycloneDxBom): SbomSummary {
  const lic = new Map<string, number>();
  const copyleft: SbomSummary['copyleft'] = [];
  let npm = 0;
  let cargo = 0;
  let devOnly = 0;
  let withLicense = 0;
  let withHash = 0;
  for (const c of bom.components) {
    if (c.purl.startsWith('pkg:npm/')) npm++;
    else if (c.purl.startsWith('pkg:cargo/')) cargo++;
    if (c.properties?.some((p) => p.name === 'caelus:dev-only' && p.value === 'true')) devOnly++;
    if (c.hashes?.length) withHash++;
    const l = c.licenses?.[0]?.license;
    const text = l?.id ?? l?.name;
    if (text) {
      withLicense++;
      lic.set(text, (lic.get(text) ?? 0) + 1);
      if (COPYLEFT.test(text)) copyleft.push({ name: c.name, version: c.version, license: text });
    }
  }
  return {
    total: bom.components.length,
    npm,
    cargo,
    runtime: bom.components.length - devOnly,
    devOnly,
    withLicense,
    withoutLicense: bom.components.length - withLicense,
    withHash,
    copyleft,
    topLicenses: [...lic.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([license, count]) => ({ license, count })),
  };
}

/** Tarayıcı yükleyicisi: derleme sırasında üretilen SBOM'u okur; yoksa null döner. */
export async function loadPrebuiltSbom(url = '/generated/sbom.cdx.json'): Promise<CycloneDxBom | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const j = (await res.json()) as CycloneDxBom;
    return j?.bomFormat === 'CycloneDX' ? j : null;
  } catch {
    return null;
  }
}
