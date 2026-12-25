/**
 * Conflict-free lazy route host for K7 Phase 6 (Port-call Notary & public local seal verifier)
 * and Phase 7 (Wait Killer & company immutable savings ledger).
 *
 * Mounted from `src/main.tsx` alongside `#/world` and `#/vitrin/<slug>` without touching
 * `src/domain/navigation/workPage.ts`, `src/screens/horizon/**`, or `src/components/frame/**`.
 */
import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { I18nProvider, readStoredUserLocale } from '../../i18n';
import type { K7RouteId } from '../../components/notary/K7HorizonShell';

const NotaryPage = React.lazy(() =>
  import('./NotaryPage').then((m) => ({ default: m.NotaryPage })),
);
const NotaryVerifyPage = React.lazy(() =>
  import('./NotaryVerifyPage').then((m) => ({ default: m.NotaryVerifyPage })),
);
const WaitKillerPage = React.lazy(() =>
  import('../waitKiller/WaitKillerPage').then((m) => ({ default: m.WaitKillerPage })),
);

export function resolveK7Route(pathname: string, hash: string): K7RouteId | null {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const hashPath = hash.startsWith('#/') ? (hash.slice(1).split('?')[0]?.replace(/\/+$/, '') || '/') : '';
  const target = hashPath || cleanPath;

  if (target === '/notary/verify') return 'notary-verify';
  if (target === '/notary') return 'notary';
  if (target === '/wait-killer') return 'wait-killer';
  return null;
}

function K7RouteHost({ initialRoute }: { readonly initialRoute: K7RouteId }) {
  const [route, setRoute] = useState<K7RouteId>(initialRoute);

  useEffect(() => {
    const onHashChange = () => {
      const next = resolveK7Route(window.location.pathname, window.location.hash);
      if (next) {
        setRoute(next);
      } else {
        window.location.reload();
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return (
    <I18nProvider initialLocale={readStoredUserLocale() ?? 'en'}>
      <React.Suspense fallback={null}>
        {route === 'notary-verify' ? (
          <NotaryVerifyPage />
        ) : route === 'notary' ? (
          <NotaryPage />
        ) : (
          <WaitKillerPage />
        )}
      </React.Suspense>
    </I18nProvider>
  );
}

export function tryRenderK7Route(): boolean {
  if (typeof window === 'undefined') return false;
  const route = resolveK7Route(window.location.pathname, window.location.hash);
  if (!route) return false;
  const rootEl = document.getElementById('root');
  if (!rootEl) return false;
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <K7RouteHost initialRoute={route} />
    </React.StrictMode>,
  );
  return true;
}
