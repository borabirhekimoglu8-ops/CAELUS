/**
 * CAELUS Task 11 PR 1 — Accessibility Display Preferences
 *
 * Persists and applies two WCAG AA visual preferences across all lighting themes:
 *   1. Colour-blind-safe palette (`data-colorblind="true"`, Okabe-Ito high-contrast semantic colors)
 *   2. Large-text mode (`data-large-text="true"`, clean typography scale without overflow)
 */

export const COLORBLIND_STORAGE_KEY = 'caelus_a11y_colorblind_v1';
export const LARGE_TEXT_STORAGE_KEY = 'caelus_a11y_large_text_v1';
export const SHIP_BELL_STORAGE_KEY = 'caelus_a11y_ship_bell_v1';

export interface AccessibilityPrefs {
  colorBlindSafe: boolean;
  largeText: boolean;
  shipBellSound?: boolean;
}

export function readAccessibilityPrefs(): AccessibilityPrefs {
  let colorBlindSafe = false;
  let largeText = false;
  let shipBellSound = false;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      colorBlindSafe = window.localStorage.getItem(COLORBLIND_STORAGE_KEY) === '1';
      largeText = window.localStorage.getItem(LARGE_TEXT_STORAGE_KEY) === '1';
      shipBellSound = window.localStorage.getItem(SHIP_BELL_STORAGE_KEY) === '1';
    }
  } catch {
    // ignore storage restrictions
  }
  return shipBellSound
    ? { colorBlindSafe, largeText, shipBellSound: true }
    : { colorBlindSafe, largeText };
}

export function applyAccessibilityPrefsToDom(prefs: AccessibilityPrefs): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.colorblind = prefs.colorBlindSafe ? 'true' : 'false';
    document.documentElement.dataset.largeText = prefs.largeText ? 'true' : 'false';
    document.documentElement.dataset.shipBell = prefs.shipBellSound ? 'true' : 'false';
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(COLORBLIND_STORAGE_KEY, prefs.colorBlindSafe ? '1' : '0');
      window.localStorage.setItem(LARGE_TEXT_STORAGE_KEY, prefs.largeText ? '1' : '0');
      window.localStorage.setItem(SHIP_BELL_STORAGE_KEY, prefs.shipBellSound ? '1' : '0');
    }
  } catch {
    // ignore storage restrictions
  }
}
