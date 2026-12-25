/**
 * CAELUS Android / Mobile Native Runtime Helper (C4.2).
 *
 * Strictly distinguishes Android Tauri (`isAndroidTauriRuntime`) from desktop Tauri and ordinary
 * desktop/mobile web browsers so desktop/web viewports experience zero behavioral or visual drift.
 *
 * Responsibilities:
 *  - Detect Android / mobile Tauri runtimes cleanly without bundling `@tauri-apps/api`.
 *  - Sync `html[data-caelus-native-platform="android" | "desktop" | "web"]` and expose
 *    `--caelus-keyboard-inset` via `window.visualViewport` strictly on Android Tauri.
 *  - Provide a deterministic LIFO hardware/gesture Back-button handler stack
 *    (`registerAndroidBackHandler` / `dispatchAndroidBackPress`) so open overlays close cleanly
 *    before the app exits on Android.
 */
import { isTauriRuntime } from './dataAccess';

export type CaelusNativePlatform = 'android' | 'desktop' | 'web';

export interface MobileRuntimeEnv {
  readonly isTauri?: boolean;
  readonly userAgent?: string;
  readonly platform?: string;
}

export type AndroidBackHandler = () => boolean;

export const ANDROID_BACK_EVENT = 'caelus:android-back' as const;

const KEYBOARD_INSET_THRESHOLD_PX = 80;

const androidBackHandlers: AndroidBackHandler[] = [];
let activePlatformCleanup: (() => void) | null = null;

function resolveUserAgent(ua?: string): string {
  if (typeof ua === 'string') return ua;
  if (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string') {
    return navigator.userAgent;
  }
  return '';
}

function resolvePlatformToken(platform?: string): string {
  if (typeof platform === 'string') return platform.trim().toLowerCase();
  if (typeof navigator !== 'undefined' && typeof navigator.platform === 'string') {
    return navigator.platform.trim().toLowerCase();
  }
  return '';
}

/**
 * Returns `true` when the user-agent string belongs to an Android WebView or Android browser.
 */
export function isAndroidUserAgent(ua?: string): boolean {
  return /\bandroid\b/i.test(resolveUserAgent(ua));
}

/**
 * Returns `true` ONLY when running inside Tauri on Android.
 * Always returns `false` in ordinary desktop or mobile web browsers and on desktop Tauri
 * (Windows, Linux, macOS).
 */
export function isAndroidTauriRuntime(env?: MobileRuntimeEnv): boolean {
  const tauri = typeof env?.isTauri === 'boolean' ? env.isTauri : isTauriRuntime();
  if (!tauri) return false;

  const plat = resolvePlatformToken(env?.platform);
  if (plat === 'android') return true;
  if (
    plat === 'windows' ||
    plat === 'win32' ||
    plat === 'macos' ||
    plat === 'darwin' ||
    plat === 'ios'
  ) {
    return false;
  }

  return isAndroidUserAgent(env?.userAgent);
}

/**
 * Returns `true` when running inside Tauri on a mobile OS (Android or iOS).
 * Always returns `false` on desktop Tauri and in standard web browsers.
 */
export function isMobileTauriRuntime(env?: MobileRuntimeEnv): boolean {
  const tauri = typeof env?.isTauri === 'boolean' ? env.isTauri : isTauriRuntime();
  if (!tauri) return false;
  if (isAndroidTauriRuntime(env)) return true;

  const plat = resolvePlatformToken(env?.platform);
  if (plat === 'ios' || plat === 'iphone' || plat === 'ipad' || plat === 'ipod') {
    return true;
  }
  return /\b(iphone|ipad|ipod)\b/i.test(resolveUserAgent(env?.userAgent));
}

/**
 * Resolves the canonical `data-caelus-native-platform` DOM attribute value.
 */
export function resolveNativePlatform(env?: MobileRuntimeEnv): CaelusNativePlatform {
  const tauri = typeof env?.isTauri === 'boolean' ? env.isTauri : isTauriRuntime();
  if (!tauri) return 'web';
  return isAndroidTauriRuntime(env) ? 'android' : 'desktop';
}

