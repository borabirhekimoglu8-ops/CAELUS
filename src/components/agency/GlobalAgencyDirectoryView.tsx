import React from 'react';
import { RefreshCw, ExternalLink, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n';
import { isMappedSource, isOfficialRegisterSource, type GlobalAgencyRecord } from '../../data/globalAgencySofClient';
import { ACCREDITATION_OPTIONS, SERVICE_OPTIONS, useAgencyDirectory } from './useAgencyDirectory';

interface GlobalAgencyDirectoryViewProps {
  initialUnlocode?: string;
  onSelectAgencyForScorecard: (agency: GlobalAgencyRecord) => void;
}

export const GlobalAgencyDirectoryView: React.FC<GlobalAgencyDirectoryViewProps> = ({
  initialUnlocode = '',
  onSelectAgencyForScorecard,
}) => {
  const { t, tEnum, tCode, fmtNum, fmtUtc } = useI18n();

  const {
    unlocode, setUnlocode, country, setCountry, accreditation, setAccreditation, service, setService, searchQuery, setSearchQuery,
    agencies, needPort, portQuery, setPortQuery, portHits, setPortHits, nextCursor, totalCount, status, errorCode, loading, loadAgencies,
  } = useAgencyDirectory(initialUnlocode);

  return (
    <div
      data-testid="global-agency-directory-view"
      style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
    >
      {/* Institutional Filter Bar */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
          gap: '10px',
          background: 'var(--caelus-surface-muted)',
          border: '1px solid var(--caelus-border-subtle)',
          borderRadius: '0px',
          padding: '12px',
        }}
      >
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
          <span>{t('agency.filterSearch')}</span>
          <input
            type="text"
            data-testid="agency-filter-search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('agency.filterSearchPlaceholder')}
            aria-label={t('agency.filterSearch')}
            style={{
              height: '32px',
              padding: '0 8px',
              borderRadius: '0px',
              border: '1px solid var(--caelus-border-strong)',
              background: 'var(--caelus-surface-muted)',
              color: 'var(--caelus-ink-primary)',
              fontSize: '12px',
            }}
          />
        </label>

        <label style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
          <span>{t('agency.portSearch')}</span>
          <input
            type="text"
            data-testid="agency-filter-port"
            value={portQuery}
            onChange={(e) => setPortQuery(e.target.value)}
            placeholder={t('agency.portSearchPlaceholder')}
            aria-label={t('agency.portSearch')}
            autoComplete="off"
            style={{
              height: '32px',
              padding: '0 8px',
              borderRadius: '0px',
              border: '1px solid var(--caelus-border-strong)',
              background: 'var(--caelus-surface-muted)',
              color: 'var(--caelus-ink-primary)',
              fontSize: '12px',
            }}
          />
          {portHits.length > 0 && (
            <ul
              role="listbox"
              data-testid="agency-port-hits"
              style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 20, listStyle: 'none', margin: '2px 0 0', padding: 0, background: 'var(--caelus-surface-solid)', border: '1px solid var(--caelus-border-strong)', maxHeight: '260px', overflowY: 'auto' }}
            >
              {portHits.map((p) => (
                <li key={p.unlocode}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={unlocode === p.unlocode}
                    onClick={() => {
                      setUnlocode(p.unlocode);
                      setCountry('');
                      setPortQuery(p.name);
                      setPortHits([]);
                    }}
                    style={{ all: 'unset', boxSizing: 'border-box', display: 'flex', justifyContent: 'space-between', gap: '8px', width: '100%', padding: '7px 9px', cursor: 'pointer', fontSize: '12px', fontWeight: 500, color: 'var(--caelus-ink-primary)', borderBottom: '1px solid var(--caelus-surface-hover)' }}
                  >
                    <span>{p.name}</span>
                    <span className="caelus-mono-num" style={{ color: 'var(--caelus-ink-muted)' }}>{p.unlocode}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
          <span>{t('agency.filterUnlocode')}</span>
          <input
            type="text"
            data-testid="agency-filter-unlocode"
            value={unlocode}
            onChange={(e) => setUnlocode(e.target.value.toUpperCase().slice(0, 5))}
            placeholder={t('agency.filterUnlocodePlaceholder')}
            aria-label={t('agency.filterUnlocode')}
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
          <span>{t('agency.filterCountry')}</span>
          <input
            type="text"
            data-testid="agency-filter-country"
            value={country}
            onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 2))}
            placeholder={t('agency.filterCountryPlaceholder')}
            aria-label={t('agency.filterCountry')}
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
          <span>{t('agency.filterAccreditation')}</span>
          <select
            data-testid="agency-filter-accreditation"
            value={accreditation}
            onChange={(e) => setAccreditation(e.target.value)}
            aria-label={t('agency.filterAccreditation')}
            style={{
              height: '32px',
              padding: '0 8px',
              borderRadius: '0px',
              border: '1px solid var(--caelus-border-strong)',
              background: 'var(--caelus-surface-muted)',
              color: 'var(--caelus-ink-primary)',
              fontSize: '12px',
            }}
          >
            <option value="">{t('agency.filterAll')}</option>
            {ACCREDITATION_OPTIONS.map((code) => (
              <option key={code} value={code}>
                {tEnum('accreditation', code)}
              </option>
            ))}
          </select>
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: 'var(--caelus-ink-secondary)', fontWeight: 600 }}>
          <span>{t('agency.filterService')}</span>
          <select
            data-testid="agency-filter-service"
            value={service}
            onChange={(e) => setService(e.target.value)}
            aria-label={t('agency.filterService')}
            style={{
              height: '32px',
              padding: '0 8px',
              borderRadius: '0px',
              border: '1px solid var(--caelus-border-strong)',
              background: 'var(--caelus-surface-muted)',
              color: 'var(--caelus-ink-primary)',
              fontSize: '12px',
            }}
          >
            <option value="">{t('agency.filterAll')}</option>
            {SERVICE_OPTIONS.map((code) => (
              <option key={code} value={code}>
                {tEnum('service', code)}
              </option>
            ))}
          </select>
        </label>

        <div style={{ display: 'flex', alignItems: 'flex-end' }}>
          <button
            type="button"
            onClick={() => void loadAgencies({ bypassEtag: true })}
            disabled={loading}
            aria-label={t('agency.refreshBtn')}
            style={{
              height: '32px',
              width: '100%',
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
        </div>
      </div>

      {/* Fail-Closed Status Banner when CARBON daemon endpoint is offline or mismatched */}
      {(status === 'OFFLINE' || status === 'VALIDATION_ERROR') && (
        <div
          data-testid="agency-offline-banner"
          style={{
            padding: '10px 12px',
            background: 'var(--caelus-surface-muted)',
            border: '1px solid var(--caelus-border-strong)',
            borderRadius: '0px',
            fontSize: '12px',
            color: 'var(--caelus-ink-secondary)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <span>{t('agency.offlineBanner', { code: tCode(errorCode) })}</span>
          <span className="caelus-mono-num" style={{ fontSize: '12px', color: 'var(--caelus-accent-cyan)', fontWeight: 600 }}>
            {tCode(status)}
          </span>
        </div>
      )}

      {(unlocode.trim().toUpperCase().startsWith('TR') || country.trim().toUpperCase() === 'TR') && (
        <a
          href="https://acente.uab.gov.tr"
          target="_blank"
          rel="noreferrer"
          data-testid="agency-tr-registry-link"
          style={{ fontSize: '12px', color: 'var(--caelus-accent-cyan)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
        >
          <ExternalLink size={12} />
          {t('agency.trRegistryLink')}
        </a>
      )}
      {/* Results Table or Clean Institutional Empty State */}
      {agencies.length === 0 ? (
        <div
          data-testid="agency-directory-empty"
          style={{
            background: 'var(--caelus-surface-muted)',
            border: '1px solid var(--caelus-border-subtle)',
            borderRadius: '0px',
            padding: '28px 20px',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--caelus-ink-primary)', marginBottom: '6px' }}>
            {needPort ? t('agency.pickPortTitle') : t('agency.emptyDirectoryTitle')}
          </div>
          <div style={{ fontSize: '12.5px', color: 'var(--caelus-ink-secondary)', maxWidth: '540px', margin: '0 auto', lineHeight: 1.55 }}>
            {needPort ? t('agency.pickPortBody') : t('agency.emptyDirectoryBody')}
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '12px',
              color: 'var(--caelus-ink-muted)',
            }}
          >
            <span className="caelus-mono-num">
              {t('agency.totalCountLabel', { count: fmtNum(totalCount, { maximumFractionDigits: 0 }) })}
            </span>
          </div>

          <div
            style={{
              background: 'var(--caelus-surface-muted)',
              border: '1px solid var(--caelus-border-subtle)',
              borderRadius: '0px',
              overflowX: 'auto',
            }}
          >
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '12px',
                color: 'var(--caelus-ink-primary)',
              }}
            >
              <thead>
                <tr style={{ background: 'var(--caelus-surface-muted)', borderBottom: '1px solid var(--caelus-border-subtle)', textAlign: 'left' }}>
                  <th style={{ padding: '9px 10px', fontWeight: 600, color: 'var(--caelus-ink-secondary)' }}>{t('agency.colLegalName')}</th>
                  <th style={{ padding: '9px 10px', fontWeight: 600, color: 'var(--caelus-ink-secondary)' }}>{t('agency.colCountry')}</th>
                  <th style={{ padding: '9px 10px', fontWeight: 600, color: 'var(--caelus-ink-secondary)' }}>{t('agency.colHqUnlocode')}</th>
                  <th style={{ padding: '9px 10px', fontWeight: 600, color: 'var(--caelus-ink-secondary)' }}>{t('agency.colImoCompany')}</th>
                  <th style={{ padding: '9px 10px', fontWeight: 600, color: 'var(--caelus-ink-secondary)' }}>{t('agency.colContact')}</th>
                  <th style={{ padding: '9px 10px', fontWeight: 600, color: 'var(--caelus-ink-secondary)' }}>{t('agency.colPorts')}</th>
                  <th style={{ padding: '9px 10px', fontWeight: 600, color: 'var(--caelus-ink-secondary)' }}>{t('agency.colAccreditations')}</th>
                  <th style={{ padding: '9px 10px', fontWeight: 600, color: 'var(--caelus-ink-secondary)' }}>{t('agency.colProvenance')}</th>
                  <th style={{ padding: '9px 10px' }} />
                </tr>
              </thead>
              <tbody>
                {agencies.map((ag) => (
                  <tr key={ag.agency_id} style={{ borderBottom: '1px solid var(--caelus-border-subtle)' }}>
                    <td style={{ padding: '10px', fontWeight: 600, minWidth: '220px' }}>
                      <div>{ag.legal_name}</div>
                      {ag.registry_sources && ag.registry_sources.length > 0 && (
                        <div
                          data-testid="agency-source-badge"
                          style={{
                            display: 'inline-block',
                            marginTop: '4px',
                            padding: '1px 6px',
                            fontSize: '12px',
                            fontWeight: 600,
                            border: `1px solid ${isMappedSource(ag.registry_sources) ? 'var(--caelus-status-cleared-fg)' : 'var(--caelus-border-strong)'}`,
                            color: isMappedSource(ag.registry_sources) ? 'var(--caelus-status-cleared-fg)' : 'var(--caelus-ink-secondary)',
                          }}
                        >
                          {isMappedSource(ag.registry_sources)
                            ? t('agency.srcOsm')
                            : isOfficialRegisterSource(ag.registry_sources)
                              ? t('agency.srcRegistry')
                              : t('agency.srcGleif')}
                          {typeof ag.distance_km === 'number' ? ` · ${ag.distance_km.toFixed(1)} km` : ''}
                        </div>
                      )}
                      {(ag.lei_code || ag.founded_year || ag.legal_status || ag.physical_address) && (
                        <div style={{ marginTop: '3px', fontSize: '12px', fontWeight: 400, color: 'var(--caelus-ink-muted)', lineHeight: 1.45 }}>
                          {[
                            ag.lei_code ? `${t('agency.leiLabel')} ${ag.lei_code}` : null,
                            ag.founded_year ? `${t('agency.foundedLabel')} ${ag.founded_year}` : null,
                            ag.legal_status ? `${t('agency.registryStatusLabel')}: ${ag.legal_status}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          {ag.physical_address ? <div>{ag.physical_address}</div> : null}
                        </div>
                      )}
                    </td>
                    <td className="caelus-mono-num" style={{ padding: '10px' }}>
                      {ag.iso_country_code}
                    </td>
                    <td className="caelus-mono-num" style={{ padding: '10px' }}>
                      {ag.headquarters_unlocode ?? '—'}
                    </td>
                    <td className="caelus-mono-num" style={{ padding: '10px' }}>
                      {ag.imo_company_number ?? '—'}
                    </td>
                    <td style={{ padding: '10px', fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
                      <div>{ag.ops_email ?? '—'}</div>
                      <div className="caelus-mono-num">{ag.ops_phone_24_7 ?? '—'}</div>
                    </td>
                    <td style={{ padding: '10px' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                        {ag.port_coverage.length > 0
                          ? ag.port_coverage.map((pc) => (
                              <span
                                key={pc.unlocode}
                                className="caelus-mono-num"
                                style={{
                                  fontSize: '12px',
                                  padding: '2px 6px',
                                  borderRadius: '0px',
                                  background: 'var(--caelus-surface-muted)',
                                  color: 'var(--caelus-ink-primary)',
                                  border: '1px solid var(--caelus-border-strong)',
                                  fontWeight: 600,
                                }}
                              >
                                {pc.unlocode}
                              </span>
                            ))
                          : '—'}
                      </div>
                    </td>
                    <td style={{ padding: '10px' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                        {ag.accreditations.length > 0
                          ? ag.accreditations.map((code) => (
                              <span
                                key={code}
                                style={{
                                  fontSize: '12px',
                                  padding: '2px 6px',
                                  borderRadius: '0px',
                                  background: 'var(--caelus-surface-muted)',
                                  color: 'var(--caelus-accent-cyan)',
                                  border: '1px solid var(--caelus-border-strong)',
                                  fontWeight: 600,
                                }}
                              >
                                {tEnum('accreditation', code)}
                              </span>
                            ))
                          : '—'}
                      </div>
                    </td>
                    <td style={{ padding: '10px', fontSize: '12px' }}>
                      <a
                        href={ag.source_url}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: 'var(--caelus-accent-cyan)', display: 'inline-flex', alignItems: 'center', gap: '4px', textDecoration: 'none', fontWeight: 600 }}
                      >
                        <span>{t('agency.verifiedSource')}</span>
                        <ExternalLink size={11} />
                      </a>
                      <div
                        className="caelus-mono-num"
                        style={{ color: 'var(--caelus-ink-muted)', fontSize: '12px', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}
                        title={ag.sha256_provenance}
                      >
                        <ShieldCheck size={11} color="var(--caelus-accent-cyan)" />
                        <span>{ag.sha256_provenance.slice(0, 12)}</span>
                        <span>·</span>
                        <span>{fmtUtc(ag.verified_at_utc)}</span>
                      </div>
                    </td>
                    <td style={{ padding: '10px', textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={() => onSelectAgencyForScorecard(ag)}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '0px',
                          border: '1px solid var(--caelus-border-strong)',
                          background: 'var(--caelus-surface-muted)',
                          color: 'var(--caelus-accent-cyan)',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {t('agency.inspectScorecardBtn')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {nextCursor && (
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <button
                type="button"
                data-testid="agency-load-more-btn"
                disabled={loading}
                onClick={() => void loadAgencies({ cursor: nextCursor, append: true })}
                style={{
                  padding: '7px 16px',
                  borderRadius: '0px',
                  border: '1px solid var(--caelus-border-strong)',
                  background: 'var(--caelus-surface-muted)',
                  color: 'var(--caelus-ink-primary)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: loading ? 'wait' : 'pointer',
                }}
              >
                {t('agency.loadMoreBtn')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
