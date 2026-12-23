import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as THREE from 'three';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import {
  packOpenUsdUsdzPackage,
  verifyOpenUsdUsdzPackage,
  buildOpenUsdVesselPackage,
} from '../src/contracts/fleetStudioIpc';
import {
  ensureCutawayAnatomyNodes,
  applyCutawayAndWireframeState,
  CUTAWAY_NODE_NAMES,
} from '../src/three/cutawayAnatomy';
import { WorldMonitorTab } from '../src/components/WorldMonitorTab';
import { FloatingVoiceAssistant } from '../src/components/FloatingVoiceAssistant';
import { SystemSecurityAuditPanel } from '../src/components/security/SystemSecurityAuditPanel';
import { MARITIME_CAMERA_PRESETS, buildStraitTssCorridorsGeoJson } from '../src/map/maritimeTssCorridors';

const REPO_ROOT = process.cwd();

const FORBIDDEN_V6_PHRASES = [
  'komuta alanı',
  'egemen komuta',
  'egemen platform',
  'yeni nesil',
  'operasyon resmi',
  'taktik',
  'asistan',
  'devrimsel',
  'sinerji',
];

describe('CAELUS v6 — NEON Mandatory Verification Suite (Logo, MapLibre/TSS, Cutaway 3D, OpenUSD 64B, CAELUS Çekirdek, SBOM & Zero-Static)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('1. Corporate 3-crescent SVG logos and favicon are clean (zero broken caelusCoreBg path, 12 compass ticks)', () => {
    const logoDark = fs.readFileSync(path.join(REPO_ROOT, 'public/brand/caelus-logo.svg'), 'utf8');
    const logoDay = fs.readFileSync(path.join(REPO_ROOT, 'public/brand/caelus-logo-day.svg'), 'utf8');
    const favicon = fs.readFileSync(path.join(REPO_ROOT, 'public/favicon.svg'), 'utf8');

    expect(logoDark).toContain('viewBox="0 0 256 256"');
    expect(logoDark).toContain('#0F2B4C');
    expect(logoDark).not.toContain('d="caelusCoreBg"');
    expect(logoDay).not.toContain('d="caelusCoreBg"');
    expect(logoDay).toContain('M 194 68');
    expect(favicon).toContain('viewBox="0 0 256 256"');

    // Verify 12 compass ticks exist on the master emblem
    const tickMatches = logoDark.match(/<line\b/g) ?? [];
    expect(tickMatches.length).toBeGreaterThanOrEqual(12);
  });

  it('2. OpenUSD .usdz packer produces real STORED PKZIP with strict 64-byte alignment and #usda 1.0 first entry (zero fake PXR-USDC header)', () => {
    const pkg = buildOpenUsdVesselPackage({
      imoNumber: '9074729',
      vesselName: 'MV ANADOLU EXPRESS',
      companyName: 'CAELUS MARITIME',
      hullArchetype: 'CARGO_TANKER',
      loaMeters: 185,
      beamMeters: 28,
      draftMeters: 9.2,
      flipBowZ: false,
      brandColorHex: '#00205B',
      executionTier: 'CPU_NATIVE_INT8',
      triangleCount: 18420,
      glbSha256: 'a'.repeat(64),
      adaSparkGateVerified: true,
    });

    expect(pkg.usdaText.startsWith('#usda 1.0')).toBe(true);
    expect(pkg.usdzAligned64b).toBe(true);
    expect(pkg.usdzFilename).toBe('IMO_9074729_CAELUS_OpenUSD.usdz');

    // Must never start with fake PXR-USDC bytes
    const headerAscii = new TextDecoder().decode(pkg.usdzBytes.subarray(0, 8));
    expect(headerAscii.startsWith('PXR-USDC')).toBe(false);
    expect(headerAscii.startsWith('PK')).toBe(true);

    // Pack multi-entry USDZ (USDA + embedded GLB payload) and verify strict 64-byte alignment on every entry
    const dummyGlb = new Uint8Array(1234);
    dummyGlb.set([0x67, 0x6c, 0x54, 0x46], 0);
    const multiUsdz = packOpenUsdUsdzPackage(pkg.usdaText, [
      { path: 'geometry/hull.glb', bytes: dummyGlb },
    ]);
    const check = verifyOpenUsdUsdzPackage(multiUsdz);
    expect(check.valid).toBe(true);
    expect(check.entries).toHaveLength(2);
    expect(check.entries[0].path).toBe('vessel.usda');
    expect(check.entries[0].aligned64b).toBe(true);
    expect(check.entries[0].dataOffset % 64).toBe(0);
    expect(check.entries[1].path).toBe('geometry/hull.glb');
    expect(check.entries[1].aligned64b).toBe(true);
    expect(check.entries[1].dataOffset % 64).toBe(0);
  });

  it('3. 3D Cutaway Anatomy guarantees hull_outer, engine_room_cutaway, cargo_holds_or_tanks, propulsion_rudder and toggles outer hull transparency', () => {
    const vesselRoot = new THREE.Group();
    const outerMat = new THREE.MeshStandardMaterial({ color: '#1E293B', opacity: 1, transparent: false });
    const outerMesh = new THREE.Mesh(new THREE.BoxGeometry(120, 12, 20), outerMat);
    outerMesh.name = 'outer_shell_mesh';
    vesselRoot.add(outerMesh);

    const attached = ensureCutawayAnatomyNodes(vesselRoot, 120, 20, 6.5);
    expect(attached.hasHullOuter).toBe(true);
    expect(attached.hasEngineRoom).toBe(true);
    expect(attached.hasCargoHolds).toBe(true);
    expect(attached.hasPropulsion).toBe(true);
    for (const nodeName of CUTAWAY_NODE_NAMES) {
      expect(vesselRoot.getObjectByName(nodeName)).toBeTruthy();
    }

    // Activate cutaway mode -> internal machinery visible, outer hull translucent
    applyCutawayAndWireframeState(vesselRoot, { cutawayEnabled: true, wireframeEnabled: false });
    expect(vesselRoot.getObjectByName('engine_room_cutaway')?.visible).toBe(true);
    expect(vesselRoot.getObjectByName('cargo_holds_or_tanks')?.visible).toBe(true);
    expect(vesselRoot.getObjectByName('propulsion_rudder')?.visible).toBe(true);
    expect(outerMat.transparent).toBe(true);
    expect(outerMat.opacity).toBeLessThan(0.5);

    // Deactivate cutaway mode -> restores opaque outer hull
    applyCutawayAndWireframeState(vesselRoot, { cutawayEnabled: false, wireframeEnabled: true });
    expect(vesselRoot.getObjectByName('engine_room_cutaway')?.visible).toBe(false);
    expect(outerMat.wireframe).toBe(true);
    expect(outerMat.opacity).toBe(1);
  });

  it('4. MapLibre v5 TSS corridors and 12 worldwide camera presets are complete and valid', () => {
    expect(MARITIME_CAMERA_PRESETS.map((p) => p.id)).toEqual([
      'global',
      'malacca',
      'hormuz',
      'bab_el_mandeb',
      'suez',
      'gibraltar',
      'dover',
      'panama',
      'istanbul_strait',
      'canakkale_strait',
      'aegean',
      'east_med',
    ]);
    const tss = buildStraitTssCorridorsGeoJson();
    expect(tss.type).toBe('FeatureCollection');
    expect(tss.features.length).toBeGreaterThanOrEqual(4);
    expect(fs.existsSync(path.join(REPO_ROOT, 'public/tiles/basemap.pmtiles'))).toBe(true);
  });

  it('5. Signed CycloneDX 1.5 SBOM has valid RFC 4122 UUID, npm+Cargo+formal components, 0 GPL/AGPL, and valid Ed25519 signature', () => {
    const sbomPath = path.join(REPO_ROOT, 'public/generated/sbom.cdx.json');
    const sigPath = path.join(REPO_ROOT, 'public/generated/sbom.cdx.json.sig');
    expect(fs.existsSync(sbomPath)).toBe(true);
    expect(fs.existsSync(sigPath)).toBe(true);

    const sbomRaw = fs.readFileSync(sbomPath, 'utf8');
    const sbom = JSON.parse(sbomRaw) as {
      bomFormat: string;
      specVersion: string;
      serialNumber: string;
      components: Array<{ name: string; properties?: Array<{ name: string; value: string }> }>;
      dependencies?: Array<unknown>;
    };
    const sig = JSON.parse(fs.readFileSync(sigPath, 'utf8')) as {
      algorithm: string;
      sbomSha256Hex: string;
      publicKeyHex: string;
      signatureHex: string;
      selfVerified: boolean;
      forbiddenCopyleftCount: number;
    };

    expect(sbom.bomFormat).toBe('CycloneDX');
    expect(sbom.specVersion).toBe('1.5');
    expect(sbom.serialNumber).toMatch(
      /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
    expect(sbom.components.length).toBeGreaterThan(200);
    expect(Array.isArray(sbom.dependencies)).toBe(true);
    expect((sbom.dependencies ?? []).length).toBeGreaterThan(20);
    expect(sig.algorithm).toMatch(/Ed25519/i);
    expect(sig.selfVerified).toBe(true);
    expect(sig.forbiddenCopyleftCount).toBe(0);

    // Cryptographically verify Ed25519 signature directly against canonical LF sbom.cdx.json bytes
    const sbomCanonical = sbomRaw.replace(/\r\n/g, '\n');
    const sha = crypto.createHash('sha256').update(sbomCanonical, 'utf8').digest('hex');
    expect(sha).toBe(sig.sbomSha256Hex);
    const spkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');
    const pubKeyDer = Buffer.concat([spkiPrefix, Buffer.from(sig.publicKeyHex, 'hex')]);
    const pubKeyObj = crypto.createPublicKey({ key: pubKeyDer, format: 'der', type: 'spki' });
    const verified = crypto.verify(
      null,
      Buffer.from(sbomCanonical, 'utf8'),
      pubKeyObj,
      Buffer.from(sig.signatureHex, 'hex')
    );
    expect(verified).toBe(true);
  });

  it('6. WorldMonitorTab contains zero hardcoded demo KPIs (625 Gemi/Gün, 812 €/ton) and renders cleanly with live/offline source labels', async () => {
    const { container } = render(
      <I18nProvider initialLocale="tr">
        <WorldMonitorTab />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('worldmonitor-tab')).toBeInTheDocument();
    });

    const text = container.textContent ?? '';
    expect(text).not.toContain('625 Gemi/Gün');
    expect(text).not.toContain('812 €/ton');
    expect(text).not.toContain('30+ yıl');
    for (const phrase of FORBIDDEN_V6_PHRASES) {
      expect(text.toLowerCase()).not.toContain(phrase);
    }
  });

  it('7. CAELUS Çekirdek panel renders the agent matrix, brain telemetry, and zero forbidden words', async () => {
    const { container } = render(
      <I18nProvider initialLocale="tr">
        <FloatingVoiceAssistant
          embeddedFullPage
          route={null}
          vessel={null}
          evalBundle={null}
          checkedSources={[]}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('caelus-core-agents-matrix')).toBeInTheDocument();
      expect(screen.getByTestId('caelus-core-brain-status')).toBeInTheDocument();
    });

    const text = container.textContent ?? '';
    expect(text).toContain('CAELUS Çekirdek');
    // Prompt 19: no fixed "7 agents" list; without a readable registry no agent is invented.
    await waitFor(() => expect(screen.getByTestId('core-agents-unreadable')).toBeInTheDocument());
    expect(text).not.toContain('7 Ajanlı');
    expect(screen.queryByTestId('core-agent-chip-caelus-vessel-harvester')).toBeNull();
    for (const phrase of FORBIDDEN_V6_PHRASES) {
      expect(text.toLowerCase()).not.toContain(phrase);
    }
  });

  it('7b. CAELUS Çekirdek shows agents that ran and folds the ones that never ran (Prompt 19)', async () => {
    const realFetch = globalThis.fetch;
    const agent = (id: string, lastRun: string | null) => ({
      id,
      sea_agent_id: id,
      title_tr: id,
      title_en: id,
      title_el: id,
      title_fr: id,
      model_tier: 'deterministic',
      status: lastRun ? 'OK' : 'IDLE',
      max_steps: 3,
      last_run_utc: lastRun,
    });
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/core/agents')) {
        return new Response(
          JSON.stringify({ core_name: 'CAELUS Core', agents: [agent('caelus-traffic-agent', '2026-12-18T10:00:00Z'), agent('caelus-spark-verifier', null)] }),
          { headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      render(
        <I18nProvider initialLocale="tr">
          <FloatingVoiceAssistant embeddedFullPage route={null} vessel={null} evalBundle={null} checkedSources={[]} />
        </I18nProvider>
      );
      await waitFor(() => expect(screen.getByTestId('core-agent-chip-caelus-traffic-agent')).toBeInTheDocument());
      const folded = screen.getByTestId('core-agents-never-run');
      expect(folded.textContent).toContain('Henüz hiç çalışmamış (1)');
      expect(folded.textContent).toContain('caelus-spark-verifier');
      expect(screen.getByTestId('caelus-core-toggle-agents-btn').textContent).toBe('AJAN (1)');
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('8. SystemSecurityAuditPanel renders live Ada SPARK, Lean 4, Ed25519+ML-KEM-768 self-test button, and SBOM table with zero forbidden words', async () => {
    const { container } = render(
      <I18nProvider initialLocale="tr">
        <SystemSecurityAuditPanel />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('system-security-audit-panel')).toBeInTheDocument();
      expect(screen.getByTestId('security-btn-run-crypto-selftest')).toBeInTheDocument();
    });

    const text = container.textContent ?? '';
    expect(text).toContain('Ada SPARK 2014');
    expect(text).toContain('Lean 4');
    expect(text).toContain('ML-KEM-768');
    expect(text).toContain('CycloneDX 1.5');
    for (const phrase of FORBIDDEN_V6_PHRASES) {
      expect(text.toLowerCase()).not.toContain(phrase);
    }
  });
});
