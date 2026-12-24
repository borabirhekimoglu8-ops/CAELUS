import React from 'react';
import { Download, FileJson, Plus, Printer, RefreshCw, Trash2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import { isBrowserVaultMode } from '../../data/globalAgencySofClient';
import { SOF_EVENT_CODES, useSof } from './useSof';

interface BimcoSofTallyViewProps {
  initialUnlocode?: string;
  initialVesselImo?: string;
  selectedAgencyId?: string | null;
}

export const BimcoSofTallyView: React.FC<BimcoSofTallyViewProps> = ({
  initialUnlocode = '',
  initialVesselImo = '',
  selectedAgencyId = null,
}) => {
  const { t, tEnum, tCode, fmtNum, fmtUtc, fmtDuration } = useI18n();
  const {
    unlocode, setUnlocode, vesselImo, setVesselImo, records, selectedIdx, setSelectedIdx, status, errorCode, loading, loadSof,
    showCreateForm, setShowCreateForm, draftImo, setDraftImo, draftUnlocode, setDraftUnlocode, draftVoyage, setDraftVoyage, draftBerth, setDraftBerth,
    draftNor, setDraftNor, draftAllFast, setDraftAllFast, draftAtd, setDraftAtd, draftEvents, setDraftEvents, submitting, formError, setFormError, sealedNotice, exportError,
    activeSof, summary, handleExportCsv, handleExportJson, handleAddDraftEvent, handleCreateSubmit,
  } = useSof({ initialUnlocode, initialVesselImo, selectedAgencyId });

  return (
    <div
      data-testid="bimco-sof-tally-view"
      style={{ display: 'flex', flexDirection: 'column', gap: '14px', color: 'var(--caelus-ink-primary)' }}
    >
      {/* Filter & Export Controls (hidden in A4 print) */}
      <div
        className="no-print"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
          gap: '10px',
          background: 'var(--caelus-surface-muted)',
          border: '1px solid var(--caelus-border-subtle)',
          borderRadius: '0px',
          padding: '12px',
          alignItems: 'end',
        }}
      >
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
          <span>{t('sof.filterPort')}</span>
          <input
            type="text"
            data-testid="sof-filter-unlocode"
            value={unlocode}
            onChange={(e) => setUnlocode(e.target.value.toUpperCase().slice(0, 5))}
            placeholder={t('agency.filterUnlocodePlaceholder')}
            aria-label={t('sof.filterPort')}
            style={{
              height: '32px',
              padding: '0 8px',
              borderRadius: '0px',
              border: '1px solid var(--caelus-border-strong)',
              background: 'var(--caelus-surface-muted)',
              color: 'var(--caelus-ink-primary)',
              fontSize: '12px',
              fontFamily: 'var(--font-mono)',
            }}
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
          <span>{t('sof.filterVesselImo')}</span>
          <input
            type="text"
            data-testid="sof-filter-imo"
            value={vesselImo}
            onChange={(e) => setVesselImo(e.target.value.replace(/\D/g, '').slice(0, 7))}
            placeholder={t('sof.filterVesselImoPlaceholder')}
            aria-label={t('sof.filterVesselImo')}
            style={{
              height: '32px',
              padding: '0 8px',
              borderRadius: '0px',
              border: '1px solid var(--caelus-border-strong)',
              background: 'var(--caelus-surface-muted)',
              color: 'var(--caelus-ink-primary)',
              fontSize: '12px',
              fontFamily: 'var(--font-mono)',
            }}
          />
        </label>

        <button
          type="button"
          onClick={() => void loadSof()}
          disabled={loading}
          aria-label={t('agency.refreshBtn')}
          style={{
            height: '32px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            background: 'var(--caelus-accent-btn-gradient)',
            color: 'var(--caelus-canvas)',
            border: '1px solid var(--caelus-border-strong)',
            borderRadius: '0px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: loading ? 'wait' : 'pointer',
          }}
        >
          <RefreshCw size={13} />
          <span>{t('agency.refreshBtn')}</span>
        </button>

        <button
          type="button"
          data-testid="sof-toggle-create-btn"
          onClick={() => {
            setShowCreateForm((v) => !v);
            setFormError(null);
          }}
          aria-label={showCreateForm ? t('sof.cancelNewSofBtn') : t('sof.newSofBtn')}
          style={{
            height: '32px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            background: showCreateForm ? 'var(--caelus-surface-muted)' : 'var(--caelus-surface-muted)',
            color: 'var(--caelus-accent-cyan)',
            border: '1px solid var(--caelus-border-strong)',
            borderRadius: '0px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <Plus size={13} />
          <span>{showCreateForm ? t('sof.cancelNewSofBtn') : t('sof.newSofBtn')}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (typeof window !== 'undefined') window.print();
          }}
          disabled={!activeSof}
          aria-label={t('sof.printA4Btn')}
          style={{
            height: '32px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            background: 'var(--caelus-surface-muted)',
            color: activeSof ? 'var(--caelus-ink-primary)' : 'var(--caelus-ink-muted)',
            border: '1px solid var(--caelus-border-strong)',
            borderRadius: '0px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: activeSof ? 'pointer' : 'not-allowed',
          }}
        >
          <Printer size={13} />
          <span>{t('sof.printA4Btn')}</span>
        </button>

        <button
          type="button"
          data-testid="sof-export-csv-btn"
          onClick={() => void handleExportCsv()}
          disabled={!activeSof}
          aria-label={t('sof.exportCsvBtn')}
          style={{
            height: '32px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            background: 'var(--caelus-surface-muted)',
            color: activeSof ? 'var(--caelus-accent-cyan)' : 'var(--caelus-ink-muted)',
            border: '1px solid var(--caelus-border-strong)',
            borderRadius: '0px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: activeSof ? 'pointer' : 'not-allowed',
          }}
        >
          <Download size={13} />
          <span>{t('sof.exportCsvBtn')}</span>
        </button>

        <button
          type="button"
          data-testid="sof-export-json-btn"
          onClick={() => void handleExportJson()}
          disabled={!activeSof}
          aria-label={t('sof.exportJsonBtn')}
          style={{
            height: '32px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            background: 'var(--caelus-surface-muted)',
            color: activeSof ? 'var(--caelus-accent-cyan)' : 'var(--caelus-ink-muted)',
            border: '1px solid var(--caelus-border-strong)',
            borderRadius: '0px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: activeSof ? 'pointer' : 'not-allowed',
          }}
        >
          <FileJson size={13} />
          <span>{t('sof.exportJsonBtn')}</span>
        </button>
      </div>

      {/* Create & Seal BIMCO SOF Form */}
      {showCreateForm && (
        <form
          className="no-print"
          data-testid="sof-create-form"
          onSubmit={(e) => void handleCreateSubmit(e)}
          style={{
            background: 'var(--caelus-surface-muted)',
            border: '1px solid var(--caelus-border-strong)',
            borderRadius: '0px',
            padding: '14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
            {t('sof.createFormTitle')}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: '10px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
              <span>{t('sof.filterVesselImo')}</span>
              <input
                type="text"
                data-testid="sof-create-imo"
                value={draftImo}
                onChange={(e) => setDraftImo(e.target.value.replace(/\D/g, '').slice(0, 7))}
                placeholder={t('sof.filterVesselImoPlaceholder')}
                aria-label={t('sof.filterVesselImo')}
                style={{ height: '30px', padding: '0 8px', borderRadius: '0px', border: '1px solid var(--caelus-border-strong)', background: 'var(--caelus-surface-muted)', color: 'var(--caelus-ink-primary)', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
              <span>{t('sof.filterPort')}</span>
              <input
                type="text"
                data-testid="sof-create-unlocode"
                value={draftUnlocode}
                onChange={(e) => setDraftUnlocode(e.target.value.toUpperCase().slice(0, 5))}
                placeholder={t('agency.filterUnlocodePlaceholder')}
                aria-label={t('sof.filterPort')}
                style={{ height: '30px', padding: '0 8px', borderRadius: '0px', border: '1px solid var(--caelus-border-strong)', background: 'var(--caelus-surface-muted)', color: 'var(--caelus-ink-primary)', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
              <span>{t('sof.fieldVoyage')}</span>
              <input
                type="text"
                data-testid="sof-create-voyage"
                value={draftVoyage}
                onChange={(e) => setDraftVoyage(e.target.value)}
                placeholder={t('sof.voyagePlaceholder')}
                aria-label={t('sof.fieldVoyage')}
                style={{ height: '30px', padding: '0 8px', borderRadius: '0px', border: '1px solid var(--caelus-border-strong)', background: 'var(--caelus-surface-muted)', color: 'var(--caelus-ink-primary)', fontSize: '12px' }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
              <span>{t('sof.fieldBerth')}</span>
              <input
                type="text"
                data-testid="sof-create-berth"
                value={draftBerth}
                onChange={(e) => setDraftBerth(e.target.value)}
                placeholder={t('sof.berthPlaceholder')}
                aria-label={t('sof.fieldBerth')}
                style={{ height: '30px', padding: '0 8px', borderRadius: '0px', border: '1px solid var(--caelus-border-strong)', background: 'var(--caelus-surface-muted)', color: 'var(--caelus-ink-primary)', fontSize: '12px' }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
              <span>{t('sof.fieldNor')}</span>
              <input
                type="datetime-local"
                data-testid="sof-create-nor"
                value={draftNor}
                onChange={(e) => setDraftNor(e.target.value)}
                aria-label={t('sof.fieldNor')}
                style={{ height: '30px', padding: '0 8px', borderRadius: '0px', border: '1px solid var(--caelus-border-strong)', background: 'var(--caelus-surface-muted)', color: 'var(--caelus-ink-primary)', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
              <span>{t('sof.fieldAllFast')}</span>
              <input
                type="datetime-local"
                data-testid="sof-create-allfast"
                value={draftAllFast}
                onChange={(e) => setDraftAllFast(e.target.value)}
                aria-label={t('sof.fieldAllFast')}
                style={{ height: '30px', padding: '0 8px', borderRadius: '0px', border: '1px solid var(--caelus-border-strong)', background: 'var(--caelus-surface-muted)', color: 'var(--caelus-ink-primary)', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
              <span>{t('sof.fieldAtd')}</span>
              <input
                type="datetime-local"
                data-testid="sof-create-atd"
                value={draftAtd}
                onChange={(e) => setDraftAtd(e.target.value)}
                aria-label={t('sof.fieldAtd')}
                style={{ height: '30px', padding: '0 8px', borderRadius: '0px', border: '1px solid var(--caelus-border-strong)', background: 'var(--caelus-surface-muted)', color: 'var(--caelus-ink-primary)', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
              />
            </label>
          </div>

          {draftEvents.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {draftEvents.map((row) => (
                <div
                  key={row.localId}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1.4fr 1.2fr 0.6fr auto 1fr auto',
                    gap: '6px',
                    alignItems: 'center',
                    padding: '6px',
                    background: 'var(--caelus-surface-muted)',
                    border: '1px solid var(--caelus-border-subtle)',
                    borderRadius: '0px',
                  }}
                >
                  <select
                    value={row.event_code}
                    aria-label={t('sof.colEvent')}
                    onChange={(e) =>
                      setDraftEvents((prev) =>
                        prev.map((r) => (r.localId === row.localId ? { ...r, event_code: e.target.value } : r))
                      )
                    }
                    style={{ height: '28px', padding: '0 6px', borderRadius: '0px', border: '1px solid var(--caelus-border-strong)', background: 'var(--caelus-surface-muted)', color: 'var(--caelus-ink-primary)', fontSize: '12px' }}
                  >
                    {SOF_EVENT_CODES.map((code) => (
                      <option key={code} value={code}>
                        {tEnum('sofEvent', code)}
                      </option>
                    ))}
                  </select>

                  <input
                    type="datetime-local"
                    value={row.timestamp_utc}
                    aria-label={t('sof.colTimestamp')}
                    onChange={(e) =>
                      setDraftEvents((prev) =>
                        prev.map((r) => (r.localId === row.localId ? { ...r, timestamp_utc: e.target.value } : r))
                      )
                    }
                    style={{ height: '28px', padding: '0 6px', borderRadius: '0px', border: '1px solid var(--caelus-border-strong)', background: 'var(--caelus-surface-muted)', color: 'var(--caelus-ink-primary)', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
                  />

                  <input
                    type="number"
                    min={0}
                    value={row.duration_minutes}
                    placeholder={t('sof.durationPlaceholder')}
                    aria-label={t('sof.colDuration')}
                    onChange={(e) =>
                      setDraftEvents((prev) =>
                        prev.map((r) => (r.localId === row.localId ? { ...r, duration_minutes: e.target.value } : r))
                      )
                    }
                    style={{ height: '28px', padding: '0 6px', borderRadius: '0px', border: '1px solid var(--caelus-border-strong)', background: 'var(--caelus-surface-muted)', color: 'var(--caelus-ink-primary)', fontSize: '12px', fontFamily: 'var(--font-mono)' }}
                  />

                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', whiteSpace: 'nowrap' }}>
                    <input
                      type="checkbox"
                      checked={row.is_deductible}
                      aria-label={t('sof.colDeductible')}
                      onChange={(e) =>
                        setDraftEvents((prev) =>
                          prev.map((r) => (r.localId === row.localId ? { ...r, is_deductible: e.target.checked } : r))
                        )
                      }
                    />
                    <span>{t('sof.colDeductible')}</span>
                  </label>

                  <input
                    type="text"
                    value={row.recorded_by}
                    placeholder={t('sof.recordedByPlaceholder')}
                    aria-label={t('sof.colRecordedBy')}
                    onChange={(e) =>
                      setDraftEvents((prev) =>
                        prev.map((r) => (r.localId === row.localId ? { ...r, recorded_by: e.target.value } : r))
                      )
                    }
                    style={{ height: '28px', padding: '0 6px', borderRadius: '0px', border: '1px solid var(--caelus-border-strong)', background: 'var(--caelus-surface-muted)', color: 'var(--caelus-ink-primary)', fontSize: '12px' }}
                  />

                  <button
                    type="button"
                    aria-label={t('sof.removeEventBtn')}
                    onClick={() => setDraftEvents((prev) => prev.filter((r) => r.localId !== row.localId))}
                    style={{
                      height: '28px',
                      width: '28px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: '0px',
                      border: '1px solid var(--caelus-status-halt-fg)',
                      background: 'var(--caelus-status-halt-bg)',
                      color: 'var(--caelus-status-halt-fg)',
                      cursor: 'pointer',
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {formError && (
            <div style={{ fontSize: '12px', color: 'var(--caelus-status-halt-fg)', fontWeight: 600 }}>{formError}</div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px' }}>
            <button
              type="button"
              data-testid="sof-add-event-btn"
              onClick={handleAddDraftEvent}
              style={{
                height: '32px',
                padding: '0 12px',
                borderRadius: '0px',
                border: '1px solid var(--caelus-border-strong)',
                background: 'var(--caelus-surface-muted)',
                color: 'var(--caelus-ink-primary)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Plus size={12} />
              <span>{t('sof.addEventBtn')}</span>
            </button>

            <button
              type="submit"
              data-testid="sof-submit-create-btn"
              disabled={submitting}
              style={{
                height: '32px',
                padding: '0 16px',
                borderRadius: '0px',
                border: '1px solid var(--caelus-border-strong)',
                background: 'var(--caelus-accent-btn-gradient)',
                color: 'var(--caelus-canvas)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: submitting ? 'wait' : 'pointer',
              }}
            >
              {t('sof.submitSofBtn')}
            </button>
          </div>
        </form>
      )}

      {sealedNotice && (
        <div
          data-testid="sof-sealed-notice"
          className="no-print"
          style={{
            padding: '10px 12px',
            background: 'var(--caelus-surface-muted)',
            border: '1px solid var(--caelus-border-strong)',
            borderRadius: '0px',
            fontSize: '12px',
            color: 'var(--caelus-accent-cyan)',
            fontWeight: 600,
          }}
        >
          {t('sof.createSuccessBanner', { seal: sealedNotice })}
        </div>
      )}

      {exportError && (
        <div
          className="no-print"
          style={{
            padding: '10px 12px',
            background: 'var(--caelus-status-halt-bg)',
            border: '1px solid var(--caelus-status-halt-fg)',
            borderRadius: '0px',
            fontSize: '12px',
            color: 'var(--caelus-status-halt-fg)',
          }}
        >
          {t('sof.exportErrorBanner', { code: tCode(exportError) })}
        </div>
      )}

      {isBrowserVaultMode() && (
        <div data-testid="sof-browser-vault-note" style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
          {t('sof.browserVaultNote')}
        </div>
      )}

      {(status === 'OFFLINE' || status === 'VALIDATION_ERROR') && (
        <div
          style={{
            padding: '10px 12px',
            background: 'var(--caelus-surface-muted)',
            border: '1px solid var(--caelus-border-strong)',
            borderRadius: '0px',
            fontSize: '12px',
            color: 'var(--caelus-ink-secondary)',
            display: 'flex',
            justifyContent: 'space-between',
          }}
        >
          <span>{t('agency.offlineBanner', { code: tCode(errorCode) })}</span>
          <span className="caelus-mono-num" style={{ fontSize: '12px', color: 'var(--caelus-accent-cyan)', fontWeight: 600 }}>
            {tCode(status)}
          </span>
        </div>
      )}

      {records.length > 1 && (
        <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
            <span>{t('sof.selectRecordLabel')}</span>
            <select
              data-testid="sof-record-selector"
              value={selectedIdx}
              onChange={(e) => setSelectedIdx(Number(e.target.value))}
              aria-label={t('sof.selectRecordLabel')}
              style={{
                height: '30px',
                padding: '0 8px',
                borderRadius: '0px',
                border: '1px solid var(--caelus-border-strong)',
                background: 'var(--caelus-surface-muted)',
                color: 'var(--caelus-ink-primary)',
                fontSize: '12px',
                fontFamily: 'var(--font-mono)',
              }}
            >
              {records.map((rec, idx) => (
                <option key={rec.sof_id} value={idx}>
                  {rec.vessel_imo} · {rec.unlocode} · {rec.voyage_number ?? rec.sha256_seal.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {!activeSof || !summary ? (
        <div
          data-testid="bimco-sof-empty"
          style={{
            background: 'var(--caelus-surface-muted)',
            border: '1px solid var(--caelus-border-subtle)',
            borderRadius: '0px',
            padding: '28px 20px',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--caelus-ink-primary)', marginBottom: '6px' }}>
            {t('sof.emptyTitle')}
          </div>
          <div style={{ fontSize: '12.5px', color: 'var(--caelus-ink-secondary)', maxWidth: '540px', margin: '0 auto', lineHeight: 1.55 }}>
            {t('sof.emptyBody')}
          </div>
        </div>
      ) : (
        <div
          style={{
            background: 'var(--caelus-surface-muted)',
            border: '1px solid var(--caelus-border-subtle)',
            borderRadius: '0px',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          {/* Deterministic Turnaround & Laytime Summary */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
            <div style={{ background: 'var(--caelus-surface-muted)', border: '1px solid var(--caelus-border-subtle)', borderRadius: '0px', padding: '10px 12px' }}>
              <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)', fontWeight: 600 }}>{t('sof.summaryTurnaround')}</div>
              <div className="caelus-mono-num" style={{ fontSize: '18px', fontWeight: 700, marginTop: '4px' }}>
                {fmtDuration(summary.totalTurnaroundMinutes)}
              </div>
            </div>
            <div style={{ background: 'var(--caelus-surface-muted)', border: '1px solid var(--caelus-border-subtle)', borderRadius: '0px', padding: '10px 12px' }}>
              <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)', fontWeight: 600 }}>{t('sof.summaryDeductible')}</div>
              <div className="caelus-mono-num" style={{ fontSize: '18px', fontWeight: 700, marginTop: '4px', color: 'var(--caelus-status-halt-fg)' }}>
                {fmtDuration(summary.deductibleDelayMinutes)}
              </div>
            </div>
            <div style={{ background: 'var(--caelus-surface-muted)', border: '1px solid var(--caelus-border-strong)', borderRadius: '0px', padding: '10px 12px' }}>
              <div style={{ fontSize: '12px', color: 'var(--caelus-accent-cyan)', fontWeight: 600 }}>{t('sof.summaryNetLaytime')}</div>
              <div className="caelus-mono-num" style={{ fontSize: '18px', fontWeight: 700, marginTop: '4px', color: 'var(--caelus-accent-cyan)' }}>
                {fmtDuration(summary.netLaytimeMinutes)}
              </div>
            </div>
            <div style={{ background: 'var(--caelus-surface-muted)', border: '1px solid var(--caelus-border-subtle)', borderRadius: '0px', padding: '10px 12px' }}>
              <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)', fontWeight: 600 }}>{t('sof.summaryEvents')}</div>
              <div className="caelus-mono-num" style={{ fontSize: '18px', fontWeight: 700, marginTop: '4px' }}>
                {fmtNum(summary.eventCount, { maximumFractionDigits: 0 })}
              </div>
            </div>
          </div>

          {/* Port Call Particulars Header */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: '8px',
              padding: '10px',
              background: 'var(--caelus-surface-muted)',
              border: '1px solid var(--caelus-border-subtle)',
              borderRadius: '0px',
              fontSize: '12px',
            }}
          >
            <div>
              <span style={{ color: 'var(--caelus-ink-muted)' }}>{t('sof.fieldVesselImo')}: </span>
              <strong className="caelus-mono-num">{activeSof.vessel_imo}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--caelus-ink-muted)' }}>{t('sof.fieldPort')}: </span>
              <strong className="caelus-mono-num">{activeSof.unlocode}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--caelus-ink-muted)' }}>{t('sof.fieldVoyage')}: </span>
              <strong className="caelus-mono-num">{activeSof.voyage_number ?? '—'}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--caelus-ink-muted)' }}>{t('sof.fieldBerth')}: </span>
              <strong>{activeSof.berth_or_terminal ?? '—'}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--caelus-ink-muted)' }}>{t('sof.fieldNor')}: </span>
              <strong className="caelus-mono-num">{fmtUtc(activeSof.nor_tendered_utc)}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--caelus-ink-muted)' }}>{t('sof.fieldAllFast')}: </span>
              <strong className="caelus-mono-num">{fmtUtc(activeSof.all_fast_utc)}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--caelus-ink-muted)' }}>{t('sof.fieldAtd')}: </span>
              <strong className="caelus-mono-num">{fmtUtc(activeSof.atd_utc)}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--caelus-ink-muted)' }}>{t('sof.fieldSeal')}: </span>
              <strong className="caelus-mono-num" title={activeSof.sha256_seal}>
                {activeSof.sha256_seal.slice(0, 12)}
              </strong>
            </div>
          </div>

          {/* Timestamped BIMCO Event Log Table */}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
              <thead>
                <tr style={{ background: 'var(--caelus-surface-muted)', borderBottom: '1px solid var(--caelus-border-subtle)', textAlign: 'left' }}>
                  <th style={{ padding: '8px 10px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>{t('sof.colTimestamp')}</th>
                  <th style={{ padding: '8px 10px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>{t('sof.colEvent')}</th>
                  <th style={{ padding: '8px 10px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>{t('sof.colDuration')}</th>
                  <th style={{ padding: '8px 10px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>{t('sof.colDeductible')}</th>
                  <th style={{ padding: '8px 10px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>{t('sof.colRecordedBy')}</th>
                </tr>
              </thead>
              <tbody>
                {activeSof.events.map((ev) => (
                  <tr key={ev.event_id} style={{ borderBottom: '1px solid var(--caelus-border-subtle)' }}>
                    <td className="caelus-mono-num" style={{ padding: '8px 10px' }}>
                      {fmtUtc(ev.timestamp_utc)}
                    </td>
                    <td style={{ padding: '8px 10px', fontWeight: 600 }}>
                      {tEnum('sofEvent', ev.event_code)}
                    </td>
                    <td className="caelus-mono-num" style={{ padding: '8px 10px' }}>
                      {fmtDuration(ev.duration_minutes)}
                    </td>
                    <td style={{ padding: '8px 10px', color: ev.is_deductible ? 'var(--caelus-status-halt-fg)' : 'var(--caelus-ink-secondary)', fontWeight: ev.is_deductible ? 600 : 400 }}>
                      {ev.is_deductible ? t('sof.deductibleYes') : t('sof.deductibleNo')}
                    </td>
                    <td style={{ padding: '8px 10px', color: 'var(--caelus-ink-muted)' }}>
                      {ev.recorded_by ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
