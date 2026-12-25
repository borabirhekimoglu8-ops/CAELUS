// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '..');

const BANNED_AI_WORDS_RE =
  /\b(asistan|komuta alanı|egemen komuta|egemen platform|egemen|yeni nesil|operasyon resmi|taktik|devrimsel|sinerji)\b/i;

// Private keys, PEM blocks, and fabricated keystore blobs must NEVER be committed.
const FABRICATED_PEM_RE =
  /-----BEGIN [A-Z ]*(PRIVATE KEY|CERTIFICATE)-----|MII[A-Za-z0-9+/]{60,}/;

function readUtf8(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

describe('Paket V (C4.1 / C4.2 / C4.4) — Native Android Tauri Rust Readiness', () => {
  it('scopes desktop-only crates and tray-icon strictly to non-mobile targets in Cargo.toml while keeping vault, CRDT, station, rusqlite, http, and notification unconditional', () => {
    const cargoToml = readUtf8('apps/desktop/src-tauri/Cargo.toml');
    const desktopSectionIdx = cargoToml.indexOf(
      `[target.'cfg(not(any(target_os = "android", target_os = "ios")))'.dependencies]`
    );
    expect(desktopSectionIdx).toBeGreaterThan(0);

    const commonDepsSection = cargoToml.slice(0, desktopSectionIdx);
    const desktopOnlySection = cargoToml.slice(desktopSectionIdx);

    // Unconditional Android-ready core dependencies
    expect(commonDepsSection).toContain('caelus_vault');
    expect(commonDepsSection).toContain('pq-hybrid');
    expect(commonDepsSection).toContain('caelus_pier_crdt');
    expect(commonDepsSection).toContain('caelus_station');
    expect(commonDepsSection).toContain('rusqlite');
    expect(commonDepsSection).toContain('bundled');
    expect(commonDepsSection).toContain('tauri = { version = "2.13.1", features = [] }');
    expect(commonDepsSection).toContain('tauri-plugin-http');
    expect(commonDepsSection).toContain('tauri-plugin-notification');

    // Desktop-only tray-icon and desktop plugins MUST NOT be unconditional
    expect(commonDepsSection).not.toContain('tray-icon');
    expect(commonDepsSection).not.toContain('tauri-plugin-single-instance');
    expect(commonDepsSection).not.toContain('tauri-plugin-autostart');
    expect(commonDepsSection).not.toContain('tauri-plugin-updater');

    expect(desktopOnlySection).toContain('tauri = { version = "2.13.1", features = ["tray-icon"] }');
    expect(desktopOnlySection).toContain('tauri-plugin-single-instance');
    expect(desktopOnlySection).toContain('tauri-plugin-autostart');
    expect(desktopOnlySection).toContain('tauri-plugin-updater');
  });

  it('registers mobile_entry_point in lib.rs and keeps #![forbid(unsafe_code)] intact', () => {
    const libRs = readUtf8('apps/desktop/src-tauri/src/lib.rs');
    expect(libRs).toContain('#![forbid(unsafe_code)]');
    expect(libRs).toContain('#[cfg_attr(mobile, tauri::mobile_entry_point)]\npub fn run()');
    expect(libRs).toContain('cfg(not(any(target_os = "android", target_os = "ios")))');
    expect(libRs).not.toMatch(BANNED_AI_WORDS_RE);
  });

  it('restricts capabilities/bridge.json to desktop platforms only (linux, macOS, windows)', () => {
    const cap = JSON.parse(readUtf8('apps/desktop/src-tauri/capabilities/bridge.json')) as {
      identifier: string;
      platforms?: string[];
      windows: string[];
    };
    expect(cap.identifier).toBe('bridge-capability');
    expect(cap.windows).toEqual(['bridge']);
    expect(cap.platforms).toEqual(['linux', 'macOS', 'windows']);
  });

  it('wires GET /api/v1/desktop/alerts/schedule in local_api.rs and alerts.rs', () => {
    const localApiRs = readUtf8('apps/desktop/src-tauri/src/local_api.rs');
    const alertsRs = readUtf8('apps/desktop/src-tauri/src/alerts.rs');
    expect(localApiRs).toContain('("GET", "/api/v1/desktop/alerts/schedule")');
    expect(alertsRs).toContain('pub fn build_scheduled_certificate_reminders(');
    expect(alertsRs).toContain('pub fn compute_periodic_delay_ms(');
    expect(alertsRs).toContain('pub fn schedule(');
  });
});

describe('Paket V (C4.1 / C4.5) — Android arm64-v8a Debug APK CI (.github/workflows/android.yml)', () => {
  const workflow = readUtf8('.github/workflows/android.yml');

  it('triggers on pull_request, push to main & android-v* tags, and workflow_dispatch', () => {
    expect(workflow).toContain('pull_request:');
    expect(workflow).toContain('branches: [main, master]');
    expect(workflow).toContain('branches: [main]');
    expect(workflow).toContain('tags: ["android-v*"]');
    expect(workflow).toContain('workflow_dispatch:');
  });

  it('builds dist-desktop identically to desktop.yml with Ada SPARK and pinned Z3 5.4.1 SHA-256', () => {
    expect(workflow).toContain('RUST_TOOLCHAIN: "1.95.0"');
    expect(workflow).toContain('NODE_VERSION: "22"');
    expect(workflow).toContain('Z3_SYS_Z3_VERSION: "5.4.1"');
    expect(workflow).toContain('b548bac48ef2452b4e09ea2945cf4b011d5f43fcf39e4799df268ee7e0769d85');
    expect(workflow).toContain('scripts/setup-ada-spark.sh');
    expect(workflow).toContain('CAELUS_REQUIRE_NATIVE_SPARK=1');
    expect(workflow).toContain('npm run desktop:dist');
  });

  it('configures Java 17, NDK aarch64 clang/ar, clippy on aarch64-linux-android, tauri android build, and C4.1 APK proof checks', () => {
    expect(workflow).toContain('actions/setup-java@v4');
    expect(workflow).toContain('distribution: temurin');
    expect(workflow).toContain('java-version: "17"');
    expect(workflow).toContain('targets: aarch64-linux-android');
    expect(workflow).toContain('CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER');
    expect(workflow).toContain('CC_aarch64_linux_android');
    expect(workflow).toContain('AR_aarch64_linux_android');
    expect(workflow).toContain('--target aarch64-linux-android --lib -- -D warnings');
    expect(workflow).toContain('npx tauri android init --ci');
    expect(workflow).toContain(
      `npx tauri android build --apk --debug --target aarch64 --config '{"build":{"beforeBuildCommand":""}}'`
    );
    expect(workflow).toContain('lib/arm64-v8a/libcaelus_desktop_lib.so');
    expect(workflow).toContain('AndroidManifest.xml');
    expect(workflow).toContain('z3-built');
    expect(workflow).toContain('desktop-on-demand.json');
    expect(workflow).toContain('caelus-android-arm64-debug-apk');
  });

  it('contains zero banned AI words and zero fabricated keystores', () => {
    expect(workflow).not.toMatch(BANNED_AI_WORDS_RE);
    expect(workflow).not.toMatch(FABRICATED_PEM_RE);
  });
});

describe('Paket V (C4.5) — Fail-Closed Signed Android Release Workflow (.github/workflows/android-release.yml)', () => {
  const workflow = readUtf8('.github/workflows/android-release.yml');

  it('triggers on android-v* tags and workflow_dispatch with optional tag_name', () => {
    expect(workflow).toContain('"android-v*"');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('tag_name:');
  });

  it('enforces fail-closed signing-preflight requiring all 4 Android signing secrets and semantic android-v tag', () => {
    expect(workflow).toContain('signing-preflight:');
    expect(workflow).toContain('secrets.ANDROID_KEYSTORE_BASE64');
    expect(workflow).toContain('secrets.ANDROID_KEYSTORE_PASSWORD');
    expect(workflow).toContain('secrets.ANDROID_KEY_ALIAS');
    expect(workflow).toContain('secrets.ANDROID_KEY_PASSWORD');
    expect(workflow).toContain('android-v\\d+\\.\\d+\\.\\d+');
    expect(workflow).toContain('docs/android-signing-and-install.md');
    expect(workflow).toContain('process.exit(1)');
  });

  it('builds release aarch64 APK, aligns and signs with apksigner, verifies signature, writes SHA256SUMS.txt, and publishes a draft GitHub Release', () => {
    expect(workflow).toContain(
      `npx tauri android build --apk --target aarch64 --config '{"build":{"beforeBuildCommand":""}}'`
    );
    expect(workflow).toContain('zipalign');
    expect(workflow).toContain('apksigner');
    expect(workflow).toContain('apksigner" verify --verbose');
    expect(workflow).toContain('SHA256SUMS.txt');
    expect(workflow).toContain('--draft');
  });

  it('contains zero banned AI words and zero fabricated keystores', () => {
    expect(workflow).not.toMatch(BANNED_AI_WORDS_RE);
    expect(workflow).not.toMatch(FABRICATED_PEM_RE);
  });
});

describe('Paket V (C4.5) — Turkish Android Signing & Install Guide (docs/android-signing-and-install.md)', () => {
  const guide = readUtf8('docs/android-signing-and-install.md');

  it('covers Owner Stop Point, keytool 4096-bit keystore generation, 4 GitHub Secrets, and android-v25.0.0 tag', () => {
    expect(guide).toContain('Sahip Durak Noktası');
    expect(guide).toContain(
      'keytool -genkeypair -v -keystore caelus-release.jks -keyalg RSA -keysize 4096 -validity 10000 -alias caelus'
    );
    expect(guide).toContain('ANDROID_KEYSTORE_BASE64');
    expect(guide).toContain('ANDROID_KEYSTORE_PASSWORD');
    expect(guide).toContain('ANDROID_KEY_ALIAS');
    expect(guide).toContain('ANDROID_KEY_PASSWORD');
    expect(guide).toContain('android-v25.0.0');
  });

  it('covers sideloading, SHA256SUMS.txt verification, physical-device C4.1/C4.3 checklist, and January 2027 Google verification options', () => {
    expect(guide).toContain('SHA256SUMS.txt');
    expect(guide).toContain('sha256sum -c');
    expect(guide).toContain('Get-FileHash -Algorithm SHA256');
    expect(guide).toContain('C4.1');
    expect(guide).toContain('C4.3');
    expect(guide).toContain('Doze');
    expect(guide).toContain('Ocak 2027');
    expect(guide).toContain('Google Play Console');
    expect(guide).toContain('25 USD');
    expect(guide).toContain('MDM');
    expect(guide).toContain('F-Droid');
  });

  it('contains zero banned AI words and zero fabricated keystores', () => {
    expect(guide).not.toMatch(BANNED_AI_WORDS_RE);
    expect(guide).not.toMatch(FABRICATED_PEM_RE);
  });
});
