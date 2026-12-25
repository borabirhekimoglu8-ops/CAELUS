import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { CaelusErrorBoundary } from './components/ui/CaelusErrorBoundary';
import { installTauriDataAccess, isTauriRuntime } from './platform/dataAccess';
import { readBrowserFeatureFlags, syncRemoteFeatureFlags } from './domain/flags/featureFlags';
import { I18nProvider, readStoredUserLocale } from './i18n';
import { readShowcaseSlugFromHash } from './domain/company/publicShowcase';
import { resolveK7Route, tryRenderK7Route } from './screens/notary/routes';
import { readyVoiceOnFirstTap } from './voice/deviceVoice';
import { StageGuard } from './world/ui/StageGuard';
import './styles/tokens.css';
import './styles/caelus.css';
import './styles/ui.css';
import './styles/simplify.css';
import './styles/atmosphere.css';

/**
 * Server flags live on the deployed edge (KV `CAELUS_FLAGS`); a local preview has no flag
 * endpoint, so it keeps the built-in defaults and URL/localStorage overrides.
 */
function syncFlagsFromEdge(): void {
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const onLiveEdge = isTauriRuntime() || (host !== '' && host !== 'localhost' && host !== '127.0.0.1' && host !== '::1');
  if (onLiveEdge) void syncRemoteFeatureFlags();
}

/** Prompt 27 (Part B.5 / 24.7): `#/vitrin/<slug>` is a company's public fleet showcase, shown without the app. */
function renderPublicShowcase(slug: string): void {
  const Page = React.lazy(() =>
    import('./views/PublicShowcase/PublicShowcasePage').then((m) => ({ default: m.PublicShowcasePage }))
  );
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <I18nProvider initialLocale={readStoredUserLocale() ?? 'en'}>
        <React.Suspense fallback={null}>
          <Page slug={slug} />
        </React.Suspense>
      </I18nProvider>
    </React.StrictMode>
  );
  // Leaving the showcase for any other address loads the app itself.
  window.addEventListener('hashchange', () => window.location.reload());
}

/** `#/world` and what is under it; not `#/worldmonitor`, which is one of the app's own screens. */
const isWorldHash = (hash: string) => /^#\/world($|[/?])/.test(hash);

/** Bare root landing (`/` with no hash, `#`, or `#/`), routed to WorldStage when `world_stage` is on. */
const isBareRootLanding = (pathname: string, hash: string) =>
  (pathname === '/' || pathname === '') && (hash === '' || hash === '#' || hash === '#/');

function shouldRenderWorldStage(): boolean {
  if (!readBrowserFeatureFlags().world_stage) return false;
  const { pathname, hash } = window.location;
  if (resolveK7Route(pathname, hash) !== null) return false;
  if (readShowcaseSlugFromHash(hash) !== null) return false;
  return isWorldHash(hash) || isBareRootLanding(pathname, hash);
}

/** Tek dünya Phase 1.6 / K6: `/` and `#/world` open the one-camera world while `world_stage` is on. */
function renderWorldStage(): void {
  const Stage = React.lazy(() => import('./world/ui/WorldStage').then((m) => ({ default: m.WorldStage })));
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <I18nProvider initialLocale={readStoredUserLocale() ?? 'en'}>
        <StageGuard landing={isBareRootLanding(window.location.pathname, window.location.hash)}>
          <React.Suspense fallback={null}>
            <Stage />
          </React.Suspense>
        </StageGuard>
      </I18nProvider>
    </React.StrictMode>
  );
  // Leaving the stage for any app address (e.g. `#/home`, `#/fleet`, `#/assistant`) loads the app itself.
  window.addEventListener('hashchange', () => {
    if (!shouldRenderWorldStage()) window.location.reload();
  });
}

readyVoiceOnFirstTap();

function renderApp(): void {
  if (tryRenderK7Route()) {
    return;
  }
  if (shouldRenderWorldStage()) {
    renderWorldStage();
    return;
  }
  // Coming back to the world or a K7 standalone page from a screen of the app loads its stage.
  window.addEventListener('hashchange', () => {
    if (
      resolveK7Route(window.location.pathname, window.location.hash) !== null ||
      shouldRenderWorldStage()
    ) {
      window.location.reload();
    }
  });
  const showcaseSlug = typeof window !== 'undefined' ? readShowcaseSlugFromHash(window.location.hash) : null;
  if (showcaseSlug) {
    renderPublicShowcase(showcaseSlug);
    return;
  }
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <CaelusErrorBoundary
        fallbackTitle="CAELUS OS Startup Guard"
        onResetToHome={() => {
          if (typeof window !== 'undefined') {
            window.history.replaceState(null, '', '/#/home');
          }
        }}
      >
        <App />
      </CaelusErrorBoundary>
    </React.StrictMode>
  );
}

// Tek kod tabanı: Tauri penceresinde veri erişimi önce kurulur, sonra aynı arayüz çizilir.
if (isTauriRuntime()) {
  installTauriDataAccess()
    .catch(() => false)
    .finally(() => {
      renderApp();
      syncFlagsFromEdge();
    });
} else {
  renderApp();
  syncFlagsFromEdge();
}

if (
  import.meta.env.PROD &&
  !isTauriRuntime() &&
  typeof window !== 'undefined' &&
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { type: 'module' }).catch(() => {
      // Offline cache service worker is optional in restricted webviews
    });
  });
}
