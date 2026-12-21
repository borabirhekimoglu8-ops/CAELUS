import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { CaelusErrorBoundary } from './components/ui/CaelusErrorBoundary';
import { installTauriDataAccess, isTauriRuntime } from './platform/dataAccess';
import { syncRemoteFeatureFlags } from './domain/flags/featureFlags';
import { I18nProvider, readStoredUserLocale } from './i18n';
import { readShowcaseSlugFromHash } from './domain/company/publicShowcase';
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

function renderApp(): void {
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
          if (typeof window !== 'undefined' && window.location.pathname !== '/') {
            window.history.replaceState(null, '', '/');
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
