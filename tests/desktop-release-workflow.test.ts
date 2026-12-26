// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '..');

const BANNED_AI_WORDS_RE =
  /\b(asistan|komuta alanı|egemen komuta|egemen platform|egemen|yeni nesil|operasyon resmi|taktik|devrimsel|sinerji)\b/i;

// Minisign public/secret key material must NEVER be fabricated or committed in docs, site, or workflow
const FABRICATED_MINISIGN_RE = /untrusted comment:\s*minisign|dW50cnVzdGVkIGNvbW1lbnQ6|RW[A-Za-z0-9+/]{40,}/;

function readUtf8(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

describe('C3.1 — Signed Desktop Release Workflow (.github/workflows/desktop-release.yml)', () => {
  const workflow = readUtf8('.github/workflows/desktop-release.yml');

  it('triggers on desktop-v* tags and workflow_dispatch with tag_name and publish_stable (default false)', () => {
    expect(workflow).toContain('"desktop-v*"');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('tag_name:');
    expect(workflow).toContain('publish_stable:');
    expect(workflow).toContain('default: false');
  });

  it('stays consistent with desktop.yml toolchains, pinned Z3 5.4.1 SHA-256, Ada SPARK, and 25 MB NSIS cap', () => {
    expect(workflow).toContain('RUST_TOOLCHAIN: "1.95.0"');
    expect(workflow).toContain('NODE_VERSION: "22"');
    expect(workflow).toContain('INSTALLER_LIMIT_BYTES: "25000000"');
    expect(workflow).toContain('Z3_SYS_Z3_VERSION: "5.4.1"');
    expect(workflow).toContain('b548bac48ef2452b4e09ea2945cf4b011d5f43fcf39e4799df268ee7e0769d85');
    expect(workflow).toContain('scripts/setup-ada-spark.sh');
    expect(workflow).toContain('CAELUS_REQUIRE_NATIVE_SPARK=1');
    expect(workflow).toContain('npm run desktop:dist');
    expect(workflow).toMatch(/size.*-ge.*INSTALLER_LIMIT_BYTES/);
  });

  it('enforces fail-closed signing preflight on TAURI_SIGNING_PRIVATE_KEY and plugins.updater.pubkey', () => {
    expect(workflow).toContain('signing-preflight:');
    expect(workflow).toContain('secrets.TAURI_SIGNING_PRIVATE_KEY');
    expect(workflow).toContain('apps/desktop/src-tauri/tauri.conf.json');
    expect(workflow).toContain('plugins?.updater?.pubkey');
    expect(workflow).toContain('docs/desktop-signing-and-install.md');
    expect(workflow).toContain('process.exit(1)');
  });

  it('builds signed Windows (NSIS + MSI) and Linux (.deb + .AppImage) bundles, generates SHA256SUMS.txt & Tauri v2 latest.json, drafts release, and gates desktop-stable on publish_stable', () => {
    expect(workflow).toContain('TAURI_SIGNING_PRIVATE_KEY:');
    expect(workflow).toContain('TAURI_SIGNING_PRIVATE_KEY_PASSWORD:');
    expect(workflow).toContain('--bundles nsis,msi');
    expect(workflow).toContain('--bundles deb,appimage');
    expect(workflow).toContain('createUpdaterArtifacts');
    expect(workflow).toContain('SHA256SUMS.txt');
    expect(workflow).toContain('latest.json');
    expect(workflow).toContain('"windows-x86_64"');
    expect(workflow).toContain('"linux-x86_64"');
    expect(workflow).toContain('signature:');
    expect(workflow).toContain('--draft');
    expect(workflow).toContain("github.event_name == 'workflow_dispatch' && inputs.publish_stable == true");
    expect(workflow).toContain('desktop-stable');
  });

  it('contains zero banned AI words and zero fabricated minisign keys', () => {
    expect(workflow).not.toMatch(BANNED_AI_WORDS_RE);
    expect(workflow).not.toMatch(FABRICATED_MINISIGN_RE);
  });
});

describe('C3.2 — Turkish Signing & Install Guide (docs/desktop-signing-and-install.md)', () => {
  const guide = readUtf8('docs/desktop-signing-and-install.md');

  it('documents the Owner Stop Point, minisign keygen, GitHub Secrets, and tauri.conf.json pubkey', () => {
    expect(guide).toContain('Sahip Durak Noktası');
    expect(guide).toContain('npx tauri signer generate -w ~/.tauri/caelus.key');
    expect(guide).toContain('TAURI_SIGNING_PRIVATE_KEY');
    expect(guide).toContain('TAURI_SIGNING_PRIVATE_KEY_PASSWORD');
    expect(guide).toContain('apps/desktop/src-tauri/tauri.conf.json');
    expect(guide).toContain('plugins.updater.pubkey');
  });

  it('provides honest SmartScreen walkthrough, PowerShell & Linux SHA-256 verification, and Authenticode comparison', () => {
    expect(guide).toContain('Windows kişisel bilgisayarınızı korudu');
    expect(guide).toContain('Ek bilgi');
    expect(guide).toContain('Yine de çalıştır');
    expect(guide).toContain('Get-FileHash -Algorithm SHA256');
    expect(guide).toContain('sha256sum -c');
    expect(guide).toContain('SHA256SUMS.txt');
    expect(guide).toContain('Azure Trusted Signing');
    expect(guide).toMatch(/OV\s*\/\s*EV\s*HSM/);
    expect(guide).toContain('minisign');
  });

  it('contains zero banned AI words and zero fabricated minisign keys', () => {
    expect(guide).not.toMatch(BANNED_AI_WORDS_RE);
    expect(guide).not.toMatch(FABRICATED_MINISIGN_RE);
  });
});

describe('C3.4 — Honest Desktop Download Section (site/index.html)', () => {
  const html = readUtf8('site/index.html');
  const sectionMatch = /<section id="desktop-download"[\s\S]*?<\/section>/.exec(html);

  it('says that no desktop release is published yet, with bilingual TR/EN copy, SmartScreen notice, and SHA-256 snippet', () => {
    expect(sectionMatch).not.toBeNull();
    const section = sectionMatch![0];

    // No desktop release is published, so the page says so and links to none. Put the link back with the first release.
    expect(section).toContain('data-testid="desktop-not-released"');
    expect(section).not.toMatch(/href="https:\/\/github\.com\/[^"]*\/releases/);
    expect(section).toContain('href="https://app.caelusmaritime.dev/"');
    expect(section).toContain('class="t-tr"');
    expect(section).toContain('class="t-en"');
    expect(section).toContain('NSIS');
    expect(section).toContain('25 MB');
    expect(section).toContain('MSI');
    expect(section).toContain('.deb');
    expect(section).toContain('.AppImage');
    expect(section).toContain('SmartScreen');
    expect(section).toContain('Windows kişisel bilgisayarınızı korudu');
    expect(section).toContain('SHA256SUMS.txt');
    expect(section).toContain('Get-FileHash -Algorithm SHA256');
    expect(section).toContain('sha256sum -c');
  });

  it('keeps site/index.html zero-JS, sharp 0px corners, free of banned AI words / fake keys, and synced with MANIFEST.sha256', () => {
    expect(html).not.toMatch(/<script\b/i);
    expect(html).toContain('border-radius: 0px !important');
    expect(html).not.toMatch(BANNED_AI_WORDS_RE);
    expect(html).not.toMatch(FABRICATED_MINISIGN_RE);

    const actualSha = crypto
      .createHash('sha256')
      .update(fs.readFileSync(path.join(REPO_ROOT, 'site/index.html')))
      .digest('hex');
    const manifest = readUtf8('MANIFEST.sha256');
    expect(manifest).toContain(`${actualSha}  site/index.html`);
  });
});
