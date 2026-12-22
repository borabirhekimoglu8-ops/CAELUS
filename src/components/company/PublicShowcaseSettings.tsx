import React, { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { companyApi, CompanyApiError } from '../../data/companyApi';
import type { PublicPageSettings, SavePublicPageBody } from '../../contracts/publicShowcase';
import { PUBLIC_SHIP_FIELDS, isValidShowcaseSlug, suggestShowcaseSlug } from '../../domain/company/publicShowcase';
import { PUBLIC_SHOWCASE_COPY } from '../../domain/company/publicShowcaseCopy';
import { roleAtLeast, type CompanyRole } from '../../domain/company/shipFields';

export interface PublicShowcaseSettingsProps {
  readonly companyId: string;
  readonly companyName: string;
  readonly role: CompanyRole;
  readonly load?: (cid: string) => Promise<{ page: PublicPageSettings }>;
  readonly save?: (cid: string, body: SavePublicPageBody) => Promise<{ page: PublicPageSettings }>;
}

const muted = 'var(--caelus-ink-muted, #9EB3CA)';
const inputStyle: React.CSSProperties = { fontSize: '12px', borderRadius: '0px', width: '100%', minWidth: 0, height: '30px', padding: '0 8px' };

/** Prompt 27 (Part B.5 / 24.7): admin settings for the public verified fleet showcase. */
export const PublicShowcaseSettings: React.FC<PublicShowcaseSettingsProps> = ({
  companyId,
  companyName,
  role,
  load = companyApi.publicPage,
  save = companyApi.savePublicPage,
}) => {
  const { locale } = useI18n();
  const copy = PUBLIC_SHOWCASE_COPY[locale] ?? PUBLIC_SHOWCASE_COPY.en;
  const canEdit = roleAtLeast(role, 'admin');
  const [page, setPage] = useState<PublicPageSettings | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [slug, setSlug] = useState('');
  const [fields, setFields] = useState<string[]>([]);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'taken' | 'failed'>('idle');

  useEffect(() => {
    let active = true;
    load(companyId)
      .then(({ page: p }) => {
        if (!active) return;
        setPage(p);
        setEnabled(p.enabled);
        setSlug(p.slug ?? suggestShowcaseSlug(companyName));
        setFields(p.ship_fields);
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      });
    return () => {
      active = false;
    };
  }, [companyId, companyName, load]);

  if (loadFailed) {
    return (
      <p data-testid="public-showcase-load-failed" style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-status-advisory-fg, #FCD34D)' }}>
        {copy.loadFailed}
      </p>
    );
  }
  if (!page) return null;

  const slugOk = isValidShowcaseSlug(slug);
  const link = page.slug && typeof window !== 'undefined' ? `${window.location.origin}/#/vitrin/${page.slug}` : null;

  const onSave = async () => {
    if (!slugOk) return;
    setState('saving');
    try {
      const { page: next } = await save(companyId, { enabled, slug, ship_fields: PUBLIC_SHIP_FIELDS.filter((k) => fields.includes(k)) });
      setPage(next);
      setState('saved');
    } catch (err) {
      setState(err instanceof CompanyApiError && err.code === 'SLUG_TAKEN' ? 'taken' : 'failed');
    }
  };

  return (
    <section data-testid="public-showcase-settings" style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
      <span className="caelus-label-xs">{copy.settingsTitle}</span>
      <p style={{ margin: 0, color: muted }}>{copy.settingsIntro}</p>
      {!canEdit && (
        <p data-testid="public-showcase-read-only" style={{ margin: 0, color: muted }}>
          {copy.readOnly}
        </p>
      )}
      <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <input type="checkbox" data-testid="public-showcase-enabled" checked={enabled} disabled={!canEdit} onChange={(e) => setEnabled(e.target.checked)} />
        {copy.enabledLabel}
      </label>
      <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', color: muted }}>
        {copy.slugLabel}
        <input
          data-testid="public-showcase-slug"
          value={slug}
          disabled={!canEdit}
          onChange={(e) => setSlug(e.target.value.trim().toLowerCase())}
          aria-invalid={!slugOk}
          style={inputStyle}
        />
        <span style={{ color: slugOk ? muted : 'var(--caelus-status-advisory-fg, #FCD34D)' }}>{copy.slugHint}</span>
      </label>
      <fieldset style={{ border: '1px solid var(--caelus-border-subtle, #16304D)', margin: 0, padding: '8px 10px' }}>
        <legend style={{ color: muted, padding: '0 4px' }}>{copy.fieldsHeading}</legend>
        <p style={{ margin: '0 0 6px', color: muted }}>{copy.fieldsHint}</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '4px 10px' }}>
          {PUBLIC_SHIP_FIELDS.map((k) => (
            <label key={k} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="checkbox"
                data-testid={`public-showcase-field-${k}`}
                checked={k === 'name' || fields.includes(k)}
                disabled={!canEdit || k === 'name'}
                onChange={(e) => setFields((prev) => (e.target.checked ? [...prev, k] : prev.filter((x) => x !== k)))}
              />
              {copy.fieldNames[k] ?? k}
            </label>
          ))}
        </div>
      </fieldset>
      {canEdit && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            className="caelus-btn-primary"
            data-testid="public-showcase-save"
            disabled={!slugOk || state === 'saving'}
            onClick={() => void onSave()}
            style={{ padding: '5px 12px', fontSize: '12px', fontWeight: 700, borderRadius: '0px' }}
          >
            {state === 'saving' ? copy.saving : copy.save}
          </button>
          {state === 'saved' && <span data-testid="public-showcase-saved">{copy.saved}</span>}
          {state === 'taken' && (
            <span role="alert" data-testid="public-showcase-slug-taken" style={{ color: 'var(--caelus-status-advisory-fg, #FCD34D)' }}>
              {copy.slugTaken}
            </span>
          )}
          {state === 'failed' && (
            <span role="alert" style={{ color: 'var(--caelus-status-advisory-fg, #FCD34D)' }}>
              {copy.saveFailed}
            </span>
          )}
        </div>
      )}
      {page.enabled && link ? (
        <span data-testid="public-showcase-link">
          {`${copy.linkLabel}: `}
          <a href={link} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--caelus-gold-text, #F5E7C6)' }}>
            {link}
          </a>
        </span>
      ) : (
        <span data-testid="public-showcase-off" style={{ color: muted }}>
          {copy.offNote}
        </span>
      )}
    </section>
  );
};
