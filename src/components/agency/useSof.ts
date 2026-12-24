/** Statements of facts: the kept ones, a new one, and their files. For the old hub and the agents' page. */
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useI18n } from '../../i18n';
import { createBimcoSof, exportBimcoSof, listBimcoSof, type BimcoSofRecord, type CreateBimcoSofPayload } from '../../data/globalAgencySofClient';
import { classifyCarbonClientError, computeDeterministicSofSummary, serializeSofToRfc4180Csv, type CarbonQueryStatus } from '../../lib/agencySofClient';

export const SOF_EVENT_CODES = [
  'EOSP',
  'ARRIVED_ANCHORAGE',
  'NOR_TENDERED',
  'NOR_ACCEPTED',
  'PILOT_ON_BOARD',
  'TUGS_MADE_FAST',
  'FIRST_LINE_ASHORE',
  'ALL_FAST',
  'FREE_PRATIQUE_GRANTED',
  'CUSTOMS_IMMIGRATION_CLEARED',
  'OPS_COMMENCED',
  'OPS_SUSPENDED_WEATHER',
  'OPS_SUSPENDED_PORT',
  'OPS_SUSPENDED_VESSEL',
  'OPS_RESUMED',
  'OPS_COMPLETED',
  'BUNKERING_COMMENCED',
  'BUNKERING_COMPLETED',
  'DOCUMENTS_ON_BOARD',
  'UNBERTHED',
  'PILOT_AWAY',
  'COSP',
] as const;

interface DraftEventRow {
  localId: string;
  event_code: string;
  timestamp_utc: string;
  duration_minutes: string;
  is_deductible: boolean;
  recorded_by: string;
}

export interface SofScope {
  readonly initialUnlocode?: string;
  readonly initialVesselImo?: string;
  readonly selectedAgencyId?: string | null;
}

function toIsoUtcOrNull(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // The fields are labelled UTC. A bare "2026-05-01T08:00" would be read in the clock of the device.
  const parsed = Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/.test(trimmed) ? trimmed : `${trimmed}Z`);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

