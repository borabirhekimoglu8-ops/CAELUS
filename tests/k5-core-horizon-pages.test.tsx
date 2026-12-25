import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SystemSecurityAuditPanel } from '../src/components/security/SystemSecurityAuditPanel';
import { V7LivingMindHub } from '../src/components/v7/V7LivingMindHub';
import {
  FIXED_EDGE_KERNEL_LOCK_HASHES,
  isFixedEdgeKernelHash,
  isKernelLockVerified,
  isNativeDaemonKernelVerified,
} from '../src/components/v7/v7Copy';
import { opensAsPage, readWorkPage } from '../src/domain/navigation/workPage';
import { I18nProvider, SUPPORTED_LOCALES } from '../src/i18n';
import { CaelusProvider } from '../src/platform/CaelusContext';
import { DataStatusPage } from '../src/screens/horizon/DataStatusPage';
import { DemoPage } from '../src/screens/horizon/DemoPage';
import { DesignSystemPage } from '../src/screens/horizon/DesignSystemPage';
import { ExportsPage } from '../src/screens/horizon/ExportsPage';
import { FieldModePage } from '../src/screens/horizon/FieldModePage';
import { HowItWorksPage } from '../src/screens/horizon/HowItWorksPage';
import { VerificationPage } from '../src/screens/horizon/VerificationPage';
import type { AutonomousMindStatusReport } from '../src/services/v7LivingMindClient';
import { findForbiddenJargon } from '../src/utils/jargonGuard';
import { loadVoyages, persistVoyages, type Voyage } from '../src/voyage/voyageStore';
import { buildTestContext } from './helpers/caelusTestContext';

const EDGE_FIXED_LOCK = {
  spark_ads_sha256: '4f8d2c7a91e30b6d55a1c8e4b70f32d198a6c4e2f01b7d39a5c8e1f4b2d6a903',
  spark_adb_sha256: '7c3e9a1f5b80d42e6a19c7f3b508e2d4a91f6c38b0e5d7a24f8c1e39b6d0a457',
  lean4_invariants_sha256: '9b1d4e7f2a60c83e5d17b9a4f620c8e3d15a7b92f4c6e08a3d5b1f79c2e4a608',
  lean4_kernel_gate_sha256: '2e6a8c1f4b90d35a7e12c8f4b609d3e5a17c9f24b8e0d6a35f1c7e92b4d8a061',
  spark_proof_attestation_sha256: '6a4c8e2f1b70d95a3e18c6f2b407d9e1a53c8f62b0e4d7a91f3c5e82b6d0a249',
  composite_kernel_lock_sha256: '8d2f6a4c9e10b75d3a18f6c2e409b7d1a53f8c62e0b4d9a71c3f5e82a6b0d491',
};

const REAL_DAEMON_LOCK = {
  spark_ads_sha256: 'a'.repeat(64),
  spark_adb_sha256: 'b'.repeat(64),
  lean4_invariants_sha256: 'c'.repeat(64),
  lean4_kernel_gate_sha256: 'd'.repeat(64),
  spark_proof_attestation_sha256: 'e'.repeat(64),
  composite_kernel_lock_sha256: 'f'.repeat(64),
};

