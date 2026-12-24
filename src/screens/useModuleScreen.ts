import { useEffect, useState } from 'react';
import { useBaseCaelus } from '../platform/CaelusContext';
import type { ModuleDef, ScreenDef } from '../platform/types';
import { defaultScreenFor } from './legacyContext';
import { getSyncModuleDef, loadModuleDef } from './loadModuleDef';
import { useSelectedScreen } from './navigation';

/** The module with the screen chosen in it; `undefined` while its code loads, `null` when it has no screens of its own. */
export function useModuleScreen(moduleId: string): {
  readonly module: ModuleDef | null | undefined;
  readonly screen: ScreenDef | null;
  readonly select: (screenId: string) => void;
} {
  const { role } = useBaseCaelus();
  const sync = getSyncModuleDef(moduleId);
  const [loaded, setLoaded] = useState<{ id: string; module: ModuleDef | null } | null>(null);
  const [selected, select] = useSelectedScreen(moduleId);

  useEffect(() => {
    if (sync !== undefined) return;
    let active = true;
    void loadModuleDef(moduleId).then((module) => {
      if (active) setLoaded({ id: moduleId, module });
    });
    return () => {
      active = false;
    };
  }, [moduleId, sync]);

  const module = sync !== undefined ? sync : loaded?.id === moduleId ? loaded.module : undefined;
  const screen = module ? (module.screens.find((s) => s.id === selected) ?? defaultScreenFor(module, role)) : null;
  return { module, screen, select };
}
