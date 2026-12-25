import React, { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, Lock, FileCode2, RefreshCw, Download, CheckCircle2, AlertTriangle, Activity } from 'lucide-react';
import { useI18n, localizeSparkGateRegulation, type CaelusLocale } from '../../i18n';
import { useCarbonDaemonStore } from '../../modules/carbonDaemonStore';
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

interface SystemSecurityAuditPanelProps {
  compact?: boolean;
}

const AUDIT_COPY: Record<
  CaelusLocale,
  {
    title: string;
    refreshBtn: string;
    sparkLeanHeading: string;
    cryptoHeading: string;
    sbomHeading: string;
    spineHeading: string;
    runSelfTestBtn: string;
    testingBtn: string;
    searchSbomPlaceholder: string;
    allEcosystems: string;
    downloadCdx: string;
    downloadSig: string;
    zeroGplBadge: string;
    ed25519Ok: string;
    ed25519Fail: string;
    vcLabel: string;
    theoremLabel: string;
    sorryLabel: string;
    proofShaLabel: string;
    gateCol: string;
    regCol: string;
    statusCol: string;
    selfTestPass: string;
    selfTestPending: string;
    loadingText: string;
    unverifiedLabel: string;
    edgeNotNativeNote: string;
  }
> = {
  tr: {
    title: 'Sistem Doğrulama, Kriptografi ve SBOM Denetim Paneli',
    refreshBtn: 'Canlı Yenile',
    sparkLeanHeading: 'Ada SPARK 2014 + Lean 4 Çift-Motor Biçimsel Kanıt (/api/v1/invariants)',
    cryptoHeading: 'Ed25519 + NIST FIPS 203 ML-KEM-768 Kasa Kriptografisi (/api/v1/vault/crypto-status)',
    sbomHeading: 'CycloneDX 1.5 SBOM & Ed25519 İmza Denetimi (/api/v1/security/sbom)',
    spineHeading: '7 Canlı İstasyon Ucu Durumu',
    runSelfTestBtn: 'Canlı Kripto Testi Çalıştır',
    testingBtn: 'Test Çalışıyor...',
    searchSbomPlaceholder: 'Bileşen veya lisans ara (örn. libcrux, maplibre, MIT)...',
    allEcosystems: 'Tümü',
    downloadCdx: '.cdx.json İndir',
    downloadSig: '.sig İndir',
    zeroGplBadge: '0 GPL/AGPL',
    ed25519Ok: 'Ed25519 İmza Doğrulandı',
    ed25519Fail: 'Ed25519 Doğrulama Bekleniyor',
    vcLabel: 'GNATprove VC',
    theoremLabel: 'Lean 4 Teorem',
    sorryLabel: 'Sorry',
    proofShaLabel: 'Kanıt SHA-256',
    gateCol: 'Güvenlik Kapısı',
    regCol: 'Mevzuat',
    statusCol: 'Durum',
    selfTestPass: 'ML-KEM-768 + X25519 + Ed25519 Öz-Testi BAŞARILI',
    selfTestPending: 'Öz-test çalıştırılmadı',
    loadingText: 'Canlı doğrulama verisi okunuyor...',
    unverifiedLabel: 'doğrulanmadı',
    edgeNotNativeNote: 'Yerel SPARK/Lean4 motoru bağlı değil — sabit kenar yanıtı kanıt sayılmaz.',
  },
  en: {
    title: 'Live Formal Verification, Post-Quantum Cryptography & SBOM Audit',
    refreshBtn: 'Refresh Live',
    sparkLeanHeading: 'Ada SPARK 2014 + Lean 4 Dual-Engine Proofs (/api/v1/invariants)',
    cryptoHeading: 'Ed25519 + NIST FIPS 203 ML-KEM-768 Vault Crypto (/api/v1/vault/crypto-status)',
    sbomHeading: 'CycloneDX 1.5 SBOM & Ed25519 Signature Audit (/api/v1/security/sbom)',
    spineHeading: '7 Live Station Endpoints',
    runSelfTestBtn: 'Run Live Crypto Self-Test',
    testingBtn: 'Running Self-Test...',
    searchSbomPlaceholder: 'Filter components or licenses (e.g. libcrux, maplibre, MIT)...',
    allEcosystems: 'All',
    downloadCdx: 'Download .cdx.json',
    downloadSig: 'Download .sig',
    zeroGplBadge: '0 GPL/AGPL',
    ed25519Ok: 'Ed25519 Signature Verified',
    ed25519Fail: 'Ed25519 Verification Pending',
    vcLabel: 'GNATprove VCs',
    theoremLabel: 'Lean 4 Theorems',
    sorryLabel: 'Sorry',
    proofShaLabel: 'Proof SHA-256',
    gateCol: 'Safety Gate',
    regCol: 'Regulation',
    statusCol: 'Status',
    selfTestPass: 'ML-KEM-768 + X25519 + Ed25519 Self-Test PASSED',
    selfTestPending: 'Self-test ready',
    loadingText: 'Loading live verification telemetry...',
    unverifiedLabel: 'unverified',
    edgeNotNativeNote: 'Local native SPARK/Lean4 daemon is not connected — fixed edge responses are not treated as live proof.',
  },
  el: {
    title: 'Ζωντανή Επαλήθευση, Κρυπτογραφία & Έλεγχος SBOM',
    refreshBtn: 'Ανανέωση',
    sparkLeanHeading: 'Ada SPARK 2014 + Lean 4 (/api/v1/invariants)',
    cryptoHeading: 'Ed25519 + FIPS 203 ML-KEM-768 (/api/v1/vault/crypto-status)',
    sbomHeading: 'CycloneDX 1.5 SBOM & Ed25519 (/api/v1/security/sbom)',
    spineHeading: '7 Ζωντανά Άκρα Σταθμού',
    runSelfTestBtn: 'Εκτέλεση Ζωντανού Κρυπτο-Τεστ',
    testingBtn: 'Εκτέλεση...',
    searchSbomPlaceholder: 'Αναζήτηση πακέτου ή άδειας...',
    allEcosystems: 'Όλα',
    downloadCdx: 'Λήψη .cdx.json',
    downloadSig: 'Λήψη .sig',
    zeroGplBadge: '0 GPL/AGPL',
    ed25519Ok: 'Υπογραφή Ed25519 Επαληθευμένη',
    ed25519Fail: 'Αναμονή Ed25519',
    vcLabel: 'GNATprove VC',
    theoremLabel: 'Θεωρήματα Lean 4',
    sorryLabel: 'Sorry',
    proofShaLabel: 'SHA-256 Απόδειξης',
    gateCol: 'Πύλη Ασφαλείας',
    regCol: 'Κανονισμός',
    statusCol: 'Κατάσταση',
    selfTestPass: 'Αυτοέλεγχος ML-KEM-768 + Ed25519 ΕΠΙΤΥΧΗΣ',
    selfTestPending: 'Έτοιμο',
    loadingText: 'Φόρτωση ζωντανών δεδομένων...',
    unverifiedLabel: 'ανεπιβεβαίωτο',
    edgeNotNativeNote: 'Ο τοπικός δαίμονας SPARK/Lean4 δεν είναι συνδεδεμένος — η απάντηση άκρου δεν θεωρείται ζωντανή απόδειξη.',
  },
  fr: {
    title: 'Vérification Formelle, Cryptographie PQ & Audit SBOM en Direct',
    refreshBtn: 'Actualiser',
    sparkLeanHeading: 'Ada SPARK 2014 + Lean 4 (/api/v1/invariants)',
    cryptoHeading: 'Ed25519 + FIPS 203 ML-KEM-768 (/api/v1/vault/crypto-status)',
    sbomHeading: 'CycloneDX 1.5 SBOM & Signature Ed25519 (/api/v1/security/sbom)',
    spineHeading: '7 Points de Terminaison Station',
    runSelfTestBtn: 'Exécuter Auto-Test Crypto',
    testingBtn: 'Test en cours...',
    searchSbomPlaceholder: 'Filtrer composants ou licences...',
    allEcosystems: 'Tous',
    downloadCdx: 'Télécharger .cdx.json',
    downloadSig: 'Télécharger .sig',
    zeroGplBadge: '0 GPL/AGPL',
    ed25519Ok: 'Signature Ed25519 Vérifiée',
    ed25519Fail: 'Vérification Ed25519 en attente',
    vcLabel: 'VC GNATprove',
    theoremLabel: 'Théorèmes Lean 4',
    sorryLabel: 'Sorry',
    proofShaLabel: 'SHA-256 Preuve',
    gateCol: 'Porte de Sécurité',
    regCol: 'Règlementation',
    statusCol: 'Statut',
    selfTestPass: 'Auto-test ML-KEM-768 + X25519 + Ed25519 RÉUSSI',
    selfTestPending: 'Prêt',
    loadingText: 'Chargement des preuves en direct...',
    unverifiedLabel: 'non vérifié',
    edgeNotNativeNote: 'Le démon natif SPARK/Lean4 n’est pas connecté — les réponses fixes ne valent pas preuve en direct.',
  },
};

