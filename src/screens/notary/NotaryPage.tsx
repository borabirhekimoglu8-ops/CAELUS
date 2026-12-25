/**
 * Horizon-styled Port-call Notary page (`Phase 6.3` split timeline, `6.4` company sealing UI, `6.6` PDF & JSON export).
 *
 * Hard gates enforced:
 * - Zero fake/static demo data: opens blank (or with port query parameters passed from the world map).
 * - Single gold area (`#e2c68e`): appears ONLY on the disagreement gap inside `SplitTimelineView`.
 * - Mandatory integrity, legal-limit, and company-confidentiality notice always printed on screen.
 * - Unread charter terms come back as explicit open questions instead of silent defaults.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { K7HorizonShell, K7Section } from '../../components/notary/K7HorizonShell';
import { NOTARY_COPY } from '../../components/notary/notaryCopy';
import { SplitTimelineView } from '../../components/notary/SplitTimelineView';
import { companyApi, type MyCompany } from '../../data/companyApi';
import { roleAtLeast } from '../../domain/company/shipFields';
import type { NotarySealSummary } from '../../domain/notary/api';
import {
  fetchCompanySealedBytes,
  fetchPublishedNotaryKeys,
  listCompanyNotarySeals,
  sealCompanyNotaryRecord,
} from '../../domain/notary/client';
import { exportNotaryJson, exportNotaryPdf } from '../../domain/notary/exportNotary';
import type { LaytimeQuestion } from '../../domain/notary/laytime';
import { offsetMinutesAt, resolvePortClock } from '../../domain/notary/portClock';
import { NOTARY_PUBLISHED_KEYS } from '../../domain/notary/publishedKeys';
import { buildNotaryRecord, type NotaryRecordProblem } from '../../domain/notary/record';
import {
  NotaryRecordSchema,
  SealedNotaryFileSchema,
  type LaytimeCase,
  type NotaryEvent,
  type NotaryInterruption,
  type NotaryPosition,
  type NotaryRecord,
  type SealedNotaryFile,
} from '../../domain/notary/schema';
import { checkSealedFile, type NotaryPublicKey } from '../../domain/notary/seal';
import { formatUtcOffsetLabel } from '../../domain/notary/splitTimeline';
import { useI18n } from '../../i18n';
import { useK7DomainCopy } from '../../i18n/extra/k7/loader';
import { downloadLocalBytes } from './downloadBlob';

function readInitialNotaryParams(): { port: string; unlocode: string; imo: string } {
  if (typeof window === 'undefined') return { port: '', unlocode: '', imo: '' };
  const hashQ = window.location.hash.includes('?') ? window.location.hash.slice(window.location.hash.indexOf('?')) : '';
  const params = new URLSearchParams(hashQ || window.location.search);
  return {
    port: params.get('port')?.trim() ?? '',
    unlocode: params.get('unlocode')?.trim().toUpperCase() ?? '',
    imo: params.get('imo')?.replace(/\D/g, '').slice(0, 7) ?? '',
  };
}

function toUtcMinuteOrNull(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/.test(trimmed)) {
    return Number.isFinite(Date.parse(trimmed)) ? trimmed : null;
  }
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})$/.exec(trimmed);
  if (!m) return null;
  const iso = `${m[1]}T${m[2]}:00.000Z`;
  return Number.isFinite(Date.parse(iso)) && new Date(Date.parse(iso)).toISOString() === iso ? iso : null;
}

function posNum(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function formatMoneyDiff(cents: number, currency: string): string {
  const sign = cents < 0 ? '-' : '+';
  return `${sign}${currency} ${(Math.abs(cents) / 100).toFixed(2)}`;
}

export interface NotaryPageProps {
  /** Optional initial record or sealed file for deterministic UI / visual tests. */
  readonly initialTarget?: SealedNotaryFile | NotaryRecord | null;
}

