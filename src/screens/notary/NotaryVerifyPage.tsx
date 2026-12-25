/**
 * Public, accountless, 100% browser-local Notary seal verification page (`Phase 6.5`).
 *
 * Accessible at `/notary/verify` and `#/notary/verify` without sign-in.
 * - NEVER uploads the file, its contents or its hash to any server.
 * - Verifies exact RFC 8785 canonical JSON bytes, SHA-256 and Ed25519 signature locally in the
 *   browser against published keys (including rotated historical keys, while rejecting compromised
 *   or out-of-window keys).
 * - Even 1 changed byte fails visibly (`BYTES_CHANGED` / `SIGNATURE_WRONG` / `NOT_A_SEALED_FILE`).
 */
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { K7HorizonShell, K7Section } from '../../components/notary/K7HorizonShell';
import { NOTARY_COPY } from '../../components/notary/notaryCopy';
import { SplitTimelineView } from '../../components/notary/SplitTimelineView';
import { fetchPublishedNotaryKeys } from '../../domain/notary/client';
import { exportNotaryJson, exportNotaryPdf } from '../../domain/notary/exportNotary';
import { NOTARY_PUBLISHED_KEYS } from '../../domain/notary/publishedKeys';
import { checkSealedFile, type NotaryPublicKey, type SealCheck } from '../../domain/notary/seal';
import { useI18n } from '../../i18n';
import { useK7DomainCopy } from '../../i18n/extra/k7/loader';
import { downloadLocalBytes } from './downloadBlob';

export interface NotaryVerifyPageProps {
  /** Optional key list override for deterministic offline / rotated-key tests. */
  readonly keysOverride?: readonly NotaryPublicKey[];
}