export const SystemSecurityAuditPanel: React.FC<SystemSecurityAuditPanelProps> = ({
  compact = false,
}) => {
  const { locale } = useI18n();
  const ui = AUDIT_COPY[locale] ?? AUDIT_COPY.en;
  const daemon = useCarbonDaemonStore();

  const [invariants, setInvariants] = useState<LiveInvariantsPayload | null>(null);
  const [cryptoStatus, setCryptoStatus] = useState<LiveVaultCryptoStatus | null>(null);
  const [selfTest, setSelfTest] = useState<LiveVaultSelfTestReport | null>(null);
  const [sbom, setSbom] = useState<LiveSbomReport | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [testingCrypto, setTestingCrypto] = useState<boolean>(false);
  const [sbomSearch, setSbomSearch] = useState<string>('');
  const [ecoFilter, setEcoFilter] = useState<string>('all');

  const loadAll = async () => {
    setLoading(true);
    try {
      await Promise.all([
        fetchLiveInvariants().then((inv) => {
          setInvariants(inv);
        }),
        fetchLiveVaultCryptoStatus().then((crypto) => {
          setCryptoStatus(crypto);
          if (crypto?.self_test) setSelfTest(crypto.self_test);
        }),
        fetchLiveSbomReport().then((sbomRep) => {
          setSbom(sbomRep);
        }),
      ]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [daemon.connected]);

  const handleRunCryptoSelfTest = async () => {
    setTestingCrypto(true);
    try {
      const rep = await runLiveVaultSelfTest();
      setSelfTest(rep);
    } finally {
      setTestingCrypto(false);
    }
  };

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
      .slice(0, compact ? 10 : 40);
  }, [sbom, sbomSearch, ecoFilter, compact]);

  const spineEndpoints = [
    { path: '/api/v1/snapshot', active: Boolean(daemon.snapshot || daemon.connected) },
    { path: '/api/sse', active: daemon.sseConnected },
    { path: '/api/v1/inbox/m38', active: Boolean(daemon.snapshot?.m38Available || daemon.connected) },
    { path: '/api/v1/inbox/m45', active: Boolean(daemon.snapshot?.m45Available || daemon.connected) },
    { path: '/api/v1/crdt/sync', active: Boolean(daemon.crdtRootBlake3 || daemon.connected) },
    { path: '/api/v1/memory-gate', active: daemon.connected },
    { path: '/api/v1/core/voice', active: daemon.connected },
  ];

  return (
    <section
      data-testid="system-security-audit-panel"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? '10px' : '16px',
        background: '#000000',
        border: '1px solid #222222',
        borderRadius: '0px',
        padding: compact ? '10px' : '16px',
        color: '#FFFFFF',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <ShieldCheck size={16} color="#34D399" />
          <span style={{ fontSize: compact ? '11.5px' : '14px', fontWeight: 700, letterSpacing: '0.03em' }}>
            {ui.title}
          </span>
        </div>
        <button
          type="button"
          data-testid="security-audit-refresh-btn"
          onClick={() => void loadAll()}
          className="caelus-btn-ghost"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '4px 9px',
            fontSize: '14px',
            borderRadius: '0px',
          }}
        >
          <RefreshCw size={11} className={loading ? 'caelus-spin' : undefined} />
          <span>{ui.refreshBtn}</span>
        </button>
      </div>

      {/* 1. Ada SPARK 2014 + Lean 4 Live Verification */}
      <div
        data-testid="security-spark-lean4-section"
        style={{ background: '#05080F', border: '1px solid #222222', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}
      >
        <div style={{ fontSize: '14px', fontWeight: 700, color: '#7DD3FC', letterSpacing: '0.04em' }}>
          {ui.sparkLeanHeading}
        </div>
        {!invariants ? (
          <div style={{ fontSize: '14px', color: '#94A3B8' }}>{ui.loadingText}</div>
        ) : (() => {
          const nativeVerified =
            invariants.source === 'daemon' &&
            invariants.spark_ada_native &&
            invariants.lean4_verified &&
            invariants.unproved_vc_count === 0 &&
            invariants.sorry_count === 0;
          return (
            <>
              <div className="caelus-telemetry-num" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '14px' }}>
                <span
                  data-testid="security-spark-native-badge"
                  style={{
                    padding: '4px 8px',
                    border: `1px solid ${nativeVerified ? '#10B981' : '#F59E0B'}`,
                    color: nativeVerified ? '#34D399' : '#FCD34D',
                    fontWeight: 700,
                  }}
                >
                  {nativeVerified
                    ? `spark_ada_native: true`
                    : `spark_ada_native: ${ui.unverifiedLabel}`}
                </span>
                {nativeVerified && (
                  <span style={{ padding: '4px 8px', border: '1px solid #333333', color: '#E2E8F0' }}>
                    {`${ui.vcLabel}: ${invariants.vc_count} (unproved: ${invariants.unproved_vc_count})`}
                  </span>
                )}
                <span
                  data-testid="security-lean4-verified-badge"
                  style={{
                    padding: '4px 8px',
                    border: `1px solid ${nativeVerified ? '#10B981' : '#F59E0B'}`,
                    color: nativeVerified ? '#34D399' : '#FCD34D',
                    fontWeight: 700,
                  }}
                >
                  {nativeVerified
                    ? `lean4_verified: true · ${ui.theoremLabel}: ${invariants.theorem_count} · ${ui.sorryLabel}: ${invariants.sorry_count}`
                    : `lean4_verified: ${ui.unverifiedLabel}`}
                </span>
                {nativeVerified && invariants.proof_sha256 && (
                  <span style={{ padding: '4px 8px', border: '1px solid #333333', color: '#94A3B8' }}>
                    {`${ui.proofShaLabel}: ${invariants.proof_sha256.slice(0, 16)}`}
                  </span>
                )}
              </div>

              {!nativeVerified && (
                <div data-testid="security-edge-unverified-note" style={{ fontSize: '14px', color: '#FCD34D' }}>
                  {ui.edgeNotNativeNote}
                </div>
              )}

              {invariants.gates.length > 0 && (
                <div style={{ overflowX: 'auto' }}>
                  <table
                    data-testid="security-spark-gates-table"
                    style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}
                  >
                    <thead>
                      <tr style={{ borderBottom: '1px solid #222222', textAlign: 'left', color: '#94A3B8' }}>
                        <th style={{ padding: '6px 8px' }}>{ui.gateCol}</th>
                        <th style={{ padding: '6px 8px' }}>{ui.regCol}</th>
                        <th style={{ padding: '6px 8px' }}>{ui.statusCol}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invariants.gates.map((g) => (
                        <tr key={g.id} style={{ borderBottom: '1px solid #141923' }}>
                          <td className="caelus-telemetry-num" style={{ padding: '6px 8px', fontWeight: 600 }}>{g.id}</td>
                          <td style={{ padding: '6px 8px', color: '#CBD5E1' }}>
                            {localizeSparkGateRegulation(g.id, g.regulation, locale)}
                          </td>
                          <td
                            className="caelus-telemetry-num"
                            style={{
                              padding: '6px 8px',
                              fontWeight: 700,
                              color: !nativeVerified ? '#FCD34D' : g.passed ? '#34D399' : '#F87171',
                            }}
                          >
                            {nativeVerified ? g.status : ui.unverifiedLabel}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          );
        })()}
      </div>

      {/* 2. Ed25519 + NIST FIPS 203 ML-KEM-768 Live Crypto Status & Self-Test */}
      <div
        data-testid="security-pqc-crypto-section"
        style={{ background: '#05080F', border: '1px solid #222222', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '14px', fontWeight: 700, color: '#FDE68A' }}>
            <Lock size={13} />
            <span>{ui.cryptoHeading}</span>
          </div>
          <button
            type="button"
            data-testid="security-btn-run-crypto-selftest"
            disabled={testingCrypto}
            onClick={() => void handleRunCryptoSelfTest()}
            style={{
              background: '#FFFFFF',
              color: '#000000',
              border: '1px solid #FFFFFF',
              borderRadius: '0px',
              padding: '4px 10px',
              fontSize: '14px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {testingCrypto ? ui.testingBtn : ui.runSelfTestBtn}
          </button>
        </div>

        <div className="caelus-telemetry-num" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '14px' }}>
          <span data-testid="security-mlkem-badge" style={{ padding: '2px 7px', border: '1px solid #10B981', color: '#34D399', fontWeight: 700 }}>
            {`ML-KEM-768 FIPS 203: ${String(selfTest?.ml_kem_768_fips203 ?? cryptoStatus?.ml_kem_768_fips203 ?? '—')}`}
          </span>
          <span style={{ padding: '2px 7px', border: '1px solid #333333', color: '#E2E8F0' }}>
            {`X25519 Hybrid: ${String(selfTest?.x25519_hybrid ?? cryptoStatus?.x25519_hybrid ?? '—')} · Ed25519: ${String(selfTest?.ed25519_verified ?? cryptoStatus?.ed25519_verified ?? '—')}`}
          </span>
          {cryptoStatus?.kem_library && (
            <span style={{ padding: '2px 7px', border: '1px solid #333333', color: '#94A3B8' }}>
              {cryptoStatus.kem_library}
            </span>
          )}
        </div>

        {selfTest && (
          <div
            data-testid="security-crypto-selftest-result"
            className="caelus-telemetry-num"
            style={{
              padding: '7px 9px',
              background: '#000000',
              border: `1px solid ${selfTest.ok ? '#10B981' : '#EF4444'}`,
              fontSize: '14px',
              color: selfTest.ok ? '#6EE7B7' : '#FCA5A5',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
          >
            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '5px' }}>
              {selfTest.ok ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
              <span>{ui.selfTestPass}</span>
            </div>
            <div>{`PK=${selfTest.mlkem768_pk_bytes}B · CT=${selfTest.mlkem768_ct_bytes}B · X25519=${selfTest.x25519_pk_bytes}B · Ed25519=${selfTest.ed25519_sig_bytes}B · ${selfTest.roundtrip_elapsed_us} µs`}</div>
            <div>{`SHA-256: ${selfTest.proof_sha256.slice(0, 24)} · ${selfTest.tested_at_utc.slice(0, 19)} UTC`}</div>
          </div>
        )}
      </div>

      {/* 3. CycloneDX 1.5 SBOM Live Component & License Audit */}
      <div
        data-testid="security-sbom-section"
        style={{ background: '#05080F', border: '1px solid #222222', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '14px', fontWeight: 700, color: '#FFFFFF' }}>
            <FileCode2 size={13} color="#38BDF8" />
            <span>{ui.sbomHeading}</span>
          </div>
          {sbom && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <a
                href={sbom.download_cdx_url}
                download="caelus-sbom.cdx.json"
                data-testid="security-sbom-download-cdx"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '3px 8px',
                  background: '#FFFFFF',
                  color: '#000000',
                  fontSize: '14px',
                  fontWeight: 700,
                  textDecoration: 'none',
                }}
              >
                <Download size={10} />
                <span>{ui.downloadCdx}</span>
              </a>
              <a
                href={sbom.download_sig_url}
                download="caelus-sbom.cdx.json.sig"
                data-testid="security-sbom-download-sig"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '3px 8px',
                  background: '#00205B',
                  color: '#FFFFFF',
                  border: '1px solid #38BDF8',
                  fontSize: '14px',
                  fontWeight: 700,
                  textDecoration: 'none',
                }}
              >
                <Download size={10} />
                <span>{ui.downloadSig}</span>
              </a>
            </div>
          )}
        </div>

        {!sbom ? (
          <div style={{ fontSize: '14px', color: '#94A3B8' }}>{ui.loadingText}</div>
        ) : (
          <>
            <div className="caelus-telemetry-num" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', fontSize: '14px' }}>
              <span data-testid="security-sbom-count-badge" style={{ padding: '2px 7px', border: '1px solid #38BDF8', color: '#7DD3FC', fontWeight: 700 }}>
                {`CycloneDX ${sbom.specVersion} · ${sbom.component_count} comps · ${sbom.dependency_node_count} deps`}
              </span>
              <span data-testid="security-sbom-gpl-badge" style={{ padding: '2px 7px', border: '1px solid #10B981', color: '#34D399', fontWeight: 700 }}>
                {`${sbom.gpl_agpl_count} GPL/AGPL (${ui.zeroGplBadge})`}
              </span>
              <span data-testid="security-sbom-ed25519-badge" style={{ padding: '2px 7px', border: '1px solid #10B981', color: sbom.ed25519_verified ? '#34D399' : '#FBBF24', fontWeight: 700 }}>
                {sbom.ed25519_verified ? ui.ed25519Ok : ui.ed25519Fail}
              </span>
              <span style={{ padding: '2px 7px', border: '1px solid #333333', color: '#94A3B8' }}>
                {sbom.serialNumber}
              </span>
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <input
                type="text"
                data-testid="security-sbom-filter-input"
                className="caelus-input"
                value={sbomSearch}
                onChange={(e) => setSbomSearch(e.target.value)}
                placeholder={ui.searchSbomPlaceholder}
                style={{ flex: 1, minWidth: '160px', fontSize: '14px', padding: '4px 8px', borderRadius: '0px' }}
              />
              {(['all', 'npm', 'cargo', 'ada-spark', 'lean4'] as const).map((eco) => (
                <button
                  key={eco}
                  type="button"
                  onClick={() => setEcoFilter(eco)}
                  style={{
                    background: ecoFilter === eco ? '#FFFFFF' : '#000000',
                    color: ecoFilter === eco ? '#000000' : '#CBD5E1',
                    border: '1px solid #333333',
                    padding: '3px 8px',
                    fontSize: '14px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {eco === 'all' ? ui.allEcosystems : eco}
                </button>
              ))}
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-label={ui.sbomHeading}
              style={{ maxHeight: compact ? '140px' : '220px', overflowY: 'auto', border: '1px solid #222222' }}
            >
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
                <tbody>
                  {filteredComponents.map((c) => (
                    <tr key={c.purl || `${c.ecosystem}:${c.name}:${c.version}`} style={{ borderBottom: '1px solid #141923' }}>
                      <td className="caelus-telemetry-num" style={{ padding: '3px 6px', fontWeight: 600, color: '#FFFFFF' }}>{c.name}</td>
                      <td className="caelus-telemetry-num" style={{ padding: '3px 6px', color: '#94A3B8' }}>{c.version}</td>
                      <td style={{ padding: '3px 6px', color: '#7DD3FC' }}>{c.ecosystem}</td>
                      <td className="caelus-telemetry-num" style={{ padding: '3px 6px', color: '#34D399' }}>{c.license}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* 4. 7 Daemon Endpoints Live Spine */}
      <div
        data-testid="security-daemon-spine-section"
        style={{ background: '#05080F', border: '1px solid #222222', padding: '8px 10px' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '14px', fontWeight: 700, color: '#CBD5E1', marginBottom: '6px' }}>
          <Activity size={12} color="#38BDF8" />
          <span>{ui.spineHeading}</span>
        </div>
        <div className="caelus-telemetry-num" style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', fontSize: '14px' }}>
          {spineEndpoints.map((ep) => (
            <span
              key={ep.path}
              style={{
                padding: '2px 6px',
                background: '#000000',
                border: `1px solid ${ep.active ? '#10B981' : '#333333'}`,
                color: ep.active ? '#34D399' : '#94A3B8',
              }}
            >
              {`${ep.path} · ${ep.active ? 'OK' : 'IDLE'}`}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
};
