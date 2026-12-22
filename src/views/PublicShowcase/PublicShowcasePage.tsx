import React, { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { companyApi } from '../../data/companyApi';
import type { PublicShowcaseReply } from '../../contracts/publicShowcase';
import { PUBLIC_SHIP_FIELDS } from '../../domain/company/publicShowcase';
import { PUBLIC_SHOWCASE_COPY } from '../../domain/company/publicShowcaseCopy';

type Showcase = PublicShowcaseReply['showcase'];

export interface PublicShowcasePageProps {
  readonly slug: string;
  readonly fetchShowcase?: (slug: string) => Promise<PublicShowcaseReply>;
}

const muted = 'var(--caelus-ink-muted, #9EB3CA)';
const cell: React.CSSProperties = { padding: '6px 8px', borderBottom: '1px solid var(--caelus-border-subtle, #16304D)', textAlign: 'left', whiteSpace: 'nowrap' };

/**
 * Prompt 27 (Part B.5 / 24.7): the public, verified fleet showcase of one company.
 * Rendered on its own (no app shell, no sign-in) for `#/vitrin/<slug>`.
 */
export const PublicShowcasePage: React.FC<PublicShowcasePageProps> = ({ slug, fetchShowcase = companyApi.publicShowcase }) => {
  const { locale } = useI18n();
  const copy = PUBLIC_SHOWCASE_COPY[locale] ?? PUBLIC_SHOWCASE_COPY.en;
  const [showcase, setShowcase] = useState<Showcase | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let active = true;
    setShowcase(null);
    setMissing(false);
    fetchShowcase(slug)
      .then((r) => {
        if (active) setShowcase(r.showcase);
      })
      .catch(() => {
        if (active) setMissing(true);
      });
    return () => {
      active = false;
    };
  }, [slug, fetchShowcase]);

  useEffect(() => {
    if (showcase && typeof document !== 'undefined') document.title = `${showcase.companyName} · ${copy.pageTitleSuffix}`;
  }, [showcase, copy.pageTitleSuffix]);

  const nf = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }), [locale]);
  const df = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }), [locale]);

  const columns = useMemo(() => {
    if (!showcase) return [] as string[];
    const used = new Set<string>();
    for (const s of showcase.ships) for (const k of Object.keys(s.fields)) used.add(k);
    return PUBLIC_SHIP_FIELDS.filter((k) => used.has(k));
  }, [showcase]);

  const shell: React.CSSProperties = {
    minHeight: '100vh',
    background: 'var(--caelus-bg, #030A14)',
    color: 'var(--caelus-ink-primary, #E6EEF7)',
    padding: '32px 20px',
    boxSizing: 'border-box',
    fontSize: '13px',
  };

  if (missing) {
    return (
      <main style={shell}>
        <p data-testid="public-showcase-not-found">{copy.notFound}</p>
        <a href="/" style={{ color: 'var(--caelus-gold-text, #F5E7C6)' }}>
          {copy.openApp}
        </a>
      </main>
    );
  }
  if (!showcase) {
    return (
      <main style={shell}>
        <p data-testid="public-showcase-loading" style={{ color: muted }}>
          {copy.loading}
        </p>
      </main>
    );
  }

  const f = showcase.figures;
  const stat = (id: string, label: string, value: string, note: string) => (
    <div data-testid={id} style={{ border: '1px solid var(--caelus-border-subtle, #16304D)', padding: '10px 12px', minWidth: '150px' }}>
      <div style={{ color: muted, fontSize: '11.5px' }}>{label}</div>
      <div style={{ fontSize: '18px', fontWeight: 700 }}>{value}</div>
      {note && <div style={{ color: muted, fontSize: '11px' }}>{note}</div>}
    </div>
  );
  const fmt = (k: string, v: string | number | undefined) => (v === undefined ? '—' : typeof v === 'number' && k !== 'build_year' ? nf.format(v) : String(v));

  return (
    <main data-testid="public-showcase-page" style={shell}>
      <div style={{ maxWidth: '1100px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
        <header>
          <h1 style={{ margin: 0, fontSize: '22px', color: 'var(--caelus-gold-text, #F5E7C6)' }}>{showcase.companyName}</h1>
          <p style={{ margin: '4px 0 0', color: muted }}>{copy.pageTitleSuffix}</p>
          <p data-testid="public-showcase-last-updated" style={{ margin: '8px 0 0' }}>
            {`${copy.lastUpdated}: ${df.format(new Date(showcase.lastUpdatedUtc))}`}
          </p>
        </header>
        <p style={{ margin: 0, color: muted }}>{copy.verifiedNote}</p>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          {stat('public-showcase-ship-count', copy.ships, nf.format(f.shipCount), '')}
          {stat(
            'public-showcase-total-gt',
            copy.totalGt,
            f.totalGrossTonnage === null ? copy.unknown : nf.format(f.totalGrossTonnage),
            f.totalGrossTonnage === null ? '' : copy.knownFor(f.grossTonnageKnownFor, f.shipCount)
          )}
          {stat(
            'public-showcase-average-age',
            copy.averageAge,
            f.averageAgeYears === null ? copy.unknown : `${nf.format(f.averageAgeYears)} ${copy.years}`,
            f.averageAgeYears === null ? '' : copy.knownFor(f.ageKnownFor, f.shipCount)
          )}
        </div>
        {f.flags.length > 0 && (
          <div data-testid="public-showcase-flags">{`${copy.flags}: ${f.flags.map((x) => `${x.iso2} (${x.count})`).join(', ')}`}</div>
        )}
        {f.shipTypes.length > 0 && (
          <div data-testid="public-showcase-types">{`${copy.shipTypes}: ${f.shipTypes.map((x) => `${x.name} (${x.count})`).join(', ')}`}</div>
        )}
        {showcase.ships.length === 0 ? (
          <p data-testid="public-showcase-no-ships" style={{ color: muted }}>
            {copy.noShips}
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table data-testid="public-showcase-ships" style={{ borderCollapse: 'collapse', width: '100%' }}>
              <thead>
                <tr>
                  <th style={cell}>{copy.fieldNames.imo}</th>
                  {columns.map((k) => (
                    <th key={k} style={cell}>
                      {copy.fieldNames[k] ?? k}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {showcase.ships.map((s) => (
                  <tr key={s.imo} data-testid={`public-showcase-ship-${s.imo}`}>
                    <td style={cell}>{s.imo}</td>
                    {columns.map((k) => (
                      <td key={k} style={cell}>
                        {fmt(k, s.fields[k])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <a href="/" style={{ color: 'var(--caelus-gold-text, #F5E7C6)' }}>
          {copy.openApp}
        </a>
      </div>
    </main>
  );
};