function triggerFileDownload(content: string, mimeType: string, filename: string, withBom = false): void {
  const blob = new Blob(withBom ? ['\uFEFF', content] : [content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useSof({ initialUnlocode = '', initialVesselImo = '', selectedAgencyId = null }: SofScope) {
  const { t, tEnum, tCode } = useI18n();

  const [unlocode, setUnlocode] = useState(initialUnlocode);
  const [vesselImo, setVesselImo] = useState(initialVesselImo);

  useEffect(() => {
    setUnlocode(initialUnlocode);
    setDraftUnlocode(initialUnlocode);
  }, [initialUnlocode]);

  useEffect(() => {
    setVesselImo(initialVesselImo);
    setDraftImo(initialVesselImo);
  }, [initialVesselImo]);
  const [records, setRecords] = useState<BimcoSofRecord[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [status, setStatus] = useState<CarbonQueryStatus>('EMPTY');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Create BIMCO SOF form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [draftImo, setDraftImo] = useState(initialVesselImo);
  const [draftUnlocode, setDraftUnlocode] = useState(initialUnlocode);
  const [draftVoyage, setDraftVoyage] = useState('');
  const [draftBerth, setDraftBerth] = useState('');
  const [draftNor, setDraftNor] = useState('');
  const [draftAllFast, setDraftAllFast] = useState('');
  const [draftAtd, setDraftAtd] = useState('');
  const [draftEvents, setDraftEvents] = useState<DraftEventRow[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [sealedNotice, setSealedNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const reqSeqRef = useRef(0);

  const loadSof = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    try {
      const res = await listBimcoSof({
        unlocode: unlocode.trim().toUpperCase() || undefined,
        vessel_imo: vesselImo.replace(/\D/g, '') || undefined,
      });
      if (seq !== reqSeqRef.current) return;
      setRecords(res.items);
      setSelectedIdx(0);
      setStatus(res.items.length > 0 ? 'OK' : 'EMPTY');
      setErrorCode(null);
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      const classified = classifyCarbonClientError(err);
      setRecords([]);
      setSelectedIdx(0);
      setStatus(classified.status);
      setErrorCode(classified.errorCode);
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [unlocode, vesselImo]);

  useEffect(() => {
    void loadSof();
  }, [loadSof]);

  const activeSof = records[selectedIdx] ?? null;
  const summary = activeSof ? computeDeterministicSofSummary(activeSof) : null;

  const handleExportCsv = async () => {
    if (!activeSof) return;
    setExportError(null);
    try {
      const res = await exportBimcoSof(activeSof.sof_id, 'csv');
      triggerFileDownload(
        res.body,
        res.contentType || 'text/csv;charset=utf-8',
        `BIMCO_SOF_${activeSof.vessel_imo}_${activeSof.unlocode}.csv`,
        true
      );
    } catch {
      const csv = serializeSofToRfc4180Csv(activeSof, (code) => tEnum('sofEvent', code));
      triggerFileDownload(
        csv,
        'text/csv;charset=utf-8',
        `BIMCO_SOF_${activeSof.vessel_imo}_${activeSof.unlocode}.csv`,
        true
      );
    }
  };

  const handleExportJson = async () => {
    if (!activeSof) return;
    setExportError(null);
    try {
      const res = await exportBimcoSof(activeSof.sof_id, 'json');
      triggerFileDownload(
        res.body,
        res.contentType || 'application/json;charset=utf-8',
        `BIMCO_SOF_${activeSof.vessel_imo}_${activeSof.unlocode}.json`,
        false
      );
    } catch (err) {
      const classified = classifyCarbonClientError(err);
      setExportError(classified.errorCode);
    }
  };

  const handleAddDraftEvent = () => {
    setDraftEvents((prev) => [
      ...prev,
      {
        localId: `${Date.now()}-${prev.length}`,
        event_code: 'ALL_FAST',
        timestamp_utc: new Date().toISOString().slice(0, 16),
        duration_minutes: '',
        is_deductible: false,
        recorded_by: '',
      },
    ]);
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSealedNotice(null);

    const cleanImo = draftImo.replace(/\D/g, '');
    const cleanPort = draftUnlocode.trim().toUpperCase();
    if (!/^[0-9]{7}$/.test(cleanImo) || !/^[A-Z]{2}[A-Z2-9]{3}$/.test(cleanPort)) {
      setFormError(t('sof.createValidationError'));
      return;
    }

    const mappedEvents: NonNullable<CreateBimcoSofPayload['events']> = [];
    for (const row of draftEvents) {
      const isoTs = toIsoUtcOrNull(row.timestamp_utc);
      if (!isoTs) continue;
      const parsedDur = row.duration_minutes.trim() ? Number(row.duration_minutes) : null;
      mappedEvents.push({
        event_code: row.event_code,
        timestamp_utc: isoTs,
        duration_minutes:
          parsedDur !== null && Number.isFinite(parsedDur) && parsedDur >= 0
            ? Math.round(parsedDur)
            : null,
        is_deductible: row.is_deductible,
        recorded_by: row.recorded_by.trim() || null,
      });
    }

    const payload: CreateBimcoSofPayload = {
      vessel_imo: cleanImo,
      unlocode: cleanPort,
      agency_id: selectedAgencyId ?? null,
      voyage_number: draftVoyage.trim() || null,
      berth_or_terminal: draftBerth.trim() || null,
      nor_tendered_utc: toIsoUtcOrNull(draftNor),
      all_fast_utc: toIsoUtcOrNull(draftAllFast),
      atd_utc: toIsoUtcOrNull(draftAtd),
      events: mappedEvents,
    };

    setSubmitting(true);
    try {
      const created = await createBimcoSof(payload);
      setRecords((prev) => [created, ...prev.filter((r) => r.sof_id !== created.sof_id)]);
      setSelectedIdx(0);
      setStatus('OK');
      setErrorCode(null);
      setShowCreateForm(false);
      setSealedNotice(created.sha256_seal.slice(0, 12));
    } catch (err) {
      const classified = classifyCarbonClientError(err);
      setFormError(t('agency.offlineBanner', { code: tCode(classified.errorCode) }));
    } finally {
      setSubmitting(false);
    }
  };

  return {
    unlocode, setUnlocode, vesselImo, setVesselImo, records, selectedIdx, setSelectedIdx, status, errorCode, loading, loadSof,
    showCreateForm, setShowCreateForm, draftImo, setDraftImo, draftUnlocode, setDraftUnlocode, draftVoyage, setDraftVoyage, draftBerth, setDraftBerth,
    draftNor, setDraftNor, draftAllFast, setDraftAllFast, draftAtd, setDraftAtd, draftEvents, setDraftEvents, submitting, formError, setFormError, sealedNotice, exportError,
    activeSof, summary, handleExportCsv, handleExportJson, handleAddDraftEvent, handleCreateSubmit,
  };
}
