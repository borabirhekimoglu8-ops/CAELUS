import React, { createContext, useContext } from 'react';
import type { ModuleDef, ModuleId, RoleId, ScreenDef } from '../platform/types';

/** Bridge for legacy (v25) screens rendered inside the drawer body. */
export const LegacyRenderContext = createContext<(moduleId: ModuleId) => React.ReactNode>(
  () => null
);

export function makeLegacyScreen(moduleId: ModuleId): React.ComponentType {
  const Legacy: React.FC = () =>
    React.createElement(React.Fragment, null, useContext(LegacyRenderContext)(moduleId));
  Legacy.displayName = `Legacy(${moduleId})`;
  return Legacy;
}

export function defaultScreenFor(mod: ModuleDef, role: RoleId): ScreenDef {
  return mod.screens.find((s) => s.focusRoles?.includes(role)) ?? mod.screens[0];
}