/**
 * Registers a LIFO Android hardware/gesture Back-button handler.
 * Handlers return `true` when they handled and consumed the back press (e.g. closing an overlay).
 * Returns an idempotent unregister function.
 */
export function registerAndroidBackHandler(handler: AndroidBackHandler): () => void {
  androidBackHandlers.push(handler);
  return () => {
    const idx = androidBackHandlers.lastIndexOf(handler);
    if (idx >= 0) {
      androidBackHandlers.splice(idx, 1);
    }
  };
}

/**
 * Dispatches an Android Back press through the LIFO handler stack.
 * Returns `true` if a registered handler consumed the event, otherwise `false`.
 */
export function dispatchAndroidBackPress(): boolean {
  for (let i = androidBackHandlers.length - 1; i >= 0; i -= 1) {
    const handler = androidBackHandlers[i];
    try {
      if (handler && handler() === true) {
        return true;
      }
    } catch {
      // Continue down the stack if an overlay handler throws during teardown.
    }
  }
  return false;
}

/**
 * Clears all registered Android Back handlers (primarily for deterministic test cleanup).
 */
export function clearAndroidBackHandlers(): void {
  androidBackHandlers.length = 0;
}

/**
 * Synchronizes `document.documentElement.dataset.caelusNativePlatform` (`'android' | 'desktop' | 'web'`).
 * On Android Tauri only, also observes `window.visualViewport` to maintain `--caelus-keyboard-inset`
 * and listens for `caelus:android-back` / `popstate` to route Back presses through the LIFO stack.
 * In normal desktop/mobile web browsers and desktop Tauri, viewport/back observers are a no-op.
 */
export function syncMobilePlatformDomAttributes(env?: MobileRuntimeEnv): () => void {
  if (activePlatformCleanup) {
    activePlatformCleanup();
    activePlatformCleanup = null;
  }
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return () => undefined;
  }

  const root = document.documentElement;
  const platform = resolveNativePlatform(env);
  root.dataset.caelusNativePlatform = platform;

  if (platform !== 'android') {
    root.style.removeProperty('--caelus-keyboard-inset');
    delete root.dataset.caelusKeyboardOpen;
    return () => undefined;
  }

  const updateKeyboardInset = () => {
    const vv = window.visualViewport;
    if (!vv) {
      root.style.setProperty('--caelus-keyboard-inset', '0px');
      root.dataset.caelusKeyboardOpen = 'false';
      return;
    }
    const rawInset = Math.round(window.innerHeight - vv.height - vv.offsetTop);
    const insetPx = rawInset >= KEYBOARD_INSET_THRESHOLD_PX ? rawInset : 0;
    root.style.setProperty('--caelus-keyboard-inset', `${insetPx}px`);
    root.dataset.caelusKeyboardOpen = insetPx > 0 ? 'true' : 'false';
  };

  updateKeyboardInset();

  const vv = window.visualViewport;
  vv?.addEventListener('resize', updateKeyboardInset);
  vv?.addEventListener('scroll', updateKeyboardInset);
  window.addEventListener('resize', updateKeyboardInset);

  const onAndroidBackEvent = (event: Event) => {
    if (dispatchAndroidBackPress() && event.cancelable) {
      event.preventDefault();
    }
  };
  const onPopState = () => {
    if (androidBackHandlers.length > 0) {
      dispatchAndroidBackPress();
    }
  };

  window.addEventListener(ANDROID_BACK_EVENT, onAndroidBackEvent);
  window.addEventListener('popstate', onPopState);

  const cleanup = () => {
    vv?.removeEventListener('resize', updateKeyboardInset);
    vv?.removeEventListener('scroll', updateKeyboardInset);
    window.removeEventListener('resize', updateKeyboardInset);
    window.removeEventListener(ANDROID_BACK_EVENT, onAndroidBackEvent);
    window.removeEventListener('popstate', onPopState);
    if (activePlatformCleanup === cleanup) {
      activePlatformCleanup = null;
    }
  };

  activePlatformCleanup = cleanup;
  return cleanup;
}