export function NotaryVerifyPage({ keysOverride }: NotaryVerifyPageProps = {}) {
  const { locale, uiLocale } = useI18n();
  const copy = useK7DomainCopy('notary', NOTARY_COPY, uiLocale);
  const vCopy = copy.verifyPage;

  const [keys, setKeys] = useState<readonly NotaryPublicKey[]>(keysOverride ?? NOTARY_PUBLISHED_KEYS);
  const [keySource, setKeySource] = useState<'live' | 'bundled'>('bundled');
  const [checkedFileName, setCheckedFileName] = useState<string | null>(null);
  const [checkedByteLength, setCheckedByteLength] = useState<number | null>(null);
  const [result, setResult] = useState<SealCheck | null>(null);
  const [rawBytes, setRawBytes] = useState<Uint8Array | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const readSeqRef = useRef(0);

  useEffect(() => {
    if (keysOverride) {
      setKeys(keysOverride);
      return;
    }
    let alive = true;
    void fetchPublishedNotaryKeys().then((loaded) => {
      if (!alive) return;
      setKeys(loaded.keys);
      setKeySource(loaded.source);
    });
    return () => {
      alive = false;
    };
  }, [keysOverride]);

  // Single authoritative verification pass whenever loaded bytes or published keys change.
  useEffect(() => {
    if (!rawBytes) return;
    let alive = true;
    setResult(null);
    void checkSealedFile(rawBytes, keys).then((check) => {
      if (alive) setResult(check);
    });
    return () => {
      alive = false;
    };
  }, [keys, rawBytes]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const seq = ++readSeqRef.current;
    // Clear any previous file's verdict immediately so stale "valid" badges never linger.
    setResult(null);
    setRawBytes(null);
    setCheckedFileName(file.name);
    setCheckedByteLength(file.size);
    const buf = await file.arrayBuffer();
    if (readSeqRef.current !== seq) return;
    const bytes = new Uint8Array(buf);
    setCheckedByteLength(bytes.byteLength);
    setRawBytes(bytes);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    await handleFile(file);
  };

  const title =
    result?.status === 'valid'
      ? vCopy.titleValid(result.file.record.vessel.name, result.file.record.port.name)
      : result?.status === 'broken'
        ? vCopy.titleBroken
        : vCopy.titleIdle;

  return (
    <K7HorizonShell
      testId="notary-verify-page"
      activeRoute="notary-verify"
      eyebrow={copy.verifyEyebrow}
      title={title}
      lead={<span data-testid="notary-verify-local-guarantee">{vCopy.leadLocalOnly}</span>}
    >
      <div className="k7-legal-banner" data-testid="notary-verify-legal-limit">
        <p>{copy.integrityLimit}</p>
        <p>{copy.legalLimit}</p>
      </div>

      <K7Section title={vCopy.selectSealedJson} note={vCopy.dropHint} testId="notary-verify-input-section">
        <div
          className="k7-dropzone"
          data-testid="notary-verify-dropzone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => void handleDrop(e)}
        >
          <p style={{ margin: 0, fontSize: 15, color: 'var(--k7-quiet)' }}>{vCopy.dropHint}</p>
          <div className="k7-actions" style={{ marginTop: 4 }}>
            <label className="k7-btn k7-btn-primary" style={{ cursor: 'pointer' }}>
              <span>{vCopy.selectSealedJson}</span>
              <input
                type="file"
                accept=".json,application/json"
                data-testid="notary-verify-file-input"
                style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
                onChange={(e) => void handleFile(e.target.files?.[0])}
              />
            </label>
          </div>
          {checkedFileName && (
            <p style={{ margin: 0, fontSize: 14, color: 'var(--k7-quiet)' }} data-testid="notary-verify-file-meta">
              {copy.fileSizeLine(checkedFileName, checkedByteLength ?? 0)}
            </p>
          )}
        </div>

        {result && result.status === 'broken' && (
          <div
            className="k7-status-broken"
            role="alert"
            data-testid="notary-verify-verdict"
            data-status="broken"
            data-reason={result.reason}
            style={{ marginTop: 16 }}
          >
            <strong style={{ display: 'block', fontSize: 17, marginBottom: 6 }}>{vCopy.brokenHeading}</strong>
            <p style={{ margin: 0, fontSize: 15 }}>{vCopy.reasons[result.reason]}</p>
            <p className="k7-mono" style={{ margin: '6px 0 0' }}>
              {result.reason}
            </p>
          </div>
        )}

        {result && result.status === 'cannot_check' && (
          <div
            className="k7-status-broken"
            role="alert"
            data-testid="notary-verify-verdict"
            data-status="cannot_check"
            data-reason={result.reason}
            style={{ marginTop: 16 }}
          >
            <strong style={{ display: 'block', fontSize: 17, marginBottom: 6 }}>{vCopy.cannotCheckHeading}</strong>
            <p style={{ margin: 0, fontSize: 15 }}>{vCopy.reasons.ED25519_NOT_SUPPORTED}</p>
          </div>
        )}

        {result && result.status === 'valid' && (
          <div
            className="k7-status-valid"
            data-testid="notary-verify-verdict"
            data-status="valid"
            data-key-id={result.key.key_id}
            style={{ marginTop: 16 }}
          >
            <strong style={{ display: 'block', fontSize: 18, marginBottom: 8 }}>{vCopy.validHeading}</strong>
            <dl className="k7-dl">
              <div>
                <dt>{copy.vesselNameLabel}</dt>
                <dd>
                  {result.file.record.vessel.name}
                  {result.file.record.vessel.imo ? ` · IMO ${result.file.record.vessel.imo}` : ''}
                </dd>
              </div>
              <div>
                <dt>{copy.portNameLabel}</dt>
                <dd>
                  {result.file.record.port.name}
                  {result.file.record.port.unlocode ? ` (${result.file.record.port.unlocode})` : ''} ·{' '}
                  {result.file.record.port.time_zone}
                </dd>
              </div>
              <div>
                <dt>{copy.sha256JcsLabel}</dt>
                <dd className="k7-mono" data-testid="notary-verify-sha256">
                  {result.file.seal.record_sha256}
                </dd>
              </div>
              <div>
                <dt>{copy.ed25519KeyIdLabel}</dt>
                <dd data-testid="notary-verify-key-id">
                  <span className="k7-mono">{result.key.key_id}</span>
                  <div style={{ fontSize: 14, color: 'var(--k7-quiet)', marginTop: 2 }}>
                    {result.key.valid_until_utc
                      ? vCopy.historicalKeyNote(result.key.valid_until_utc)
                      : vCopy.activeKeyNote}
                  </div>
                </dd>
              </div>
              <div>
                <dt>{copy.sealedUtcLabel}</dt>
                <dd className="k7-mono">{result.file.seal.sealed_at_utc}</dd>
              </div>
              <div>
                <dt>{copy.laytimeRecheckLabel}</dt>
                <dd data-testid="notary-verify-calculation">
                  {result.calculation === 'reproduced'
                    ? vCopy.calculationReproduced
                    : result.calculation === 'differs'
                      ? vCopy.calculationDiffers
                      : vCopy.calculationNone}
                </dd>
              </div>
            </dl>

            <div className="k7-actions">
              <button
                type="button"
                className="k7-btn"
                data-testid="notary-verify-export-pdf"
                disabled={exportingPdf}
                onClick={async () => {
                  setExportingPdf(true);
                  try {
                    const out = await exportNotaryPdf(result.file, { locale });
                    downloadLocalBytes(out.bytes, out.filename, 'application/pdf');
                  } finally {
                    setExportingPdf(false);
                  }
                }}
              >
                {copy.exportPdfBtn}
              </button>
              <button
                type="button"
                className="k7-btn"
                data-testid="notary-verify-export-json"
                onClick={() => {
                  const out = exportNotaryJson(result.file);
                  downloadLocalBytes(out.bytes, out.filename, 'application/json;charset=utf-8');
                }}
              >
                {copy.exportJsonBtn}
              </button>
            </div>
          </div>
        )}
      </K7Section>

      {result?.status === 'valid' && (result.file.record.laytime !== null || result.file.record.events.length > 0) && (
        <K7Section title={copy.splitHeading} note={copy.splitNote} testId="notary-verify-timeline-section">
          <SplitTimelineView record={result.file.record} copy={copy} />
        </K7Section>
      )}

      <K7Section title={vCopy.keysHeading} note={vCopy.keysNote(keySource)} testId="notary-verify-keys-section">
        <div className="k7-table-wrap">
          <table className="k7-table" data-testid="notary-verify-keys-list">
            <thead>
              <tr>
                {copy.keyTableCols.map((col) => (
                  <th key={col}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.key_id}>
                  <td className="k7-mono">{k.key_id}</td>
                  <td className="k7-mono">{k.public_key_hex}</td>
                  <td>{k.valid_from_utc.slice(0, 19).replace('T', ' ')}</td>
                  <td>
                    {k.compromised
                      ? copy.keyStatusCompromised
                      : k.valid_until_utc
                        ? k.valid_until_utc.slice(0, 19).replace('T', ' ')
                        : copy.keyStatusActive}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </K7Section>
    </K7HorizonShell>
  );
}
