import React from 'react';
import { useI18n } from '../../i18n';
import { TRUST_UI_COPY } from '../../domain/trust/trustCopy';

interface SkeletonCardProps {
  readonly lines?: number;
  readonly minHeight?: string;
}

/**
 * Sharp 0px skeleton placeholder shown while live ship/port/voyage feeds are loading.
 */
export const SkeletonCard: React.FC<SkeletonCardProps> = ({
  lines = 3,
  minHeight = '96px',
}) => {
  const { locale } = useI18n();
  const copy = TRUST_UI_COPY[locale] ?? TRUST_UI_COPY.en;
  const rows = Array.from({ length: Math.max(1, Math.min(6, lines)) }, (_, i) => i);

  return (
    <div
      data-testid="caelus-skeleton-card"
      role="status"
      aria-busy="true"
      aria-label={copy.skeletonLoadingAria}
      style={{
        minHeight,
        padding: '14px 16px',
        borderRadius: '0px',
        background: 'var(--caelus-surface)',
        border: '1px solid var(--caelus-border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      {rows.map((idx) => (
        <div
          key={idx}
          className="caelus-skeleton"
          style={{
            height: idx === 0 ? '14px' : '11px',
            width: idx === 0 ? '48%' : idx === rows.length - 1 ? '66%' : '88%',
            borderRadius: '0px',
            background: 'var(--caelus-border-subtle)',
            opacity: 0.65,
          }}
        />
      ))}
    </div>
  );
};
