import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { CaelusErrorBoundary } from './components/ui/CaelusErrorBoundary';
import './styles/tokens.css';
import './styles/caelus.css';
import './styles/ui.css';
import './styles/simplify.css';
import './styles/atmosphere.css';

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

if (
  import.meta.env.PROD &&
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
