import React, { useState } from 'react';
import { Search, Sparkles } from 'lucide-react';
import { useI18n } from '../../i18n';
import { MENU_COPY_BY_LOCALE } from '../../domain/navigation/menuModel';

interface CaelusCoreSearchBarProps {
  compact?: boolean;
  variant?: 'rail' | 'topbar';
  onOpenQuickJump: (initialQuery?: string) => void;
  onOpenCore?: () => void;
  /** Deterministic query router handler (PR 3: "Pelican sertifika", "Piraeus entry", "Mersin hava yarın"). */
  onSubmitIntent?: (rawQuery: string) => void;
}

/**
 * Reusable CAELUS Çekirdek / Hızlı git search bar placed at the top of the navigation menu
 * (PR 1) and reused in the top-center Çekirdek bar (PR 3).
 */
export const CaelusCoreSearchBar: React.FC<CaelusCoreSearchBarProps> = ({
  compact = false,
  variant = 'rail',
  onOpenQuickJump,
  onOpenCore,
  onSubmitIntent,
}) => {
  const { locale } = useI18n();
  const copy = MENU_COPY_BY_LOCALE[locale] ?? MENU_COPY_BY_LOCALE.en;
  const [draft, setDraft] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = draft.trim();
    if (q) {
      if (onSubmitIntent) {
        onSubmitIntent(q);
      } else {
        onOpenQuickJump(q);
      }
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

  const formTestId = variant === 'topbar' ? 'topbar-core-search-bar' : 'rail-core-search-box';
  const inputTestId = variant === 'topbar' ? 'topbar-core-search-input' : 'rail-core-search-input';

  return (
    <form
      onSubmit={handleSubmit}
      data-testid={formTestId}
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
        borderRadius: '0px',
      }}
    >
      <Sparkles size={13} style={{ color: 'var(--caelus-gold, #C4A66F)', flexShrink: 0 }} />
      <input
        type="text"
        data-testid={inputTestId}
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
