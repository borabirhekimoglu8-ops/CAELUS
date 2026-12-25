import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeEdgePolicySha256,
  handleV7CoreEdgeRoute,
  verifyKernelAttestationBundle,
  type V7KernelAttestationBundle,
  type V7KernelAttestationHashes,
} from '../../functions/api/v1/core/v7_edge';
import {
  FIXED_EDGE_KERNEL_LOCK_HASHES,
  isKernelLockVerified,
} from '../../src/components/v7/v7Copy';
import type { AutonomousMindStatusReport } from '../../src/services/v7LivingMindClient';

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(',')}}`;
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return toHex(new Uint8Array(buf));
}

function flipLastHexBit(hex: string): string {
  const lastNibble = parseInt(hex.slice(-1), 16);
  const flipped = (lastNibble ^ 1).toString(16);
  return `${hex.slice(0, -1)}${flipped}`;
}

async function buildSignedTestAttestation(): Promise<{
  bundle: V7KernelAttestationBundle;
  publicKeyHex: string;
}> {
  const hashes: V7KernelAttestationHashes = {
    spark_ads_sha256: await sha256Hex('test:caelus_safety_gate.ads:v1'),
    spark_adb_sha256: await sha256Hex('test:caelus_safety_gate.adb:v1'),
    lean4_invariants_sha256: await sha256Hex('test:Invariants.lean:v1'),
    lean4_kernel_gate_sha256: await sha256Hex('test:KernelGate.lean:v1'),
    spark_proof_attestation_sha256: await sha256Hex('test:gnatprove-level2:v1'),
  };
  const composite = await sha256Hex(canonicalJson(hashes));
  const generatedAt = '2026-12-25T15:00:00Z';
  const kp = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
  const publicKeyHex = toHex(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));
  const signedDoc = canonicalJson({
    hashes,
    composite_kernel_lock_sha256: composite,
    generated_at_utc: generatedAt,
  });
  const sigBytes = new Uint8Array(
    await crypto.subtle.sign('Ed25519', kp.privateKey, new TextEncoder().encode(signedDoc))
  );
  return {
    bundle: {
      schema_version: 'caelus.v7.kernel_attestation/1.0',
      generated_at_utc: generatedAt,
      hashes,
      composite_kernel_lock_sha256: composite,
      ed25519_public_key_hex: publicKeyHex,
      ed25519_signature_hex: toHex(sigBytes),
    },
    publicKeyHex,
  };
}

describe('v7_edge honest runtime kernel lock verification (zero fake static hashes)', () => {
  it('contains zero legacy hardcoded fake KERNEL_LOCK SHA-256 hex strings in v7_edge.ts source', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'functions/api/v1/core/v7_edge.ts'), 'utf8');
    for (const fakeHash of FIXED_EDGE_KERNEL_LOCK_HASHES) {
      expect(src.toLowerCase()).not.toContain(fakeHash.toLowerCase());
    }
  });

  it('default Cloudflare Edge status, skills, stream, and shield report immutable_kernel_intact: false and real WebCrypto edge_policy_sha256', async () => {
    const expectedPolicySha = await computeEdgePolicySha256();
    expect(expectedPolicySha).toMatch(/^[a-f0-9]{64}$/);

    const statusRes = await handleV7CoreEdgeRoute(
      new Request('https://app.caelusmaritime.dev/api/v1/core/v7/status'),
      '/api/v1/core/v7/status'
    );
    expect(statusRes?.status).toBe(200);
    const statusBody = (await statusRes?.json()) as {
      ok: boolean;
      status: AutonomousMindStatusReport & {
        verification_mode: string;
        native_spark_verified: boolean;
        native_lean4_verified: boolean;
        edge_policy_sha256: string;
        verification_note: string;
      };
    };

    expect(statusBody.ok).toBe(true);
    expect(statusBody.status.immutable_kernel_intact).toBe(false);
    expect(statusBody.status.verification_mode).toBe('edge_unverified');
    expect(statusBody.status.native_spark_verified).toBe(false);
    expect(statusBody.status.native_lean4_verified).toBe(false);
    expect(statusBody.status.edge_policy_sha256).toBe(expectedPolicySha);
    expect(statusBody.status.verification_note).toContain('caelus_daemon');
    expect(statusBody.status.immutable_kernel_lock.spark_ads_sha256).toBeNull();
    expect(statusBody.status.immutable_kernel_lock.spark_adb_sha256).toBeNull();
    expect(statusBody.status.immutable_kernel_lock.lean4_invariants_sha256).toBeNull();
    expect(statusBody.status.immutable_kernel_lock.lean4_kernel_gate_sha256).toBeNull();
    expect(statusBody.status.immutable_kernel_lock.spark_proof_attestation_sha256).toBeNull();
    expect(statusBody.status.immutable_kernel_lock.composite_kernel_lock_sha256).toBeNull();
    expect(isKernelLockVerified(statusBody.status)).toBe(false);

    const skillsRes = await handleV7CoreEdgeRoute(
      new Request('https://app.caelusmaritime.dev/api/v1/core/v7/skills'),
      '/api/v1/core/v7/skills'
    );
    const skillsBody = (await skillsRes?.json()) as {
      immutable_safety_kernel_intact: boolean;
      verification_mode: string;
      edge_policy_sha256: string;
      kernel_lock: { composite_kernel_lock_sha256: string | null };
    };
    expect(skillsBody.immutable_safety_kernel_intact).toBe(false);
    expect(skillsBody.verification_mode).toBe('edge_unverified');
    expect(skillsBody.edge_policy_sha256).toBe(expectedPolicySha);
    expect(skillsBody.kernel_lock.composite_kernel_lock_sha256).toBeNull();

    const streamRes = await handleV7CoreEdgeRoute(
      new Request('https://app.caelusmaritime.dev/api/v1/core/v7/stream'),
      '/api/v1/core/v7/stream'
    );
    const streamText = await streamRes?.text();
    expect(streamText).toContain('"immutable_kernel_intact":false');
    expect(streamText).toContain('"verification_mode":"edge_unverified"');

    const shieldRes = await handleV7CoreEdgeRoute(
      new Request('https://app.caelusmaritime.dev/api/v1/core/v7/shield', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vessel_imo: 9321483,
          port_unlocode: 'NLRTM',
          nominal_speed_knots: 14,
          nominal_heading_deg: 0,
        }),
      }),
      '/api/v1/core/v7/shield'
    );
    expect(shieldRes?.status).toBe(200);
    const shieldBody = (await shieldRes?.json()) as {
      report: {
        dual_kernel_report: {
          spark_ada_native: boolean;
          lean4_verified: boolean;
          spark_proof_sha256: string | null;
          lean4_proof_sha256: string | null;
        };
      };
    };
    expect(shieldBody.report.dual_kernel_report.spark_ada_native).toBe(false);
    expect(shieldBody.report.dual_kernel_report.lean4_verified).toBe(false);
    expect(shieldBody.report.dual_kernel_report.spark_proof_sha256).toBeNull();
    expect(shieldBody.report.dual_kernel_report.lean4_proof_sha256).toBeNull();
  });

  it('verifies valid Ed25519 + SHA-256 runtime attestation and rejects any 1-bit tamper fail-closed', async () => {
    const { bundle, publicKeyHex } = await buildSignedTestAttestation();

    // Valid KV-supplied attestation verifies cleanly at runtime
    const kv = {
      async get(key: string) {
        return key === 'v7:kernel_attestation' ? bundle : null;
      },
    };
    const okRes = await handleV7CoreEdgeRoute(
      new Request('https://app.caelusmaritime.dev/api/v1/core/v7/status'),
      '/api/v1/core/v7/status',
      { CAELUS_KERNEL_KV: kv, CAELUS_V7_ATTESTATION_PUBKEY_HEX: publicKeyHex }
    );
    const okBody = (await okRes?.json()) as {
      status: {
        immutable_kernel_intact: boolean;
        verification_mode: string;
        native_spark_verified: boolean;
        native_lean4_verified: boolean;
        immutable_kernel_lock: { composite_kernel_lock_sha256: string | null };
      };
    };
    expect(okBody.status.immutable_kernel_intact).toBe(true);
    expect(okBody.status.verification_mode).toBe('edge_attested');
    expect(okBody.status.native_spark_verified).toBe(true);
    expect(okBody.status.native_lean4_verified).toBe(true);
    expect(okBody.status.immutable_kernel_lock.composite_kernel_lock_sha256).toBe(
      bundle.composite_kernel_lock_sha256
    );

    // 1-bit tamper in component hash fails closed
    const tamperedHashBundle: V7KernelAttestationBundle = {
      ...bundle,
      hashes: {
        ...bundle.hashes,
        spark_ads_sha256: flipLastHexBit(bundle.hashes.spark_ads_sha256),
      },
    };
    const tamperedHashRes = await verifyKernelAttestationBundle(tamperedHashBundle, publicKeyHex);
    expect(tamperedHashRes.immutable_kernel_intact).toBe(false);
    expect(tamperedHashRes.verification_mode).toBe('edge_attestation_invalid');
    expect(tamperedHashRes.immutable_kernel_lock.composite_kernel_lock_sha256).toBeNull();

    // 1-bit tamper in composite hash fails closed
    const tamperedCompositeRes = await verifyKernelAttestationBundle(
      { ...bundle, composite_kernel_lock_sha256: flipLastHexBit(bundle.composite_kernel_lock_sha256) },
      publicKeyHex
    );
    expect(tamperedCompositeRes.immutable_kernel_intact).toBe(false);
    expect(tamperedCompositeRes.verification_mode).toBe('edge_attestation_invalid');

    // 1-bit tamper in Ed25519 signature fails closed
    const tamperedSigRes = await verifyKernelAttestationBundle(
      { ...bundle, ed25519_signature_hex: flipLastHexBit(bundle.ed25519_signature_hex!) },
      publicKeyHex
    );
    expect(tamperedSigRes.immutable_kernel_intact).toBe(false);
    expect(tamperedSigRes.verification_mode).toBe('edge_attestation_invalid');

    // Wrong pinned public key fails closed
    const wrongKeyRes = await verifyKernelAttestationBundle(bundle, flipLastHexBit(publicKeyHex));
    expect(wrongKeyRes.immutable_kernel_intact).toBe(false);
    expect(wrongKeyRes.verification_mode).toBe('edge_attestation_invalid');

    // Malformed JSON string fails closed
    const badJsonRes = await verifyKernelAttestationBundle('{not-valid-json');
    expect(badJsonRes.immutable_kernel_intact).toBe(false);
    expect(badJsonRes.verification_mode).toBe('edge_attestation_invalid');

    // Legacy hardcoded fake KERNEL_LOCK hashes fail real SHA-256 recomputation
    const legacyHashes = Array.from(FIXED_EDGE_KERNEL_LOCK_HASHES);
    const legacyFakeRes = await verifyKernelAttestationBundle({
      hashes: {
        spark_ads_sha256: legacyHashes[0],
        spark_adb_sha256: legacyHashes[1],
        lean4_invariants_sha256: legacyHashes[2],
        lean4_kernel_gate_sha256: legacyHashes[3],
        spark_proof_attestation_sha256: legacyHashes[4],
      },
      composite_kernel_lock_sha256: legacyHashes[5],
    });
    expect(legacyFakeRes.immutable_kernel_intact).toBe(false);
    expect(legacyFakeRes.verification_mode).toBe('edge_attestation_invalid');
  });

  it('plans/issue and plans/execute stay honest on edge and reject 1-bit tamper and spoofed native flags', async () => {
    const issueRes = await handleV7CoreEdgeRoute(
      new Request('https://app.caelusmaritime.dev/api/v1/core/v7/plans/issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vessel_imo: 9321483, port_unlocode: 'NLRTM', commanded_speed_knots: 12.2 }),
      }),
      '/api/v1/core/v7/plans/issue'
    );
    expect(issueRes?.status).toBe(200);
    const issued = (await issueRes?.json()) as {
      ok: boolean;
      certified_plan: {
        payload: {
          spark_ada_native: boolean;
          lean4_verified: boolean;
          spark_proof_sha256: string | null;
          lean4_proof_sha256: string | null;
          effective_ukc_mm: number;
        };
        canonical_payload_sha256: string;
        pq_seal: Record<string, unknown>;
      };
    };
    expect(issued.certified_plan.payload.spark_ada_native).toBe(false);
    expect(issued.certified_plan.payload.lean4_verified).toBe(false);
    expect(issued.certified_plan.payload.spark_proof_sha256).toBeNull();
    expect(issued.certified_plan.payload.lean4_proof_sha256).toBeNull();

    // Clean execution succeeds HTTP 200 but honestly declares native SPARK/Lean4 unverified
    const execClean = await handleV7CoreEdgeRoute(
      new Request('https://app.caelusmaritime.dev/api/v1/core/v7/plans/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(issued.certified_plan),
      }),
      '/api/v1/core/v7/plans/execute'
    );
    expect(execClean?.status).toBe(200);
    const cleanBody = (await execClean?.json()) as {
      execution: {
        certification_status: string;
        spark_ada_native: boolean;
        lean4_verified: boolean;
        dual_kernel_approved: boolean;
      };
    };
    expect(cleanBody.execution.certification_status).toBe('EDGE_SIGNED_NATIVE_UNVERIFIED');
    expect(cleanBody.execution.spark_ada_native).toBe(false);
    expect(cleanBody.execution.lean4_verified).toBe(false);
    expect(cleanBody.execution.dual_kernel_approved).toBe(false);

    // 1-bit tamper in UKC payload fails closed with HTTP 403
    const tampered = structuredClone(issued.certified_plan);
    tampered.payload.effective_ukc_mm ^= 1;
    const execTampered = await handleV7CoreEdgeRoute(
      new Request('https://app.caelusmaritime.dev/api/v1/core/v7/plans/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tampered),
      }),
      '/api/v1/core/v7/plans/execute'
    );
    expect(execTampered?.status).toBe(403);
  });

  it('isKernelLockVerified() rejects edge, null, empty, unverified_on_edge, and legacy fixed hashes while accepting genuine native daemon status', () => {
    expect(isKernelLockVerified(null)).toBe(false);
    expect(isKernelLockVerified(undefined)).toBe(false);

    const nativeBase: AutonomousMindStatusReport = {
      ok: true,
      core_name: 'CAELUS Çekirdek',
      architecture_version: 'caelus-cekirdek-v7-autonomous-living-mind',
      autonomous_heartbeat_ticks: 7,
      total_frames_perceived: 20,
      total_workspace_ignitions: 2,
      tracked_vessels: 3,
      current_salience_baseline: 0.35,
      continual_learning_vessels: 1,
      active_strategy_id: 'caelus-baseline-v7',
      promoted_skills_count: 1,
      rejected_unsafe_or_inferior_skills: 1,
      recent_episodes_count: 2,
      immutable_kernel_lock: {
        spark_ads_sha256: '1'.repeat(64),
        spark_adb_sha256: '2'.repeat(64),
        lean4_invariants_sha256: '3'.repeat(64),
        lean4_kernel_gate_sha256: '4'.repeat(64),
        spark_proof_attestation_sha256: '5'.repeat(64),
        composite_kernel_lock_sha256: '6'.repeat(64),
      },
      immutable_kernel_intact: true,
      onnx_world_model_slot: {
        slot_state: 'DETERMINISTIC_PHYSICS_ACTIVE_ONNX_SLOT_READY_NO_WEIGHTS',
        neural_weights_loaded: false,
        active_predictor_backend: 'rust_ew_rls',
        staged_onnx_models: [],
        supported_future_slots: [],
        checked_at_utc: '2026-12-25T15:00:00Z',
      },
      timestamp_utc: '2026-12-25T15:00:00Z',
    };

    expect(isKernelLockVerified(nativeBase)).toBe(true);
    expect(isKernelLockVerified({ ...nativeBase, immutable_kernel_intact: false })).toBe(false);
    expect(
      isKernelLockVerified({
        ...nativeBase,
        immutable_kernel_lock: {
          ...nativeBase.immutable_kernel_lock,
          composite_kernel_lock_sha256: 'unverified_on_edge',
        },
      })
    ).toBe(false);
    expect(
      isKernelLockVerified({
        ...nativeBase,
        immutable_kernel_lock: {
          ...nativeBase.immutable_kernel_lock,
          spark_proof_attestation_sha256: '',
        },
      })
    ).toBe(false);
    expect(
      isKernelLockVerified({
        ...nativeBase,
        architecture_version: 'v7.0-edge-living-mind',
      })
    ).toBe(false);
  });
});