export function NotaryPage({ initialTarget = null }: NotaryPageProps = {}) {
  const { locale, uiLocale } = useI18n();
  const copy = useK7DomainCopy('notary', NOTARY_COPY, uiLocale);
  const init = useMemo(readInitialNotaryParams, []);

  const [companies, setCompanies] = useState<MyCompany[]>([]);
  const [companyId, setCompanyId] = useState<string>('');
  const [seals, setSeals] = useState<NotarySealSummary[]>([]);
  const [publishedKeys, setPublishedKeys] = useState<readonly NotaryPublicKey[]>(NOTARY_PUBLISHED_KEYS);
  const [sealingAvailable, setSealingAvailable] = useState(false);

  const [activeSealed, setActiveSealed] = useState<SealedNotaryFile | null>(
    initialTarget && 'seal' in initialTarget ? initialTarget : null,
  );
  const [activeRecord, setActiveRecord] = useState<NotaryRecord | null>(
    initialTarget ? ('seal' in initialTarget ? initialTarget.record : initialTarget) : null,
  );
  const [activeSha256, setActiveSha256] = useState<string | null>(
    initialTarget && 'seal' in initialTarget ? initialTarget.seal.record_sha256 : null,
  );

  const [questions, setQuestions] = useState<LaytimeQuestion[]>([]);
  const [problems, setProblems] = useState<NotaryRecordProblem[]>([]);
  const [clockChoiceNeeded, setClockChoiceNeeded] = useState<{ before: number; after: number; changesAtUtc: string } | null>(null);
  const [chosenOffsetMin, setChosenOffsetMin] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmedSha, setConfirmedSha] = useState(false);
  const [sealingBusy, setSealingBusy] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Builder form state — 100% blank by default (zero fake ship, zero sample charter party)
  const [vesselName, setVesselName] = useState('');
  const [vesselImo, setVesselImo] = useState(init.imo);
  const [vesselMmsi, setVesselMmsi] = useState('');
  const [portName, setPortName] = useState(init.port);
  const [portUnlocode, setPortUnlocode] = useState(init.unlocode);
  const [portTimeZone, setPortTimeZone] = useState('UTC');
  const [operation, setOperation] = useState<'loading' | 'discharging'>('discharging');
  const [currency, setCurrency] = useState('USD');
  const [norUtcInput, setNorUtcInput] = useState('');
  const [completedUtcInput, setCompletedUtcInput] = useState('');
  const [cargoTonnes, setCargoTonnes] = useState('');
  const [allowanceHours, setAllowanceHours] = useState('');
  const [turnTimeHours, setTurnTimeHours] = useState('');
  const [ownerDemurrageDay, setOwnerDemurrageDay] = useState('');
  const [chartererDemurrageDay, setChartererDemurrageDay] = useState('');
  const [despatchDay, setDespatchDay] = useState('0');
  const [clauseNumber, setClauseNumber] = useState('');
  const [clauseText, setClauseText] = useState('');
  const [interruptionKind, setInterruptionKind] = useState<'' | NotaryInterruption['kind']>('');
  const [interruptionFromInput, setInterruptionFromInput] = useState('');
  const [interruptionToInput, setInterruptionToInput] = useState('');
  const [ownerStopsLaytime, setOwnerStopsLaytime] = useState(false);
  const [chartererStopsLaytime, setChartererStopsLaytime] = useState(true);
  const [includeNoDataGap, setIncludeNoDataGap] = useState(false);
  const [gapFromInput, setGapFromInput] = useState('');
  const [gapToInput, setGapToInput] = useState('');

  useEffect(() => {
    let alive = true;
    void fetchPublishedNotaryKeys().then((k) => {
      if (!alive) return;
      setPublishedKeys(k.keys);
      setSealingAvailable(k.sealingAvailable);
    });
    void companyApi
      .me()
      .then((me) => {
        if (!alive) return;
        setCompanies(me.companies);
        if (me.companies[0]) setCompanyId(me.companies[0].id);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!companyId) {
      setSeals([]);
      return;
    }
    let alive = true;
    void listCompanyNotarySeals(companyId)
      .then((rows) => {
        if (alive) setSeals(rows);
      })
      .catch(() => {
        if (alive) setSeals([]);
      });
    return () => {
      alive = false;
    };
  }, [companyId]);

  const activeCompany = companies.find((c) => c.id === companyId) ?? null;
  const canSeal = Boolean(activeCompany && roleAtLeast(activeCompany.role, 'fleet_manager'));

  const handleLoadCompanySeal = async (sealId: string) => {
    if (!companyId) return;
    setErrorMsg(null);
    try {
      const bytes = await fetchCompanySealedBytes(companyId, sealId);
      const checked = await checkSealedFile(bytes, publishedKeys);
      if (checked.status !== 'valid') {
        setErrorMsg(checked.status === 'broken' ? copy.verifyPage.reasons[checked.reason] : copy.verifyPage.reasons.ED25519_NOT_SUPPORTED);
        return;
      }
      setActiveSealed(checked.file);
      setActiveRecord(checked.file.record);
      setActiveSha256(checked.file.seal.record_sha256);
      setQuestions([]);
      setProblems([]);
      setConfirmedSha(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'LOAD_FAILED');
    }
  };

  const handleLocalFile = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    const bytes = new Uint8Array(await file.arrayBuffer());
    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      setErrorMsg(copy.verifyPage.reasons.NOT_A_SEALED_FILE);
      return;
    }
    const sealedParsed = SealedNotaryFileSchema.safeParse(raw);
    if (sealedParsed.success) {
      const checked = await checkSealedFile(bytes, publishedKeys);
      if (checked.status !== 'valid') {
        setErrorMsg(checked.status === 'broken' ? copy.verifyPage.reasons[checked.reason] : copy.verifyPage.reasons.ED25519_NOT_SUPPORTED);
        return;
      }
      setActiveSealed(checked.file);
      setActiveRecord(checked.file.record);
      setActiveSha256(checked.file.seal.record_sha256);
      setQuestions([]);
      setProblems([]);
      setConfirmedSha(false);
      return;
    }
    const recParsed = NotaryRecordSchema.safeParse(raw);
    if (recParsed.success) {
      const built = buildNotaryRecord({
        vessel: recParsed.data.vessel,
        port: recParsed.data.port,
        events: recParsed.data.events,
        laytime: recParsed.data.laytime?.case ?? null,
        corrects_sha256: recParsed.data.corrects_sha256,
      });
      if (!built.ok) {
        setQuestions(built.questions);
        setProblems(built.problems);
        return;
      }
      setActiveSealed(null);
      setActiveRecord(built.record);
      setActiveSha256(built.sha256);
      setQuestions([]);
      setProblems([]);
      setConfirmedSha(false);
      return;
    }
    setErrorMsg(copy.verifyPage.reasons.NOT_A_SEALED_FILE);
  };

  const handleBuildRecord = (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setQuestions([]);
    setProblems([]);

    const cleanVessel = vesselName.trim();
    const cleanPort = portName.trim();
    const cleanTz = portTimeZone.trim();
    if (!cleanVessel || !cleanPort || !cleanTz) {
      setErrorMsg(`${copy.vesselNameLabel} / ${copy.portNameLabel} / ${copy.portTimeZoneLabel}`);
      return;
    }

    try {
      offsetMinutesAt(0, cleanTz);
    } catch {
      setErrorMsg(`Invalid IANA time zone: ${cleanTz}`);
      return;
    }

    const norUtc = toUtcMinuteOrNull(norUtcInput);
    const completedUtc = toUtcMinuteOrNull(completedUtcInput);
    let utcOffsetMin = offsetMinutesAt(norUtc ? Date.parse(norUtc) : 0, cleanTz);

    if (norUtc && completedUtc && completedUtc >= norUtc) {
      const clock = resolvePortClock(norUtc, completedUtc, cleanTz);
      if (!clock.ok) {
        if (chosenOffsetMin === null) {
          setClockChoiceNeeded({ before: clock.before, after: clock.after, changesAtUtc: clock.changes_at_utc });
          return;
        }
        utcOffsetMin = chosenOffsetMin;
      } else {
        setClockChoiceNeeded(null);
        utcOffsetMin = clock.utc_offset_minutes;
      }
    }

    const clauses =
      clauseNumber.trim() && clauseText.trim()
        ? [{ id: 'c_1', number: clauseNumber.trim(), text: clauseText.trim() }]
        : [];
    const clauseRef = clauses[0]?.id ?? null;

    const intFrom = toUtcMinuteOrNull(interruptionFromInput);
    const intTo = toUtcMinuteOrNull(interruptionToInput);
    const interruptions: NotaryInterruption[] =
      interruptionKind && intFrom && intTo && intTo > intFrom
        ? [{ id: 'int_1', kind: interruptionKind, from_utc: intFrom, to_utc: intTo, event_ids: [] }]
        : [];

    const cargoVal = posNum(cargoTonnes);
    const allowH = posNum(allowanceHours);
    const turnH = posNum(turnTimeHours);
    const oDem = posNum(ownerDemurrageDay);
    const cDem = posNum(chartererDemurrageDay);
    const desp = posNum(despatchDay);

    const makeSide = (demurrageDay: number | null, stopsLaytime: boolean): NotaryPosition => ({
      nor_tendered_utc: norUtc ? { state: 'read', value: norUtc, clause_id: null } : { state: 'unread' },
      completed_utc: completedUtc ? { state: 'read', value: completedUtc, clause_id: null } : { state: 'unread' },
      cargo_kg: cargoVal && cargoVal > 0 ? { state: 'read', value: Math.round(cargoVal * 1000), clause_id: null } : { state: 'unread' },
      allowance:
        allowH && allowH > 0
          ? { state: 'read', value: { kind: 'fixed', minutes: Math.round(allowH * 60) }, clause_id: clauseRef }
          : { state: 'unread' },
      commencement:
        turnH !== null
          ? { state: 'read', value: { kind: 'turn_time', minutes: Math.round(turnH * 60) }, clause_id: clauseRef }
          : { state: 'unread' },
      basis: { state: 'read', value: { kind: 'SHINC' }, clause_id: clauseRef },
      holidays: { state: 'read', value: [], clause_id: null },
      worked_in_excepted: { state: 'read', value: [], clause_id: null },
      demurrage_cents_per_day:
        demurrageDay !== null ? { state: 'read', value: Math.round(demurrageDay * 100), clause_id: clauseRef } : { state: 'unread' },
      demurrage_basis: { state: 'read', value: 'pro_rata', clause_id: clauseRef },
      always_on_demurrage: { state: 'read', value: true, clause_id: clauseRef },
      despatch_cents_per_day:
        desp !== null ? { state: 'read', value: Math.round(desp * 100), clause_id: clauseRef } : { state: 'unread' },
      despatch_basis: { state: 'read', value: 'WTS', clause_id: clauseRef },
      interruptions: interruptions.map((i) => ({
        interruption_id: i.id,
        stops_laytime: stopsLaytime,
        stops_demurrage: false,
        clause_id: stopsLaytime ? clauseRef : null,
      })),
    });

    const laytimeCase: LaytimeCase = {
      operation,
      currency: /^[A-Z]{3}$/.test(currency.trim().toUpperCase()) ? currency.trim().toUpperCase() : 'USD',
      utc_offset_minutes: utcOffsetMin,
      clauses,
      interruptions,
      owner: makeSide(oDem, ownerStopsLaytime),
      charterer: makeSide(cDem, chartererStopsLaytime),
    };

    const events: NotaryEvent[] = [];
    if (norUtc) {
      events.push({
        id: 'ev_nor',
        code: 'NOR_TENDERED',
        at_utc: norUtc,
        end_utc: null,
        time_zone: cleanTz,
        utc_offset_minutes: offsetMinutesAt(Date.parse(norUtc), cleanTz),
        source: { kind: 'manual', entered_by: activeCompany?.legal_name ?? 'operator' },
        confidence: 'confirmed',
        detail: {},
      });
    }
    if (includeNoDataGap) {
      const gf = toUtcMinuteOrNull(gapFromInput);
      const gt = toUtcMinuteOrNull(gapToInput);
      if (gf && gt && gt > gf) {
        events.push({
          id: 'ev_nodata',
          code: 'no_data',
          at_utc: gf,
          end_utc: gt,
          time_zone: cleanTz,
          utc_offset_minutes: offsetMinutesAt(Date.parse(gf), cleanTz),
          source: { kind: 'ais', provider: 'unrecorded' },
          confidence: 'none',
          detail: { reading: 'unknown' },
        });
      }
    }
    if (completedUtc) {
      events.push({
        id: 'ev_completed',
        code: 'OPS_COMPLETED',
        at_utc: completedUtc,
        end_utc: null,
        time_zone: cleanTz,
        utc_offset_minutes: offsetMinutesAt(Date.parse(completedUtc), cleanTz),
        source: { kind: 'manual', entered_by: activeCompany?.legal_name ?? 'operator' },
        confidence: 'confirmed',
        detail: {},
      });
    }

    const cleanImo = vesselImo.trim();
    const cleanMmsi = vesselMmsi.trim();
    const cleanUnlocode = portUnlocode.trim().toUpperCase();

    const built = buildNotaryRecord({
      vessel: {
        name: cleanVessel,
        imo: /^\d{7}$/.test(cleanImo) ? cleanImo : null,
        mmsi: /^\d{9}$/.test(cleanMmsi) ? cleanMmsi : null,
      },
      port: {
        name: cleanPort,
        unlocode: /^[A-Z]{2}[A-Z0-9]{3}$/.test(cleanUnlocode) ? cleanUnlocode : null,
        time_zone: cleanTz,
      },
      events,
      laytime: laytimeCase,
      corrects_sha256: null,
    });

    if (!built.ok) {
      setQuestions(built.questions);
      setProblems(built.problems);
      setActiveRecord(null);
      setActiveSealed(null);
      setActiveSha256(null);
      return;
    }

    setActiveSealed(null);
    setActiveRecord(built.record);
    setActiveSha256(built.sha256);
    setConfirmedSha(false);
  };

  const handleSealForCompany = async () => {
    if (!companyId || !activeRecord || !activeSha256 || !confirmedSha) return;
    setSealingBusy(true);
    setErrorMsg(null);
    try {
      const reply = await sealCompanyNotaryRecord(companyId, {
        record: activeRecord,
        confirmed_sha256: activeSha256,
      });
      const bytes = await fetchCompanySealedBytes(companyId, reply.seal.id);
      const checked = await checkSealedFile(bytes, publishedKeys);
      if (checked.status === 'valid') {
        setActiveSealed(checked.file);
      }
      setSeals(await listCompanyNotarySeals(companyId));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'SEAL_FAILED');
    } finally {
      setSealingBusy(false);
    }
  };

  const comparison = activeRecord?.laytime?.calculation.comparison ?? null;
  const currencyCode = activeRecord?.laytime?.case.currency ?? 'USD';

  const skyTitle = !activeRecord
    ? copy.emptyTitle
    : comparison
      ? comparison.parts_at_utc
        ? copy.partedTitle(comparison.parts_at_utc, formatMoneyDiff(comparison.difference_cents, currencyCode))
        : copy.agreedTitle
      : activeRecord.laytime?.calculation.owner || activeRecord.laytime?.calculation.charterer
        ? copy.singleSideTitle(activeRecord.laytime.calculation.owner ? copy.ownerLabel : copy.chartererLabel)
        : copy.eventsOnlyTitle(activeRecord.events.length);

  return (
    <K7HorizonShell
      testId="notary-page"
      activeRoute="notary"
      eyebrow={copy.eyebrow}
      title={skyTitle}
      lead={copy.emptyLead}
    >
      <div className="k7-legal-banner" data-testid="notary-legal-limit-banner">
        <p>{copy.integrityLimit}</p>
        <p>{copy.legalLimit}</p>
        <p>{copy.confidentialityLimit}</p>
      </div>

      {errorMsg && (
        <div className="k7-status-broken" role="alert" data-testid="notary-error-banner">
          {errorMsg}
        </div>
      )}

      {activeRecord && (
        <K7Section title={copy.splitHeading} note={copy.splitNote} testId="notary-active-record-section">
          {activeSealed && (
            <div className="k7-status-valid" data-testid="notary-sealed-badge">
              {copy.sealedBadge(activeSealed.seal.key_id, activeSealed.seal.sealed_at_utc)}
            </div>
          )}

          <dl className="k7-dl" style={{ marginBottom: 18 }}>
            <div>
              <dt>{copy.vesselNameLabel}</dt>
              <dd>
                {activeRecord.vessel.name}
                {activeRecord.vessel.imo ? ` · IMO ${activeRecord.vessel.imo}` : ''}
              </dd>
            </div>
            <div>
              <dt>{copy.portNameLabel}</dt>
              <dd>
                {activeRecord.port.name}
                {activeRecord.port.unlocode ? ` (${activeRecord.port.unlocode})` : ''} · {activeRecord.port.time_zone}
              </dd>
            </div>
            {activeSha256 && (
              <div>
                <dt>{copy.sha256JcsLabel}</dt>
                <dd className="k7-mono" data-testid="notary-active-sha256">
                  {activeSha256}
                </dd>
              </div>
            )}
            {activeRecord.laytime?.calculation.owner && (
              <div>
                <dt>{copy.ownerLabel}</dt>
                <dd data-testid="notary-owner-net">
                  {currencyCode} {(activeRecord.laytime.calculation.owner.net_to_owner_cents / 100).toFixed(2)}
                </dd>
              </div>
            )}
            {activeRecord.laytime?.calculation.charterer && (
              <div>
                <dt>{copy.chartererLabel}</dt>
                <dd data-testid="notary-charterer-net">
                  {currencyCode} {(activeRecord.laytime.calculation.charterer.net_to_owner_cents / 100).toFixed(2)}
                </dd>
              </div>
            )}
          </dl>

          <SplitTimelineView record={activeRecord} copy={copy} />

          <div className="k7-actions" style={{ marginTop: 18 }}>
            <button
              type="button"
              className="k7-btn k7-btn-primary"
              data-testid="notary-export-pdf"
              disabled={exportingPdf}
              onClick={async () => {
                setExportingPdf(true);
                try {
                  const target = activeSealed ?? activeRecord;
                  const out = await exportNotaryPdf(target, { locale });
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
              data-testid="notary-export-json"
              onClick={() => {
                const out = exportNotaryJson(activeSealed ?? activeRecord);
                downloadLocalBytes(out.bytes, out.filename, 'application/json;charset=utf-8');
              }}
            >
              {copy.exportJsonBtn}
            </button>
            <a href="#/notary/verify" className="k7-btn" data-testid="notary-go-verify">
              {copy.openVerifyLink}
            </a>
          </div>

          {!activeSealed && canSeal && activeSha256 && (
            <div style={{ marginTop: 22, paddingTop: 16, borderTop: '1px solid var(--k7-line)' }} data-testid="notary-seal-box">
              <strong style={{ display: 'block', marginBottom: 6 }}>{copy.sealHeading}</strong>
              <label className="k7-check-row">
                <input
                  type="checkbox"
                  data-testid="notary-confirm-sha-checkbox"
                  checked={confirmedSha}
                  onChange={(e) => setConfirmedSha(e.target.checked)}
                />
                <span>{copy.sealConfirmCheckbox(activeSha256)}</span>
              </label>
              <div className="k7-actions">
                <button
                  type="button"
                  className="k7-btn k7-btn-primary"
                  data-testid="notary-seal-submit"
                  disabled={!confirmedSha || sealingBusy || !sealingAvailable}
                  onClick={() => void handleSealForCompany()}
                >
                  {copy.sealSubmitBtn}
                </button>
              </div>
            </div>
          )}
        </K7Section>
      )}

      {(questions.length > 0 || problems.length > 0) && (
        <K7Section title={copy.openQuestionsHeading} testId="notary-open-questions">
          <ul style={{ margin: 0, paddingInlineStart: 20 }}>
            {questions.map((q, idx) => (
              <li key={`${q.party}-${q.about}-${idx}`} style={{ marginBottom: 6 }}>
                <strong>{q.party === 'owner' ? copy.ownerLabel : copy.chartererLabel}</strong> · {q.about}
                {q.interruption_id ? ` (${q.interruption_id})` : ''} — {q.reason}
              </li>
            ))}
            {problems.map((p) => (
              <li key={p} style={{ marginBottom: 6 }}>
                {p}
              </li>
            ))}
          </ul>
        </K7Section>
      )}

      <K7Section title={copy.localFileHeading} note={copy.localFileNote} testId="notary-local-section">
        <div className="k7-actions" style={{ marginTop: 0 }}>
          <label className="k7-btn" style={{ cursor: 'pointer' }}>
            <span>{copy.chooseFileBtn}</span>
            <input
              type="file"
              accept=".json,application/json"
              data-testid="notary-local-file-input"
              style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
              onChange={(e) => void handleLocalFile(e.target.files?.[0])}
            />
          </label>
          <a href="#/notary/verify" className="k7-btn">
            {copy.openVerifyLink}
          </a>
        </div>
      </K7Section>

      <K7Section title={copy.companySealsHeading} testId="notary-company-seals">
        {companies.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--k7-quiet)' }} data-testid="notary-company-signin-note">
            {copy.companySealsSignIn}
          </p>
        ) : (
          <>
            {companies.length > 1 && (
              <label className="k7-field" style={{ maxWidth: 340, marginBottom: 14 }}>
                <span>{copy.companyLabel}</span>
                <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} data-testid="notary-company-select">
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.legal_name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {seals.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--k7-quiet)' }}>{copy.companySealsEmpty}</p>
            ) : (
              <div className="k7-table-wrap">
                <table className="k7-table">
                  <thead>
                    <tr>
                      <th>{copy.vesselNameLabel}</th>
                      <th>{copy.portNameLabel}</th>
                      <th>{copy.sealedUtcLabel}</th>
                      <th>{copy.sha256ShortLabel}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {seals.map((s) => (
                      <tr key={s.id}>
                        <td>{s.vessel_name}</td>
                        <td>{s.port_name}</td>
                        <td>{s.sealed_at_utc.slice(0, 16).replace('T', ' ')}</td>
                        <td className="k7-mono">{s.record_sha256.slice(0, 12)}</td>
                        <td>
                          <button
                            type="button"
                            className="k7-btn"
                            data-testid={`notary-load-seal-${s.id}`}
                            onClick={() => void handleLoadCompanySeal(s.id)}
                          >
                            {copy.loadSealBtn}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </K7Section>

      <K7Section title={copy.builderHeading} note={copy.builderNote} testId="notary-builder-section">
        <form onSubmit={handleBuildRecord} data-testid="notary-builder-form">
          <div className="k7-grid">
            <label className="k7-field">
              <span>{copy.vesselNameLabel}</span>
              <input value={vesselName} onChange={(e) => setVesselName(e.target.value)} data-testid="notary-input-vessel" />
            </label>
            <label className="k7-field">
              <span>{copy.vesselImoLabel}</span>
              <input
                inputMode="numeric"
                maxLength={7}
                value={vesselImo}
                onChange={(e) => setVesselImo(e.target.value.replace(/\D/g, ''))}
                data-testid="notary-input-imo"
              />
            </label>
            <label className="k7-field">
              <span>{copy.vesselMmsiLabel}</span>
              <input
                inputMode="numeric"
                maxLength={9}
                value={vesselMmsi}
                onChange={(e) => setVesselMmsi(e.target.value.replace(/\D/g, ''))}
              />
            </label>
            <label className="k7-field">
              <span>{copy.portNameLabel}</span>
              <input value={portName} onChange={(e) => setPortName(e.target.value)} data-testid="notary-input-port" />
            </label>
            <label className="k7-field">
              <span>{copy.portUnlocodeLabel}</span>
              <input
                maxLength={5}
                value={portUnlocode}
                onChange={(e) => setPortUnlocode(e.target.value.toUpperCase())}
              />
            </label>
            <label className="k7-field">
              <span>{copy.portTimeZoneLabel}</span>
              <input value={portTimeZone} onChange={(e) => setPortTimeZone(e.target.value)} data-testid="notary-input-tz" />
            </label>
            <label className="k7-field">
              <span>{copy.operationLabel}</span>
              <select value={operation} onChange={(e) => setOperation(e.target.value as 'loading' | 'discharging')}>
                <option value="discharging">{copy.dischargingOp}</option>
                <option value="loading">{copy.loadingOp}</option>
              </select>
            </label>
            <label className="k7-field">
              <span>{copy.currencyLabel}</span>
              <input maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
            </label>
            <label className="k7-field">
              <span>{copy.norUtcLabel}</span>
              <input
                placeholder={copy.utcPlaceholder}
                value={norUtcInput}
                onChange={(e) => setNorUtcInput(e.target.value)}
                data-testid="notary-input-nor"
              />
            </label>
            <label className="k7-field">
              <span>{copy.completedUtcLabel}</span>
              <input
                placeholder={copy.utcPlaceholder}
                value={completedUtcInput}
                onChange={(e) => setCompletedUtcInput(e.target.value)}
                data-testid="notary-input-completed"
              />
            </label>
            <label className="k7-field">
              <span>{copy.cargoTonnesLabel}</span>
              <input inputMode="decimal" value={cargoTonnes} onChange={(e) => setCargoTonnes(e.target.value)} data-testid="notary-input-cargo" />
            </label>
            <label className="k7-field">
              <span>{copy.allowanceHoursLabel}</span>
              <input inputMode="decimal" value={allowanceHours} onChange={(e) => setAllowanceHours(e.target.value)} data-testid="notary-input-allowance" />
            </label>
            <label className="k7-field">
              <span>{copy.turnTimeHoursLabel}</span>
              <input inputMode="decimal" value={turnTimeHours} onChange={(e) => setTurnTimeHours(e.target.value)} data-testid="notary-input-turntime" />
            </label>
            <label className="k7-field">
              <span>{copy.ownerDemurrageDayLabel}</span>
              <input inputMode="decimal" value={ownerDemurrageDay} onChange={(e) => setOwnerDemurrageDay(e.target.value)} data-testid="notary-input-owner-dem" />
            </label>
            <label className="k7-field">
              <span>{copy.chartererDemurrageDayLabel}</span>
              <input inputMode="decimal" value={chartererDemurrageDay} onChange={(e) => setChartererDemurrageDay(e.target.value)} data-testid="notary-input-charterer-dem" />
            </label>
            <label className="k7-field">
              <span>{copy.despatchDayLabel}</span>
              <input inputMode="decimal" value={despatchDay} onChange={(e) => setDespatchDay(e.target.value)} />
            </label>
          </div>

          {clockChoiceNeeded && (
            <div className="k7-legal-banner" data-testid="notary-clock-change-prompt">
              <p>{copy.clockChangePrompt(clockChoiceNeeded.changesAtUtc)}</p>
              <div className="k7-chips">
                <button
                  type="button"
                  className="k7-chip"
                  aria-pressed={chosenOffsetMin === clockChoiceNeeded.before}
                  onClick={() => setChosenOffsetMin(clockChoiceNeeded.before)}
                >
                  {formatUtcOffsetLabel(clockChoiceNeeded.before)}
                </button>
                <button
                  type="button"
                  className="k7-chip"
                  aria-pressed={chosenOffsetMin === clockChoiceNeeded.after}
                  onClick={() => setChosenOffsetMin(clockChoiceNeeded.after)}
                >
                  {formatUtcOffsetLabel(clockChoiceNeeded.after)}
                </button>
              </div>
            </div>
          )}

          <div className="k7-grid" style={{ marginTop: 18 }}>
            <label className="k7-field">
              <span>{copy.interruptionKindLabel}</span>
              <select
                value={interruptionKind}
                onChange={(e) => setInterruptionKind(e.target.value as '' | NotaryInterruption['kind'])}
                data-testid="notary-input-int-kind"
              >
                <option value="">—</option>
                <option value="weather">{copy.interruptionKinds.weather}</option>
                <option value="shifting">{copy.interruptionKinds.shifting}</option>
                <option value="strike">{copy.interruptionKinds.strike}</option>
                <option value="breakdown_owner">{copy.interruptionKinds.breakdown_owner}</option>
                <option value="breakdown_charterer">{copy.interruptionKinds.breakdown_charterer}</option>
                <option value="port_closure">{copy.interruptionKinds.port_closure}</option>
                <option value="other">{copy.interruptionKinds.other}</option>
              </select>
            </label>
            <label className="k7-field">
              <span>{copy.interruptionFromUtcLabel}</span>
              <input
                placeholder={copy.utcPlaceholder}
                value={interruptionFromInput}
                onChange={(e) => setInterruptionFromInput(e.target.value)}
                data-testid="notary-input-int-from"
              />
            </label>
            <label className="k7-field">
              <span>{copy.interruptionToUtcLabel}</span>
              <input
                placeholder={copy.utcPlaceholder}
                value={interruptionToInput}
                onChange={(e) => setInterruptionToInput(e.target.value)}
                data-testid="notary-input-int-to"
              />
            </label>
            <label className="k7-field">
              <span>{copy.clauseNumberLabel}</span>
              <input value={clauseNumber} onChange={(e) => setClauseNumber(e.target.value)} data-testid="notary-input-clause-num" />
            </label>
            <label className="k7-field" style={{ gridColumn: '1 / -1' }}>
              <span>{copy.clauseTextLabel}</span>
              <textarea value={clauseText} onChange={(e) => setClauseText(e.target.value)} data-testid="notary-input-clause-text" />
            </label>
          </div>

          {interruptionKind && (
            <div style={{ marginTop: 8 }}>
              <label className="k7-check-row">
                <input
                  type="checkbox"
                  checked={ownerStopsLaytime}
                  onChange={(e) => setOwnerStopsLaytime(e.target.checked)}
                  data-testid="notary-check-owner-stops"
                />
                <span>{copy.ownerStopsLaytimeLabel}</span>
              </label>
              <label className="k7-check-row">
                <input
                  type="checkbox"
                  checked={chartererStopsLaytime}
                  onChange={(e) => setChartererStopsLaytime(e.target.checked)}
                  data-testid="notary-check-charterer-stops"
                />
                <span>{copy.chartererStopsLaytimeLabel}</span>
              </label>
            </div>
          )}

          <div style={{ marginTop: 8 }}>
            <label className="k7-check-row">
              <input
                type="checkbox"
                checked={includeNoDataGap}
                onChange={(e) => setIncludeNoDataGap(e.target.checked)}
                data-testid="notary-check-nodata"
              />
              <span>{copy.addNoDataGapLabel}</span>
            </label>
            {includeNoDataGap && (
              <div className="k7-grid">
                <label className="k7-field">
                  <span>{copy.gapFromUtcLabel}</span>
                  <input placeholder={copy.utcPlaceholder} value={gapFromInput} onChange={(e) => setGapFromInput(e.target.value)} />
                </label>
                <label className="k7-field">
                  <span>{copy.gapToUtcLabel}</span>
                  <input placeholder={copy.utcPlaceholder} value={gapToInput} onChange={(e) => setGapToInput(e.target.value)} />
                </label>
              </div>
            )}
          </div>

          <div className="k7-actions">
            <button type="submit" className="k7-btn k7-btn-primary" data-testid="notary-build-submit">
              {copy.buildRecordBtn}
            </button>
            {activeRecord && (
              <button
                type="button"
                className="k7-btn"
                onClick={() => {
                  setActiveRecord(null);
                  setActiveSealed(null);
                  setActiveSha256(null);
                  setQuestions([]);
                  setProblems([]);
                }}
              >
                {copy.clearDraftBtn}
              </button>
            )}
          </div>
        </form>
      </K7Section>
    </K7HorizonShell>
  );
}
