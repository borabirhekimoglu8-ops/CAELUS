import React, { useState } from 'react';
import { Search, Sparkles } from 'lucide-react';
import { useI18n } from '../../i18n';
import { MENU_COPY_BY_LOCALE } from '../../domain/navigation/menuModel';

interface CaelusCoreSearchBarProps {
  compact?: boolean;
  onOpenQuickJump: (initialQuery?: string) => void;
  onOpenCore?: () => void;
}

/**
 * Reusable CAELUS Çekirdek / Hızlı git search bar placed at the top of the navigation menu
 * (PR 1) and reused in the top-center Çekirdek bar (PR 3).
 */
export const CaelusCoreSearchBar: React.FC<CaelusCoreSearchBarProps> = ({
  compact = false,
  onOpenQuickJump,
  onOpenCore,
}) => {
  const { locale } = useI18n();
  const copy = MENU_COPY_BY_LOCALE[locale] ?? MENU_COPY_BY_LOCALE.en;
  const [draft, setDraft] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = draft.trim();
    if (q) {
      onOpenQuickJump(q);
      setDraft('');
    } else if (onOpenCore) {
      onOpenCore();
    } else {
      onOpenQuickJump();
    }
  };

  if (compact) {
    return (
      <button
        type="button"
        data-testid="rail-core-search-box"
        aria-label={copy.coreSearchAria}
        title={copy.coreSearchPlaceholder}
        onClick={() => onOpenQuickJump()}
        className="caelus-primary-rail-item"
        style={{
          justifyContent: 'center',
          padding: 0,
          minHeight: '32px',
          height: '32px',
          border: '1px solid var(--caelus-border-subtle)',
          background: 'var(--caelus-surface-muted)',
          color: 'var(--caelus-gold-text, #F5E7C6)',
        }}
      >
        <Search size={15} />
      </button>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      data-testid="rail-core-search-box"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        padding: '0 8px',
        minHeight: '32px',
        height: '32px',
        border: '1px solid var(--caelus-border-strong)',
        background: 'var(--caelus-surface)',
        width: '100%',
      }}
    >
      <Sparkles size={13} style={{ color: 'var(--caelus-gold, #C4A66F)', flexShrink: 0 }} />
      <input
        type="text"
        data-testid="rail-core-search-input"
        aria-label={copy.coreSearchAria}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={copy.coreSearchPlaceholder}
        style={{
          flex: '1 1 auto',
          minWidth: 0,
          border: 'none',
          background: 'transparent',
          color: 'var(--caelus-ink-primary)',
          fontSize: '12px',
          outline: 'none',
          padding: '2px 0',
        }}
      />
    </form>
  );
};
