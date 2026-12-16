/**
 * CAELUS Task 11 PR 6 — React Hook for Unified User Regional Preferences.
 *
 * Kept in its own file separate from pure `userRegionalPrefs.ts` so Edge/Worker
 * functions (e.g. `functions/api/v1/core/morning-brief.ts` via `bugunEngine.ts`)
 * never pull React into Cloudflare Pages Functions bundles.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  fetchAndCacheLiveEcbFx,
  LIVE_ECB_FX_STORAGE_KEY,
  readCachedEcbFx,
  readUserRegionalPrefs,
  REGIONAL_PREFS_CHANGE_EVENT,
  REGIONAL_PREFS_STORAGE_KEY,
  UNIT_PREFS_STORAGE_KEY,
  writeUserRegionalPrefs,
  type LiveEcbFxSnapshot,
  type UserRegionalPrefs,
} from './userRegionalPrefs';

export function useUserRegionalPrefs(): {
  readonly prefs: UserRegionalPrefs;
  readonly fx: LiveEcbFxSnapshot | null;
  readonly updatePrefs: (patch: Partial<UserRegionalPrefs>) => UserRegionalPrefs;
} {
  const [prefs, setPrefs] = useState<UserRegionalPrefs>(() => readUserRegionalPrefs());
  const [fx, setFx] = useState<LiveEcbFxSnapshot | null>(() => readCachedEcbFx());

  useEffect(() => {
    const onChange = (e: Event) => {
      const custom = e as CustomEvent<UserRegionalPrefs>;
      if (custom.detail && typeof custom.detail === 'object') {
        setPrefs(custom.detail);
      } else {
        setPrefs(readUserRegionalPrefs());
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === REGIONAL_PREFS_STORAGE_KEY || e.key === UNIT_PREFS_STORAGE_KEY) {
        setPrefs(readUserRegionalPrefs());
      } else if (e.key === LIVE_ECB_FX_STORAGE_KEY) {
        setFx(readCachedEcbFx());
      }
    };
    window.addEventListener(REGIONAL_PREFS_CHANGE_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(REGIONAL_PREFS_CHANGE_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Fetch real ECB FX rates lazily only when user picks a non-EUR currency
  useEffect(() => {
    if (prefs.currency === 'EUR') return;
    let alive = true;
    void fetchAndCacheLiveEcbFx().then((snap) => {
      if (alive && snap) setFx(snap);
    });
    return () => {
      alive = false;
    };
  }, [prefs.currency]);

  const updatePrefs = useCallback((patch: Partial<UserRegionalPrefs>) => {
    const saved = writeUserRegionalPrefs(patch);
    setPrefs(saved);
    return saved;
  }, []);

  return { prefs, fx, updatePrefs };
}