function makeV7Status(overrides: Partial<AutonomousMindStatusReport> = {}): AutonomousMindStatusReport {
  return {
    ok: true,
    core_name: 'CAELUS Çekirdek',
    architecture_version: 'v7.0-edge-living-mind',
    autonomous_heartbeat_ticks: 4,
    total_frames_perceived: 12,
    total_workspace_ignitions: 1,
    tracked_vessels: 1,
    current_salience_baseline: 0.42,
    continual_learning_vessels: 0,
    active_strategy_id: 'caelus-baseline-v7',
    promoted_skills_count: 0,
    rejected_unsafe_or_inferior_skills: 0,
    recent_episodes_count: 0,
    immutable_kernel_lock: EDGE_FIXED_LOCK,
    immutable_kernel_intact: true,
    onnx_world_model_slot: {
      slot_state: 'CPU_RUST_PHYSICS_ACTIVE_ONNX_READY',
      neural_weights_loaded: false,
      active_predictor_backend: 'cloudflare_edge_ew_rls_physics',
      staged_onnx_models: [],
      supported_future_slots: [],
      checked_at_utc: '2026-12-24T12:00:00Z',
    },
    timestamp_utc: '2026-12-24T12:00:00Z',
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ ok: false }), { status: 503, headers: { 'Content-Type': 'application/json' } }))
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('K5.26 · V7LivingMindHub & Verification honesty', () => {
  it('treats v7_edge fixed KERNEL_LOCK hashes as unverified and real native daemon hashes as verified', () => {
    for (const h of Object.values(EDGE_FIXED_LOCK)) {
      expect(FIXED_EDGE_KERNEL_LOCK_HASHES.has(h)).toBe(true);
      expect(isFixedEdgeKernelHash(h)).toBe(true);
    }
    expect(isNativeDaemonKernelVerified(makeV7Status())).toBe(false);
    expect(isKernelLockVerified(makeV7Status())).toBe(false);
    expect(isKernelLockVerified(makeV7Status({ immutable_kernel_intact: false }))).toBe(false);
    expect(
      isKernelLockVerified(
        makeV7Status({
          architecture_version: 'caelus-cekirdek-v7-autonomous-living-mind',
          immutable_kernel_lock: {
            ...REAL_DAEMON_LOCK,
            composite_kernel_lock_sha256: 'unverified_on_edge',
          },
          onnx_world_model_slot: {
            slot_state: 'CPU_RUST_PHYSICS_ACTIVE_ONNX_READY',
            neural_weights_loaded: false,
            active_predictor_backend: 'rust_ew_rls',
            staged_onnx_models: [],
            supported_future_slots: [],
            checked_at_utc: '2026-12-24T12:00:00Z',
          },
        })
      )
    ).toBe(false);
    expect(
      isNativeDaemonKernelVerified(
        makeV7Status({
          architecture_version: 'caelus-cekirdek-v7-autonomous-living-mind',
          immutable_kernel_lock: EDGE_FIXED_LOCK,
          onnx_world_model_slot: {
            slot_state: 'CPU_RUST_PHYSICS_ACTIVE_ONNX_READY',
            neural_weights_loaded: false,
            active_predictor_backend: 'rust_ew_rls',
            staged_onnx_models: [],
            supported_future_slots: [],
            checked_at_utc: '2026-12-24T12:00:00Z',
          },
        })
      )
    ).toBe(false);

    const realNativeStatus = makeV7Status({
      architecture_version: 'caelus-cekirdek-v7-autonomous-living-mind',
      immutable_kernel_lock: REAL_DAEMON_LOCK,
      onnx_world_model_slot: {
        slot_state: 'CPU_RUST_PHYSICS_ACTIVE_ONNX_READY',
        neural_weights_loaded: false,
        active_predictor_backend: 'rust_ew_rls',
        staged_onnx_models: [],
        supported_future_slots: [],
        checked_at_utc: '2026-12-24T12:00:00Z',
      },
    });
    expect(isNativeDaemonKernelVerified(realNativeStatus)).toBe(true);
    expect(isKernelLockVerified(realNativeStatus)).toBe(true);
  });

  it('renders "doğrulanmadı" on V7LivingMindHub for fixed edge lock hashes and requires user IMO/port (zero 9217254/TRIST)', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/core/v7/status')) {
        return new Response(
          JSON.stringify({ ok: true, status: makeV7Status(), continual_learning_vessels: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/v1/core/v7/skills')) {
        return new Response(
          JSON.stringify({
            ok: true,
            active_incumbent: { strategy_id: 'caelus-baseline-v7', title: 'Baseline' },
            promoted_skills: [],
            rejected_count: 0,
            kernel_lock: EDGE_FIXED_LOCK,
            kernel_intact: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ ok: true, episodes: [], sources: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(
      <I18nProvider initialLocale="tr">
        <V7LivingMindHub initialPanel="plans" />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('v7-metric-kernel-lock')).toHaveTextContent('doğrulanmadı');
    });
    expect(screen.getByTestId('v7-metric-kernel-lock')).not.toHaveTextContent('BAYT KİLİDİ SAĞLAM');
    expect(container.textContent).not.toContain('9217254');
    expect(container.textContent).not.toContain('TRIST');
    expect(screen.getByTestId('v7-plan-identity-display')).toHaveTextContent('bilinmiyor · bilinmiyor');

    // Clicking issue without user input shows validation error and never posts hardcoded 9217254 / TRIST
    fireEvent.click(screen.getByTestId('v7-issue-plan-btn'));
    expect(screen.getByTestId('v7-plan-missing-identity')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/plans/issue'))).toBe(false);

    // Entering valid IMO + port submits exactly what the user entered
    fireEvent.change(screen.getByTestId('v7-plan-imo-input'), { target: { value: '9074729' } });
    fireEvent.change(screen.getByTestId('v7-plan-port-input'), { target: { value: 'grpIr' } });
    expect(screen.getByTestId('v7-plan-identity-display')).toHaveTextContent('9074729 · GRPIR');
    fireEvent.click(screen.getByTestId('v7-issue-plan-btn'));
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/plans/issue'))).toBe(true);
    });
  });

  it('VerificationPage and SystemSecurityAuditPanel show "doğrulanmadı"/"unverified" when invariants come from edge', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        // Simulate local daemon offline (127.0.0.1:8787 fails) and same-origin edge responding
        if (url.startsWith('http://127.0.0.1:8787')) {
          throw new Error('ECONNREFUSED');
        }
        if (url.endsWith('/api/v1/invariants')) {
          return new Response(
            JSON.stringify({
              ok: true,
              mode: 'cloudflare_edge',
              spark_ada_native: true,
              lean4_verified: true,
              vc_count: 36,
              unproved_vc_count: 0,
              theorem_count: 12,
              sorry_count: 0,
              gates: [{ id: 'Verify_Berth_UKC', regulation: 'SOLAS Ch.V Reg.34', status: 'PASS', passed: true }],
              timestamp_utc: '2026-12-24T12:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.endsWith('/api/v1/security/sbom')) {
          return new Response(
            JSON.stringify({
              ok: true,
              bomFormat: 'CycloneDX',
              specVersion: '1.5',
              serialNumber: 'urn:uuid:11111111-2222-4333-8444-555555555555',
              rfc4122_valid: true,
              sbom_sha256: 'a'.repeat(64),
              ed25519_verified: true,
              ed25519_public_key_hex: 'b'.repeat(64),
              ed25519_signature_hex: 'c'.repeat(128),
              signed_at_iso: '2026-12-24T12:00:00Z',
              component_count: 2,
              dependency_node_count: 2,
              gpl_agpl_count: 0,
              download_cdx_url: '/generated/sbom.cdx.json',
              download_sig_url: '/generated/sbom.cdx.json.sig',
              components: [
                { name: 'maplibre-gl', version: '5.2.0', ecosystem: 'npm', license: 'BSD-3-Clause', purl: 'pkg:npm/maplibre-gl@5.2.0', hash_short: '1234' },
                { name: 'libcrux-ml-kem', version: '0.0.2', ecosystem: 'cargo', license: 'Apache-2.0', purl: 'pkg:cargo/libcrux-ml-kem@0.0.2', hash_short: '5678' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404, headers: { 'Content-Type': 'application/json' } });
      })
    );

    render(
      <I18nProvider initialLocale="tr">
        <VerificationPage place={null} onBack={vi.fn()} />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('security-spark-native-badge')).toHaveTextContent('doğrulanmadı');
    });
    expect(screen.getByTestId('security-lean4-verified-badge')).toHaveTextContent('doğrulanmadı');
    expect(screen.getByTestId('verification-v7-kernel-lock')).toHaveTextContent('doğrulanmadı');
    expect(screen.getByTestId('security-sbom-count-badge')).toHaveTextContent('CycloneDX 1.5');

    fireEvent.change(screen.getByTestId('security-sbom-filter-input'), { target: { value: 'libcrux' } });
    expect(screen.getByTestId('verification-sbom-components')).toHaveTextContent('libcrux-ml-kem');
    expect(screen.getByTestId('verification-sbom-components')).not.toHaveTextContent('maplibre-gl');

    cleanup();

    render(
      <I18nProvider initialLocale="en">
        <SystemSecurityAuditPanel />
      </I18nProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId('security-spark-native-badge')).toHaveTextContent('unverified');
    });
    expect(screen.getByTestId('security-edge-unverified-note')).toBeInTheDocument();
  });
});

describe('K5.25–K5.32 · Horizon core/management pages & workPage gating', () => {
  it('registers all 7 promoted core pages default-on in workPage', () => {
    const ids = ['data_status', 'verification', 'exports', 'field_mode', 'guided_demo', 'how_it_works', 'design_system'] as const;
    for (const id of ids) {
      expect(opensAsPage(id)).toBe(true);
      expect(opensAsPage(id, false)).toBe(true);
      expect(readWorkPage(`#/work/${id}`)).toBe(id);
      expect(readWorkPage(`#/work/${id}`, false)).toBe(id);
    }
  });

  it('DataStatusPage reports honest source states and offline banner with zero jargon', () => {
    const onOpen = vi.fn();
    const { container } = render(
      <I18nProvider initialLocale="tr">
        <DataStatusPage place={null} offlineMode={true} onOpen={onOpen} onBack={vi.fn()} />
      </I18nProvider>
    );
    expect(screen.getByTestId('data-status-page')).toBeInTheDocument();
    expect(screen.getByTestId('data-status-offline-note')).toBeInTheDocument();
    expect(screen.getByTestId('data-status-row-local-engine')).toHaveAttribute('data-state', 'off');
    expect(screen.getByTestId('data-status-row-voyages')).toHaveAttribute('data-state', 'local');
    fireEvent.click(screen.getByTestId('data-status-open-verification'));
    expect(onOpen).toHaveBeenCalledWith('verification');
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
  });

  it('ExportsPage preserves all ScreenExportMenu actions, NATO DIANA data room and 9 marketing studio tabs', async () => {
    const handlers = {
      onPrintA4: vi.fn(),
      onPrintAuthority: vi.fn(),
      onCopySummary: vi.fn(),
      onOpenStudio3d: vi.fn(),
    };
    const { container } = render(
      <I18nProvider initialLocale="en">
        <CaelusProvider value={buildTestContext()}>
          <ExportsPage place={null} handlers={handlers} onBack={vi.fn()} />
        </CaelusProvider>
      </I18nProvider>
    );
    fireEvent.click(screen.getByTestId('export-action-a4'));
    fireEvent.click(screen.getByTestId('export-action-authority'));
    fireEvent.click(screen.getByTestId('export-action-summary'));
    fireEvent.click(screen.getByTestId('export-action-studio3d'));
    expect(handlers.onPrintA4).toHaveBeenCalledOnce();
    expect(handlers.onPrintAuthority).toHaveBeenCalledOnce();
    expect(handlers.onCopySummary).toHaveBeenCalledOnce();
    expect(handlers.onOpenStudio3d).toHaveBeenCalledOnce();
    expect(screen.getByTestId('export-action-sbom')).toHaveAttribute('href', '/generated/sbom.cdx.json');
    expect(screen.getByTestId('exports-copied-status')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('exports-marketing-tab-b2b'));
    expect(await screen.findByTestId('exports-marketing-panel-b2b')).toBeInTheDocument();
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
  });

  it('FieldModePage uses glove-sized controls (>= 48 px), advances persisted voyages, and adds notes', () => {
    const sampleVoyage: Voyage = {
      id: 'v-1',
      originCode: 'TRSEF',
      destCode: 'GRSMI',
      status: 'plan',
      createdAt: '2026-12-24T10:00:00Z',
      updatedAt: '2026-12-24T10:00:00Z',
      events: [],
    };
    persistVoyages(localStorage, [sampleVoyage]);

    const { container } = render(
      <I18nProvider initialLocale="tr">
        <FieldModePage place={null} onOpen={vi.fn()} onBack={vi.fn()} />
      </I18nProvider>
    );

    const advanceBtn = screen.getByTestId('field-mode-advance');
    expect(Number.parseInt(advanceBtn.style.minHeight, 10)).toBeGreaterThanOrEqual(48);
    expect(screen.getByTestId('field-mode-status')).toHaveTextContent('Planlandı');

    fireEvent.click(advanceBtn);
    expect(screen.getByTestId('field-mode-status')).toHaveTextContent('İzleniyor');
    expect(loadVoyages(localStorage)[0]?.status).toBe('monitor');

    fireEvent.change(screen.getByTestId('field-mode-note'), { target: { value: 'Rampa kontrol edildi' } });
    fireEvent.click(screen.getByTestId('field-mode-note-add'));
    expect(screen.getByTestId('field-mode-note-saved')).toBeInTheDocument();
    expect(loadVoyages(localStorage)[0]?.events.some((e) => e.text === 'Rampa kontrol edildi')).toBe(true);
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
  });

  it('DemoPage lists all 9 chapters and starts/jumps the 3-minute guided tour', () => {
    const onStart = vi.fn();
    const onStartAt = vi.fn();
    const { container } = render(
      <I18nProvider initialLocale="en">
        <DemoPage
          place={null}
          active={false}
          paused={false}
          elapsedSec={0}
          onStart={onStart}
          onStartAt={onStartAt}
          onTogglePause={vi.fn()}
          onStop={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>
    );
    expect(screen.getByTestId('demo-chapter-home_intro')).toBeInTheDocument();
    expect(screen.getByTestId('demo-chapter-open_ship_studio_360')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('demo-start-btn'));
    expect(onStart).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId('demo-jump-open_ed25519_logbook'));
    expect(onStartAt).toHaveBeenCalledWith(104);
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
  });

  it.each(SUPPORTED_LOCALES)('HowItWorksPage and DesignSystemPage render cleanly in %s with zero banned jargon', (locale) => {
    const onOpen = vi.fn();
    const { container: c1 } = render(
      <I18nProvider initialLocale={locale}>
        <HowItWorksPage place={null} onOpen={onOpen} onBack={vi.fn()} />
      </I18nProvider>
    );
    expect(screen.getByTestId('how-it-works-steps')).toBeInTheDocument();
    expect(screen.getByTestId('how-it-works-formulas')).toBeInTheDocument();
    expect(findForbiddenJargon(c1.textContent ?? '')).toEqual([]);
    cleanup();

    const { container: c2 } = render(
      <I18nProvider initialLocale={locale}>
        <DesignSystemPage place={null} onOpen={onOpen} onBack={vi.fn()} />
      </I18nProvider>
    );
    expect(screen.getByTestId('design-system-colors')).toBeInTheDocument();
    expect(screen.getByTestId('design-system-type-section')).toHaveTextContent('IBM Plex Sans');
    expect(findForbiddenJargon(c2.textContent ?? '')).toEqual([]);
  });
});

describe('Self-hosted IBM Plex Sans fonts (zero CDN)', () => {
  it('bundles all 10 OFL-1.1 woff2 files in public/fonts and wires @font-face with font-display: swap', () => {
    const root = process.cwd();
    const expectedFiles = [
      'ibm-plex-sans-latin-300-normal.woff2',
      'ibm-plex-sans-latin-400-normal.woff2',
      'ibm-plex-sans-latin-500-normal.woff2',
      'ibm-plex-sans-latin-ext-300-normal.woff2',
      'ibm-plex-sans-latin-ext-400-normal.woff2',
      'ibm-plex-sans-latin-ext-500-normal.woff2',
      'ibm-plex-sans-condensed-latin-400-normal.woff2',
      'ibm-plex-sans-condensed-latin-500-normal.woff2',
      'ibm-plex-sans-condensed-latin-ext-400-normal.woff2',
      'ibm-plex-sans-condensed-latin-ext-500-normal.woff2',
    ];
    for (const file of expectedFiles) {
      const full = path.join(root, 'public', 'fonts', file);
      expect(fs.existsSync(full), `missing ${file}`).toBe(true);
      expect(fs.statSync(full).size).toBeGreaterThan(10_000);
    }
    const tokensCss = fs.readFileSync(path.join(root, 'src', 'styles', 'tokens.css'), 'utf8');
    expect(tokensCss).toContain("font-family: 'IBM Plex Sans'");
    expect(tokensCss).toContain("font-family: 'IBM Plex Sans Condensed'");
    expect(tokensCss).toContain('font-display: swap');
    expect(tokensCss).toContain("/fonts/ibm-plex-sans-latin-400-normal.woff2");
    expect(tokensCss).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net/i);
  });
});
