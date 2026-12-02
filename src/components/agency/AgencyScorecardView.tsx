import React, { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import {
  fetchAgencyScorecard,
  type GlobalAgencyRecord,
  type GlobalAgencyScorecard,
} from '../../data/globalAgencySofClient';
import {
  classifyCarbonClientError,
  type CarbonQueryStatus,
} from '../../lib/agencySofClient';

interface AgencyScorecardViewProps {
  agency: GlobalAgencyRecord | null;
}

export const AgencyScorecardView: React.FC<AgencyScorecardViewProps> = ({ agency }) => {
  const { t, tCode, fmtNum, fmtUtc } = useI18n();
  const [selectedUnlocode, setSelectedUnlocode] = useState<string>('');
  const [scorecard, setScorecard] = useState<GlobalAgencyScorecard | null>(null);
  const [status, setStatus] = useState<CarbonQueryStatus>('EMPTY');
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const scopePorts = useMemo(() => {
    if (!agency) return [];
    const set = new Set<string>();
    if (agency.headquarters_unlocode) set.add(agency.headquarters_unlocode);
    for (const cov of agency.port_coverage) {
      if (cov.unlocode) set.add(cov.unlocode);
    }
    return Array.from(set).sort();
  }, [agency]);

  useEffect(() => {
    setSelectedUnlocode('');
  }, [agency?.agency_id]);

  useEffect(() => {
    if (!agency) {
      setScorecard(null);
      setStatus('EMPTY');
      setErrorCode(null);
      return;
    }
    let cancelled = false;
    fetchAgencyScorecard(agency.agency_id, selectedUnlocode || undefined)
      .then((card) => {
        if (cancelled) return;
        setScorecard(card);
        setStatus('OK');
        setErrorCode(null);
      })
      .catch((err) => {
        if (cancelled) return;
        const classified = classifyCarbonClientError(err);
        setScorecard(null);
        setStatus(classified.status);
        setErrorCode(classified.errorCode);
      });
    return () => {
      cancelled = true;
    };
  }, [agency, selectedUnlocode]);

  if (!agency) {
    return (
      <div
        data-testid="agency-scorecard-empty"
        style={{
          background: 'rgba(11, 20, 38, 0.78)',
          border: '1px solid var(--caelus-border-subtle)',
          borderRadius: '6px',
          padding: '28px 20px',
          textAlign: 'center',
        }}
      >
        <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--caelus-ink-primary)', marginBottom: '6px' }}>
          {t('agency.scorecardTitle')}
        </div>
        <div style={{ fontSize: '12.5px', color: 'var(--caelus-ink-secondary)' }}>
          {t('agency.scorecardSelectPrompt')}
        </div>
      </div>
    );
  }

  const axes: Array<{ key: string; label: string; value: number | null }> = [
    { key: 'accreditation', label: t('agency.axisAccreditation'), value: scorecard?.accreditation_score ?? null },
    { key: 'service_breadth', label: t('agency.axisServiceBreadth'), value: scorecard?.service_breadth_score ?? null },
    { key: 'port_network', label: t('agency.axisPortNetwork'), value: scorecard?.port_network_score ?? null },
    { key: 'reliability', label: t('agency.axisReliability'), value: scorecard?.operational_reliability_score ?? null },
    { key: 'composite', label: t('agency.axisComposite'), value: scorecard?.composite_score ?? null },
  ];

  return (
    <div
      data-testid="agency-scorecard-view"
      style={{
        background: 'rgba(11, 20, 38, 0.78)',
        border: '1px solid var(--caelus-border-subtle)',
        borderRadius: '6px',
        padding: '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        color: 'var(--caelus-ink-primary)',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '12px',
          borderBottom: '1px solid var(--caelus-border-subtle)',
          paddingBottom: '10px',
        }}
      >
        <div>
          <div style={{ fontSize: '15px', fontWeight: 700 }}>{agency.legal_name}</div>
          <div className="caelus-mono-num" style={{ fontSize: '11.5px', color: 'var(--caelus-ink-muted)', marginTop: '2px' }}>
            {agency.headquarters_unlocode ?? '—'} · {agency.iso_country_code} · {agency.imo_company_number ?? '—'}
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
            <span>{t('agency.scorecardScope')}</span>
            <select
              data-testid="scorecard-scope-select"
              value={selectedUnlocode}
              onChange={(e) => setSelectedUnlocode(e.target.value)}
              aria-label={t('agency.scorecardScope')}
              style={{
                height: '28px',
                padding: '0 8px',
                borderRadius: '4px',
                border: '1px solid var(--caelus-border-strong)',
                background: 'rgba(15, 25, 45, 0.84)',
                color: 'var(--caelus-ink-primary)',
                fontSize: '11.5px',
                fontFamily: 'var(--font-mono)',
              }}
            >
              <option value="">{t('agency.scorecardGlobalScope')}</option>
              {scopePorts.map((portCode) => (
                <option key={portCode} value={portCode}>
                  {portCode}
                </option>
              ))}
            </select>
          </label>

          <span
            className="caelus-mono-num"
            style={{
              fontSize: '11px',
              fontWeight: 600,
              padding: '3px 8px',
              borderRadius: '4px',
              background: 'rgba(15, 25, 45, 0.84)',
              border: '1px solid var(--caelus-border-strong)',
              color: 'var(--caelus-accent-cyan)',
            }}
          >
            {t('agency.statusLabel')}: {tCode(errorCode || status)}
          </span>
        </div>
      </div>

      {!scorecard ? (
        <div style={{ padding: '14px', background: 'rgba(15, 25, 45, 0.72)', border: '1px solid var(--caelus-border-subtle)', borderRadius: '6px' }}>
          <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '4px' }}>
            {t('agency.scorecardUnavailableTitle')}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
            {t('agency.scorecardUnavailableBody')}
          </div>
        </div>
      ) : null}

      {/* Multi-axis breakdown: verified numbers only, strictly '—' for null */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '10px' }}>
        {axes.map((axis) => {
          const pct = axis.value !== null ? Math.max(0, Math.min(100, axis.value)) : 0;
          return (
            <div
              key={axis.key}
              data-testid={`scorecard-axis-${axis.key}`}
              style={{
                background: axis.key === 'composite' ? 'rgba(56, 189, 248, 0.14)' : 'rgba(15, 25, 45, 0.72)',
                border: axis.key === 'composite' ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid var(--caelus-border-subtle)',
                borderRadius: '6px',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--caelus-ink-secondary)' }}>{axis.label}</div>
              <div
                className="caelus-mono-num"
                style={{ fontSize: '20px', fontWeight: 700, color: axis.key === 'composite' ? '#38BDF8' : 'var(--caelus-ink-primary)' }}
              >
                {axis.value !== null
                  ? fmtNum(axis.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
                  : '—'}
              </div>
              <div style={{ height: '5px', background: 'rgba(148, 179, 214, 0.16)', borderRadius: '999px', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${pct}%`,
                    height: '100%',
                    background: '#38BDF8',
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Methodology & Provenance Metadata */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '10px',
          paddingTop: '10px',
          borderTop: '1px solid var(--caelus-border-subtle)',
          fontSize: '11.5px',
          color: 'var(--caelus-ink-muted)',
        }}
      >
        <div>
          <div style={{ fontWeight: 600 }}>{t('agency.methodologyVersion')}</div>
          <div className="caelus-mono-num" style={{ color: 'var(--caelus-ink-primary)', marginTop: '2px' }}>
            {scorecard?.methodology_version ?? '—'}
          </div>
        </div>
        <div>
          <div style={{ fontWeight: 600 }}>{t('agency.calculatedAt')}</div>
          <div className="caelus-mono-num" style={{ color: 'var(--caelus-ink-primary)', marginTop: '2px' }}>
            {fmtUtc(scorecard?.calculated_at_utc)}
          </div>
        </div>
        <div>
          <div style={{ fontWeight: 600 }}>{t('agency.sourceProvenance')}</div>
          <div className="caelus-mono-num" style={{ color: 'var(--caelus-ink-primary)', marginTop: '2px' }}>
            {scorecard && scorecard.source_provenance.length > 0
              ? scorecard.source_provenance.map((h) => h.slice(0, 12)).join(', ')
              : '—'}
          </div>
        </div>
      </div>
    </div>
  );
};
