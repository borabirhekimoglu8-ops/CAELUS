/**
 * What stands behind the world stage. The planet needs WebGL, and a browser without it (a remote
 * desktop, a locked-down office computer) throws while the map is being made. The site's own address
 * then opens the app; an address that asked for the world says why it cannot be drawn.
 */
import { useEffect, type ReactNode } from 'react';
import { CaelusErrorBoundary } from '../../components/ui/CaelusErrorBoundary';

function OpenApp() {
  // Replaced, so Back does not return to an address that cannot open here.
  useEffect(() => window.location.replace('#/home'), []);
  return null;
}

export const StageGuard = ({ landing, children }: { readonly landing: boolean; readonly children: ReactNode }) => (
  <CaelusErrorBoundary
    onResetToHome={() => { window.location.hash = '#/home'; }}
    renderFallback={landing ? () => <OpenApp /> : undefined}
  >
    {children}
  </CaelusErrorBoundary>
);
