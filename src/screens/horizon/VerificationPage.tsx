/**
 * K5.26 · Verification & Software Inventory (SBOM): honest native formal proofs,
 * live Ed25519 + ML-KEM-768 self-test, CycloneDX 1.5 SBOM and station endpoints.
 * Fixed edge lock hashes (`v7_edge.ts` / `invariants.ts`) are NEVER presented as verified.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { isNativeDaemonKernelVerified } from '../../components/v7/v7Copy';
import { localizeSparkGateRegulation, useI18n } from '../../i18n';
import { useCarbonDaemonStore } from '../../modules/carbonDaemonStore';
import type { SeaPlace } from '../../sea/useSeaHere';
import {
  fetchLiveInvariants,
  fetchLiveSbomReport,
  fetchLiveVaultCryptoStatus,
  runLiveVaultSelfTest,
  type LiveInvariantsPayload,
  type LiveSbomReport,
  type LiveVaultCryptoStatus,
  type LiveVaultSelfTestReport,
} from '../../services/liveMaritimeFeeds';
import { fetchV7Status, type AutonomousMindStatusReport } from '../../services/v7LivingMindClient';
import { HorizonPage, PageField, PageRows, PageSection } from './HorizonPage';
import { VERIFICATION_COPY } from './verificationCopy';
import { useHorizonWords } from './words';

const ECOSYSTEMS = ['all', 'npm', 'cargo', 'ada-spark', 'lean4'] as const;

export function VerificationPage({ place, onBack }: {
  readonly place: SeaPlace | null;
  readonly onBack: () => void;
}) {
  const { locale } = useI18n();
  const copy = useHorizonWords('verification', VERIFICATION_COPY);
  const daemon = useCarbonDaemonStore();

  const [invariants, setInvariants] = useState<LiveInvariantsPayload | null>(null);
  const [v7Status, setV7Status] = useState<AutonomousMindStatusReport | null>(null);
  const [cryptoStatus, setCryptoStatus] = useState<LiveVaultCryptoStatus | null>(null);
  const [selfTest, setSelfTest] = useState<LiveVaultSelfTestReport | null>(null);
  const [sbom, setSbom] = useState<LiveSbomReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [testingCrypto, setTestingCrypto] = useState(false);
  const [sbomSearch, setSbomSearch] = useState('');
  const [ecoFilter, setEcoFilter] = useState<(typeof ECOSYSTEMS)[number]>('all');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [inv, v7, crypto, bom] = await Promise.all([
        fetchLiveInvariants(),
        fetchV7Status(),
        fetchLiveVaultCryptoStatus(),
        fetchLiveSbomReport(),
      ]);
      setInvariants(inv);
      setV7Status(v7.ok && v7.data ? v7.data.status : null);
      setCryptoStatus(crypto);
      if (crypto?.self_test) setSelfTest(crypto.self_test);
      setSbom(bom);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, daemon.connected]);

  const handleSelfTest = async () => {
    setTestingCrypto(true);
    try {
      setSelfTest(await runLiveVaultSelfTest());
    } finally {
      setTestingCrypto(false);
    }
  };

  // Fixed edge hashes/responses are NEVER treated as live native verification.
  const nativeInvariantsVerified = Boolean(
    invariants &&
      invariants.source === 'daemon' &&
      invariants.spark_ada_native &&
      invariants.lean4_verified &&
      invariants.unproved_vc_count === 0 &&
      invariants.sorry_count === 0
  );
  const v7LockVerified = isNativeDaemonKernelVerified(v7Status);

  const filteredComponents = useMemo(() => {
    if (!sbom) return [];
    const q = sbomSearch.trim().toLowerCase();
    return sbom.components
      .filter((c) => {
        if (ecoFilter !== 'all' && c.ecosystem !== ecoFilter) return false;
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.license.toLowerCase().includes(q) ||
          c.version.toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [sbom, sbomSearch, ecoFilter]);

  const spineEndpoints = [
    { path: '/api/v1/snapshot', active: Boolean(daemon.snapshot || daemon.connected) },
    { path: '/api/sse', active: daemon.sseConnected },
    { path: '/api/v1/inbox/m38', active: Boolean(daemon.snapshot?.m38Available || daemon.connected) },
    { path: '/api/v1/inbox/m45', active: Boolean(daemon.snapshot?.m45Available || daemon.connected) },
    { path: '/api/v1/crdt/sync', active: Boolean(daemon.crdtRootBlake3 || daemon.connected) },
    { path: '/api/v1/memory-gate', active: daemon.connected },
    { path: '/api/v1/core/voice', active: daemon.connected },
  ];

  const mlKemVal = selfTest?.ml_kem_768_fips203 ?? cryptoStatus?.ml_kem_768_fips203;
  const x25519Val = selfTest?.x25519_hybrid ?? cryptoStatus?.x25519_hybrid;
  const ed25519Val = selfTest?.ed25519_verified ?? cryptoStatus?.ed25519_verified;

  return (
    <HorizonPage
      testId="verification-page"
      screen="verification"
      title={nativeInvariantsVerified ? copy.titleVerified : copy.titleUnverified}
      place={place}
      onBack={onBack}
      lead={
        <>
          <p>{nativeInvariantsVerified ? copy.leadVerified : copy.leadUnverified}</p>
          <div className="hp-row">
            <button
              type="button"
              className="hp-act"
              data-testid="security-btn-run-crypto-selftest"
              disabled={testingCrypto}
              onClick={() => void handleSelfTest()}
            >
              {testingCrypto ? copy.runningSelfTest : copy.runSelfTest}
            </button>
            <button
              type="button"
              className="hp-word"
              data-testid="security-audit-refresh-btn"
              disabled={loading}
              onClick={() => void refresh()}
            >
              {loading ? copy.refreshing : copy.refresh}
            </button>
          </div>
        </>
      }
    >
      <PageSection title={copy.formalHeading} note={copy.formalNote} testId="security-spark-lean4-section">
        <PageRows
          rows={[
            {
              name: copy.sparkLabel,
              value: (
                <span data-testid="security-spark-native-badge">
                  {nativeInvariantsVerified
                    ? `${copy.verified} (${invariants!.vc_count} VC · 0 unproved)`
                    : copy.unverified}
                </span>
              ),
              note: nativeInvariantsVerified ? invariants?.spark_gate_mode : copy.v7LockEdgeNote,
            },
            {
              name: copy.leanLabel,
              value: (
                <span data-testid="security-lean4-verified-badge">
                  {nativeInvariantsVerified
                    ? `${copy.verified} (${invariants!.theorem_count} · 0 sorry)`
                    : copy.unverified}
                </span>
              ),
            },
            {
              name: copy.v7LockLabel,
              value: (
                <span data-testid="verification-v7-kernel-lock">
                  {v7LockVerified ? copy.verified : copy.unverified}
                </span>
              ),
              note: v7LockVerified
                ? v7Status?.immutable_kernel_lock?.composite_kernel_lock_sha256.slice(0, 24)
                : copy.v7LockEdgeNote,
            },
            ...(nativeInvariantsVerified && invariants?.proof_sha256
              ? [{ name: copy.proofShaLabel, value: <span className="hp-code">{invariants.proof_sha256.slice(0, 24)}</span> }]
              : []),
          ]}
        />

        {invariants && invariants.gates.length > 0 && (
          <>
            <h3>{copy.gatesHeading}</h3>
            <ul className="hp-list" data-testid="security-spark-gates-table">
              {invariants.gates.map((g) => (
                <li key={g.id} data-urgent={!nativeInvariantsVerified || !g.passed || undefined}>
                  <div className="hp-row" style={{ justifyContent: 'space-between' }}>
                    <span>{g.id}</span>
                    <strong>
                      {!nativeInvariantsVerified
                        ? copy.unverified
                        : g.passed
                          ? copy.gatePass
                          : copy.gateBlock}
                    </strong>
                  </div>
                  <small>{localizeSparkGateRegulation(g.id, g.regulation, locale)}</small>
                </li>
              ))}
            </ul>
          </>
        )}
      </PageSection>

      <PageSection title={copy.cryptoHeading} note={copy.cryptoNote} testId="security-pqc-crypto-section">
        <PageRows
          rows={[
            {
              name: copy.mlKemLabel,
              value: (
                <span data-testid="security-mlkem-badge">
                  {mlKemVal === true ? copy.verified : copy.unverified}
                </span>
              ),
              note: cryptoStatus?.kem_library,
            },
            {
              name: copy.hybridLabel,
              value: x25519Val === true ? copy.verified : copy.unverified,
            },
            {
              name: copy.ed25519Label,
              value: ed25519Val === true ? copy.verified : copy.unverified,
            },
          ]}
        />
        {selfTest && (
          <div data-testid="security-crypto-selftest-result" style={{ paddingTop: '12px' }}>
            <p><strong>{selfTest.ok ? copy.selfTestPass : copy.selfTestFail}</strong></p>
            <small className="hp-code">
              {`PK=${selfTest.mlkem768_pk_bytes}B · CT=${selfTest.mlkem768_ct_bytes}B · X25519=${selfTest.x25519_pk_bytes}B · Ed25519=${selfTest.ed25519_sig_bytes}B · ${selfTest.roundtrip_elapsed_us} µs · SHA-256 ${selfTest.proof_sha256.slice(0, 20)}`}
            </small>
          </div>
        )}
      </PageSection>

      <PageSection title={copy.sbomHeading} note={copy.sbomNote} testId="security-sbom-section">
        {!sbom ? (
          <p>{copy.loading}</p>
        ) : (
          <>
            <PageRows
              rows={[
                {
                  name: copy.componentsLabel,
                  value: (
                    <span data-testid="security-sbom-count-badge">
                      {`CycloneDX ${sbom.specVersion} · ${sbom.component_count} / ${sbom.dependency_node_count}`}
                    </span>
                  ),
                },
                {
                  name: copy.copyleftLabel,
                  value: <span data-testid="security-sbom-gpl-badge">{sbom.gpl_agpl_count}</span>,
                },
                {
                  name: copy.signatureLabel,
                  value: (
                    <span data-testid="security-sbom-ed25519-badge">
                      {sbom.ed25519_verified ? copy.verified : copy.unverified}
                    </span>
                  ),
                },
                {
                  name: copy.serialLabel,
                  value: <span className="hp-code">{sbom.serialNumber}</span>,
                },
              ]}
            />
            <div className="hp-row" style={{ marginTop: '12px' }}>
              <a
                className="hp-word"
                href={sbom.download_cdx_url}
                download="caelus-sbom.cdx.json"
                data-testid="security-sbom-download-cdx"
              >
                {copy.downloadCdx}
              </a>
              <a
                className="hp-word"
                href={sbom.download_sig_url}
                download="caelus-sbom.cdx.json.sig"
                data-testid="security-sbom-download-sig"
              >
                {copy.downloadSig}
              </a>
            </div>

            <div className="hp-form" style={{ marginTop: '16px' }}>
              <PageField name={copy.sbomFilterLabel}>
                <input
                  type="text"
                  data-testid="security-sbom-filter-input"
                  value={sbomSearch}
                  onChange={(e) => setSbomSearch(e.target.value)}
                  placeholder={copy.sbomFilterPlaceholder}
                />
              </PageField>
            </div>

            <div className="hp-chips" role="group" aria-label={copy.sbomHeading}>
              {ECOSYSTEMS.map((eco) => (
                <button
                  key={eco}
                  type="button"
                  data-testid={`sbom-eco-${eco}`}
                  aria-pressed={ecoFilter === eco}
                  onClick={() => setEcoFilter(eco)}
                >
                  {eco === 'all' ? copy.allEcosystems : eco}
                </button>
              ))}
            </div>

            <ul className="hp-list" data-testid="verification-sbom-components">
              {filteredComponents.map((c) => (
                <li key={c.purl || `${c.ecosystem}:${c.name}:${c.version}`}>
                  <div className="hp-row" style={{ justifyContent: 'space-between' }}>
                    <span>{`${c.name} ${c.version}`}</span>
                    <span>{c.license}</span>
                  </div>
                  <small>{c.ecosystem}</small>
                </li>
              ))}
            </ul>
          </>
        )}
      </PageSection>

      <PageSection title={copy.spineHeading} note={copy.spineNote} testId="security-daemon-spine-section">
        <PageRows
          rows={spineEndpoints.map((ep) => ({
            name: ep.path,
            value: ep.active ? copy.endpointActive : copy.endpointIdle,
          }))}
        />
      </PageSection>
    </HorizonPage>
  );
}
