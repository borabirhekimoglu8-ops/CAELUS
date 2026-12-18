import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { CaelusErrorBoundary } from './components/ui/CaelusErrorBoundary';
import { installTauriDataAccess, isTauriRuntime } from './platform/dataAccess';
import { syncRemoteFeatureFlags } from './domain/flags/featureFlags';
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

function renderApp(): void {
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
