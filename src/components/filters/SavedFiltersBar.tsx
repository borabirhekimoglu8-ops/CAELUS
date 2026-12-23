import React, { useCallback, useEffect, useState } from 'react';
import { Bookmark, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  MAX_SAVED_FILTERS_PER_USER,
  type SavedFilterQuery,
  type SavedFilterRecord,
  type SavedFilterScreen,
} from '../../contracts/savedFiltersApi';
import { companyApi } from '../../data/companyApi';
import { savedFiltersApi, SavedFiltersApiError } from '../../data/savedFiltersApi';
import { SAVED_FILTERS_COPY } from '../../domain/filters/savedFiltersCopy';

export interface SavedFiltersBarProps {
  readonly screen: SavedFilterScreen;
  readonly currentQuery: SavedFilterQuery;
  readonly onApply: (query: SavedFilterQuery) => void;
  /** Optional static state used by Storybook stories (skips network calls when provided). */
  readonly initialState?: {
    readonly filters: readonly SavedFilterRecord[];
    readonly totalCount: number;
    readonly signedOut?: boolean;
  };
}

export const SavedFiltersBar: React.FC<SavedFiltersBarProps> = ({
  screen,
  currentQuery,
  onApply,
  initialState,
}) => {
  const { locale } = useI18n();
  const copy = SAVED_FILTERS_COPY[locale] ?? SAVED_FILTERS_COPY.en;

  const [filters, setFilters] = useState<readonly SavedFilterRecord[]>(initialState?.filters ?? []);
  const [totalCount, setTotalCount] = useState<number>(initialState?.totalCount ?? 0);
  const [signedOut, setSignedOut] = useState<boolean>(Boolean(initialState?.signedOut));
  const [loading, setLoading] = useState<boolean>(!initialState);
  const [saving, setSaving] = useState<boolean>(false);
  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [draftName, setDraftName] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const loadFilters = useCallback(async () => {
    if (initialState) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      // A visitor who is not signed in has no saved filters; asking anyway only logs a 401 in the browser.
      const me = await companyApi.me().catch(() => null);
      if (me && !me.user) {
        setSignedOut(true);
        setFilters([]);
        setTotalCount(0);
        return;
      }
      const res = await savedFiltersApi.list(screen);
      setFilters(res.filters);
      setTotalCount(res.totalCount);
      setSignedOut(false);
    } catch (err) {
      if (err instanceof SavedFiltersApiError && err.status === 401) {
        setSignedOut(true);
        setFilters([]);
        setTotalCount(0);
      } else {
        setErrorMsg(copy.errorGeneric);
      }
    } finally {
      setLoading(false);
    }
  }, [screen, initialState, copy.errorGeneric]);

  useEffect(() => {
    if (initialState) return;
    void loadFilters();
  }, [loadFilters, initialState]);

  const atLimit = totalCount >= MAX_SAVED_FILTERS_PER_USER;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) {
      setErrorMsg(copy.errorEmptyName);
      return;
    }
    if (atLimit) {
      setErrorMsg(copy.limitReachedHint);
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await savedFiltersApi.create({
        screen,
        name: trimmed,
        query: currentQuery,
      });
      setFilters((prev) => [res.filter, ...prev]);
      setTotalCount(res.totalCount);
      setActiveId(res.filter.id);
      setDraftName('');
      setFormOpen(false);
    } catch (err) {
      if (err instanceof SavedFiltersApiError && err.status === 401) {
        setSignedOut(true);
      } else if (err instanceof SavedFiltersApiError && err.code === 'SAVED_FILTER_LIMIT_REACHED') {
        setTotalCount(MAX_SAVED_FILTERS_PER_USER);
        setErrorMsg(copy.limitReachedHint);
      } else {
        setErrorMsg(copy.errorGeneric);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setErrorMsg(null);
    try {
      const res = await savedFiltersApi.remove(id);
      setFilters((prev) => prev.filter((f) => f.id !== id));
      setTotalCount(res.totalCount);
      if (activeId === id) setActiveId(null);
    } catch (err) {
      if (err instanceof SavedFiltersApiError && err.status === 401) {
        setSignedOut(true);
      } else {
        setErrorMsg(copy.errorGeneric);
      }
    }
  };

  return (
    <section
      data-testid={`saved-filters-bar-${screen}`}
      aria-label={copy.heading}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        padding: '10px 12px',
        border: '1px solid var(--caelus-border-subtle, #16304D)',
        background: 'var(--caelus-surface, #071729)',
        borderRadius: '0px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
          <Bookmark size={13} style={{ color: 'var(--caelus-gold, #C4A66F)' }} />
          <span
            style={{
              fontSize: '11.5px',
              fontWeight: 700,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: 'var(--caelus-gold-text, #F5E7C6)',
            }}
          >
            {copy.heading}
          </span>
          {!signedOut && (
            <span
              data-testid="saved-filters-count"
              className="caelus-telemetry-num"
              title={copy.counterLabel}
              style={{
                fontSize: '11px',
                padding: '1px 6px',
                border: '1px solid var(--caelus-border-strong, #23466E)',
                color: atLimit
                  ? 'var(--caelus-status-advisory-fg, #FCD34D)'
                  : 'var(--caelus-ink-muted, #9EB3CA)',
                borderRadius: '0px',
              }}
            >
              {`${totalCount} / ${MAX_SAVED_FILTERS_PER_USER}`}
            </span>
          )}
        </div>

        {!signedOut && !formOpen && (
          <button
            type="button"
            disabled={atLimit || loading}
            data-testid="saved-filters-open-form"
            onClick={() => {
              setErrorMsg(null);
              setFormOpen(true);
            }}
            className="caelus-btn-ghost"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              fontSize: '11.5px',
              fontWeight: 700,
              borderRadius: '0px',
            }}
          >
            <Plus size={12} />
            <span>{copy.saveToggleLabel}</span>
          </button>
        )}
      </div>

      {signedOut ? (
        <p
          data-testid="saved-filters-signed-out"
          style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}
        >
          {copy.signInHint}
        </p>
      ) : loading ? (
        <p style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}>
          {copy.loadingLabel}
        </p>
      ) : (
        <>
          {formOpen && (
            <form
              onSubmit={(e) => void handleSave(e)}
              data-testid="saved-filters-form"
              style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}
            >
              <input
                type="text"
                maxLength={80}
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder={copy.namePlaceholder}
                aria-label={copy.nameAria}
                data-testid="saved-filters-name-input"
                className="caelus-input"
                style={{ flex: '1 1 200px', fontSize: '12px', padding: '5px 8px', borderRadius: '0px' }}
              />
              <button
                type="submit"
                disabled={saving}
                data-testid="saved-filters-submit"
                className="caelus-btn-primary"
                style={{ padding: '5px 12px', fontSize: '12px', fontWeight: 700, borderRadius: '0px' }}
              >
                {copy.saveSubmitLabel}
              </button>
              <button
                type="button"
                className="caelus-btn-ghost"
                onClick={() => {
                  setFormOpen(false);
                  setDraftName('');
                  setErrorMsg(null);
                }}
                style={{ padding: '5px 10px', fontSize: '12px', borderRadius: '0px' }}
              >
                {copy.cancelLabel}
              </button>
            </form>
          )}

          {filters.length === 0 ? (
            <p
              data-testid="saved-filters-empty"
              style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}
            >
              {copy.emptyHint}
            </p>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              {filters.map((item) => {
                const isActive = activeId === item.id;
                return (
                  <div
                    key={item.id}
                    data-testid={`saved-filter-chip-${item.id}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      border: isActive
                        ? '1px solid var(--caelus-gold, #C4A66F)'
                        : '1px solid var(--caelus-border-strong, #23466E)',
                      background: isActive
                        ? 'var(--caelus-header-bg, #040B14)'
                        : 'transparent',
                      borderRadius: '0px',
                    }}
                  >
                    <button
                      type="button"
                      data-testid={`saved-filter-apply-${item.id}`}
                      aria-label={`${copy.applyAria}: ${item.name}`}
                      onClick={() => {
                        setActiveId(item.id);
                        onApply(item.query);
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--caelus-ink-primary, #F3F6FA)',
                        fontSize: '12px',
                        fontWeight: 600,
                        padding: '4px 8px',
                        cursor: 'pointer',
                      }}
                    >
                      {item.name}
                    </button>
                    <button
                      type="button"
                      data-testid={`saved-filter-delete-${item.id}`}
                      aria-label={`${copy.deleteAria}: ${item.name}`}
                      onClick={() => void handleDelete(item.id)}
                      style={{
                        border: 'none',
                        borderLeft: '1px solid var(--caelus-border-subtle, #16304D)',
                        background: 'transparent',
                        color: 'var(--caelus-ink-muted, #9EB3CA)',
                        padding: '4px 6px',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {atLimit && (
            <p
              data-testid="saved-filters-limit-note"
              style={{ margin: 0, fontSize: '11.5px', color: 'var(--caelus-status-advisory-fg, #FCD34D)' }}
            >
              {copy.limitReachedHint}
            </p>
          )}
        </>
      )}

      {errorMsg && (
        <div
          role="alert"
          data-testid="saved-filters-error"
          style={{ fontSize: '11.5px', color: 'var(--caelus-status-advisory-fg, #FCD34D)' }}
        >
          {errorMsg}
        </div>
      )}
    </section>
  );
};
