export type AppThemeMode = 'mono-light' | 'mono-dark' | 'color';

export const THEME_MODE_STORAGE_KEY = 'caelus_theme_mode';
const LEGACY_MONOCHROME_KEY = 'caelus_monochrome_mode';

export function isValidThemeMode(value: string | null | undefined): value is AppThemeMode {
  return value === 'mono-light' || value === 'mono-dark' || value === 'color';
}

/**
 * Reads persisted application theme mode.
 * Defaults to CAELUS Swiss Cartography & Frosted Paper Corporate Daylight ('color') on clean boot.
 */
export function readInitialThemeMode(): AppThemeMode {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(THEME_MODE_STORAGE_KEY);
      if (isValidThemeMode(saved)) return saved;
      const legacy = window.localStorage.getItem(LEGACY_MONOCHROME_KEY);
      if (legacy === '0') return 'color';
      if (legacy === '1') return 'mono-light';
    }
  } catch {
    // ignore storage access restrictions
  }
  return 'color';
}

/**
 * Applies the selected theme mode to <html> dataset attributes, persists to localStorage,
 * and notifies active WebGL studios so canvas backdrops match seamlessly.
 */
export function applyThemeModeToDom(mode: AppThemeMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.themeMode = mode;
    document.documentElement.dataset.monochrome = mode === 'color' ? 'false' : 'true';
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(THEME_MODE_STORAGE_KEY, mode);
      window.localStorage.setItem(LEGACY_MONOCHROME_KEY, mode === 'color' ? '0' : '1');
    }
  } catch {
    // ignore storage access restrictions
  }
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent<AppThemeMode>('caelus-theme-change', { detail: mode }));
  }
}
