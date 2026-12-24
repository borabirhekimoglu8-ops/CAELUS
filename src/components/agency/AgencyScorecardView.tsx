import React from 'react';
import { useI18n } from '../../i18n';
import { isBrowserVaultMode, isMappedSource, isOfficialRegisterSource, type GlobalAgencyRecord } from '../../data/globalAgencySofClient';
import { useAgencyScorecard } from './useAgencyScorecard';

interface AgencyScorecardViewProps {
  agency: GlobalAgencyRecord | null;
}

export const AgencyScorecardView: React.FC<AgencyScorecardViewProps> = ({ agency }) => {
  const { t, tCode, fmtNum, fmtUtc } = useI18n();
  const { selectedUnlocode, setSelectedUnlocode, scorecard, status, errorCode, scopePorts, axes } = useAgencyScorecard(agency);

  if (!agency) {
    return (
      <div
        data-testid="agency-scorecard-empty"
        style={{
          background: 'var(--caelus-surface-muted)',
          border: '1px solid var(--caelus-border-subtle)',
          borderRadius: '0px',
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

  return (
    <div
      data-testid="agency-scorecard-view"
      style={{
        background: 'var(--caelus-surface-muted)',
        border: '1px solid var(--caelus-border-subtle)',
        borderRadius: '0px',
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
          <div className="caelus-mono-num" style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)', marginTop: '2px' }}>
            {agency.headquarters_unlocode ?? '—'} · {agency.iso_country_code} · {agency.imo_company_number ?? '—'}
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
            <span>{t('agency.scorecardScope')}</span>
            <select
              data-testid="scorecard-scope-select"
              value={selectedUnlocode}
              onChange={(e) => setSelectedUnlocode(e.target.value)}
              aria-label={t('agency.scorecardScope')}
              style={{
                height: '28px',
                padding: '0 8px',
                borderRadius: '0px',
                border: '1px solid var(--caelus-border-strong)',
                background: 'var(--caelus-surface-muted)',
                color: 'var(--caelus-ink-primary)',
                fontSize: '12px',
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
              fontSize: '12px',
              fontWeight: 600,
              padding: '3px 8px',
              borderRadius: '0px',
              background: 'var(--caelus-surface-muted)',
              border: '1px solid var(--caelus-border-strong)',
              color: 'var(--caelus-accent-cyan)',
            }}
          >
            {t('agency.statusLabel')}: {tCode(errorCode || status)}
          </span>
        </div>
      </div>

      {(agency.registry_sources?.length || agency.lei_code || agency.physical_address) && (
        <section
          data-testid="agency-registry-evidence"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px 16px', padding: '12px', background: 'var(--caelus-surface-muted)', border: '1px solid var(--caelus-border-subtle)', borderRadius: '0px', fontSize: '12px' }}
        >
          <div style={{ gridColumn: '1 / -1', fontWeight: 700, fontSize: '12.5px' }}>{t('agency.evidenceTitle')}</div>
          {[
            [t('agency.verifiedSource'), isMappedSource(agency.registry_sources) ? t('agency.srcOsm') : isOfficialRegisterSource(agency.registry_sources) ? t('agency.srcRegistry') : agency.registry_sources?.length ? t('agency.srcGleif') : null],
            [t('agency.leiLabel'), agency.lei_code ?? null],
            [t('agency.registryStatusLabel'), agency.legal_status ?? null],
            [t('agency.foundedLabel'), agency.founded_year != null ? String(agency.founded_year) : null],
            [t('agency.addressLabel'), agency.physical_address ?? null],
          ].map(([label, value]) => (
            <div key={String(label)} style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
              <span style={{ color: 'var(--caelus-ink-muted)', fontSize: '12px' }}>{label}</span>
              <span style={{ color: value ? 'var(--caelus-ink-primary)' : 'var(--caelus-ink-muted)', overflowWrap: 'anywhere' }}>{value ?? t('agency.unknownValue')}</span>
            </div>
          ))}
          <a href={agency.source_url} target="_blank" rel="noreferrer" style={{ gridColumn: '1 / -1', color: 'var(--caelus-accent-cyan)', fontSize: '12px', overflowWrap: 'anywhere' }}>
            {agency.source_url}
          </a>
        </section>
      )}

      {isBrowserVaultMode() && (
        <div data-testid="agency-browser-vault-note" style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
          {t('agency.browserVaultNote')}
        </div>
      )}

      {!scorecard ? (
        <div style={{ padding: '14px', background: 'var(--caelus-surface-muted)', border: '1px solid var(--caelus-border-subtle)', borderRadius: '0px' }}>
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
                background: axis.key === 'composite' ? 'var(--caelus-surface-muted)' : 'var(--caelus-surface-muted)',
                border: axis.key === 'composite' ? '1px solid var(--caelus-border-strong)' : '1px solid var(--caelus-border-subtle)',
                borderRadius: '0px',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--caelus-ink-secondary)' }}>{axis.label}</div>
              <div
                className="caelus-mono-num"
                style={{ fontSize: '20px', fontWeight: 700, color: axis.key === 'composite' ? 'var(--caelus-accent-cyan)' : 'var(--caelus-ink-primary)' }}
              >
                {axis.value !== null
                  ? fmtNum(axis.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
                  : '—'}
              </div>
              <div style={{ height: '5px', background: 'var(--caelus-border-subtle)', borderRadius: '0px', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${pct}%`,
                    height: '100%',
                    background: 'var(--caelus-accent-cyan)',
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
          fontSize: '12px',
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
