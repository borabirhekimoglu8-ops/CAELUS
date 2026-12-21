import React, { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { WHITE_LABEL_COPY } from '../../domain/company/whiteLabelCopy';
import {
  normalizeBrandHex,
  type CompanyWhiteLabelBrand,
} from '../../domain/company/whiteLabelTheme';

export interface CompanyCoBrandBadgeProps {
  readonly brand: CompanyWhiteLabelBrand;
}

/**
 * Prompt 27 (Part A.5): Company co-brand badge placed NEXT TO the sacred CAELUS 3-crescent emblem.
 * Never replaces or alters CAELUS's logo (`AGENTS.md` Rule #2).
 */
export const CompanyCoBrandBadge: React.FC<CompanyCoBrandBadgeProps> = ({ brand }) => {
  const { locale } = useI18n();
  const copy = WHITE_LABEL_COPY[locale] ?? WHITE_LABEL_COPY.en;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [brand.logoUrl]);

  const accentHex = normalizeBrandHex(brand.brandColor) ?? normalizeBrandHex(brand.accentColor);
  const label = (brand.shortCode && brand.shortCode.trim()) || brand.legalName;

  return (
    <div
      data-testid="header-company-cobrand"
      data-company-id={brand.companyId}
      aria-label={`${copy.badgeAriaPrefix}: ${brand.legalName}`}
      title={brand.legalName}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '8px',
        padding: '0 10px',
        height: '32px',
        marginLeft: '4px',
        borderLeft: `3px solid ${accentHex ?? 'var(--caelus-gold, #C4A66F)'}`,
        borderTop: '1px solid var(--caelus-border-subtle, #16304D)',
        borderRight: '1px solid var(--caelus-border-subtle, #16304D)',
        borderBottom: '1px solid var(--caelus-border-subtle, #16304D)',
        background: 'var(--caelus-surface, #071729)',
        borderRadius: '0px',
        maxWidth: '200px',
        flexShrink: 0,
      }}
    >
      {brand.logoUrl && !imgFailed && (
        <img
          src={brand.logoUrl}
          alt={`${brand.legalName} ${copy.logoAltSuffix}`}
          data-testid="header-company-cobrand-logo"
          width={22}
          height={22}
          onError={() => setImgFailed(true)}
          style={{
            width: '22px',
            height: '22px',
            objectFit: 'contain',
            display: 'block',
            borderRadius: '0px',
            flexShrink: 0,
          }}
        />
      )}
      <span
        data-testid="header-company-cobrand-name"
        style={{
          fontSize: '12px',
          fontWeight: 700,
          letterSpacing: '0.04em',
          color: 'var(--caelus-ink-primary, #F3F6FA)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {label}
      </span>
    </div>
  );
};
