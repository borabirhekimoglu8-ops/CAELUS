import React, { useContext, useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { pickLocaleText, useI18n } from '../i18n';
import { useBaseCaelus } from '../platform/CaelusContext';
import type { ModuleDef, ModuleId } from '../platform/types';
import { LegacyRenderContext, defaultScreenFor } from './legacyContext';
import { getSyncModuleDef, loadModuleDef } from './loadModuleDef';
import { useSelectedScreen } from './navigation';
import '../styles/ui.css';

/**
 * Drawer body: module screen tabs, active screen body, and expand/collapse toggle.
 * Loads only the active module's screen group(s) on demand so clicking a drawer never
 * parses unrelated screen groups.
 */
export const DrawerHost: React.FC<{ moduleId: ModuleId | string }> = ({ moduleId }) => {
  const { locale } = useI18n();
  const { role } = useBaseCaelus();
  const syncMod = getSyncModuleDef(moduleId);
  const [loadedMod, setLoadedMod] = useState<{ id: string; mod: ModuleDef | null } | null>(null);
  const [selected, setSelected] = useSelectedScreen(moduleId);
  const rootRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = React.useState(false);
  const renderLegacy = useContext(LegacyRenderContext);

  useEffect(() => {
    if (syncMod !== undefined) return;
    let active = true;
    void loadModuleDef(moduleId).then((resolved) => {
      if (active) setLoadedMod({ id: moduleId, mod: resolved });
    });
    return () => {
      active = false;
    };
  }, [moduleId, syncMod]);

  const mod =
    syncMod !== undefined
      ? syncMod
      : loadedMod?.id === moduleId
        ? loadedMod.mod
        : undefined;

  if (mod === undefined) {
    return (
      <div
        data-testid="drawer-host-loading"
        style={{ padding: '16px', fontSize: '12px', color: 'var(--text-secondary, #94A3B8)' }}
      >
        {pickLocaleText(
          { tr: 'Modül yükleniyor…', en: 'Loading module…', el: 'Φόρτωση μονάδας…', fr: 'Chargement…' },
          locale
        )}
      </div>
    );
  }
  if (!mod) return <>{renderLegacy(moduleId as ModuleId)}</>;
  const screen = mod.screens.find((s) => s.id === selected) ?? defaultScreenFor(mod, role);
  const Body = screen.component;

  const toggleWide = () => {
    const drawer = rootRef.current?.closest('.caelus-single-drawer');
    const next = !wide;
    drawer?.classList.toggle('wide', next);
    setWide(next);
  };

  const tablistLabel = pickLocaleText(
    {
      tr: `${mod.railLabelTr} ekranları`,
      en: `${mod.railLabelTr} screens`,
      el: `Οθόνες: ${mod.railLabelTr}`,
      fr: `Écrans : ${mod.railLabelTr}`,
    },
    locale
  );

  const toggleAria = wide
    ? pickLocaleText(
        {
          tr: 'Çekmeceyi daralt',
          en: 'Collapse drawer width',
          el: 'Σύμπτυξη πλάτους συρταριού',
          fr: 'Réduire la largeur du tiroir',
        },
        locale
      )
    : pickLocaleText(
        {
          tr: 'Çekmeceyi genişlet',
          en: 'Expand drawer width',
          el: 'Επέκταση πλάτους συρταριού',
          fr: 'Agrandir la largeur du tiroir',
        },
        locale
      );

  const toggleTitle = wide
    ? pickLocaleText({ tr: 'Daralt', en: 'Collapse', el: 'Σύμπτυξη', fr: 'Réduire' }, locale)
    : pickLocaleText({ tr: 'Genişlet', en: 'Expand', el: 'Επέκταση', fr: 'Agrandir' }, locale);

  return (
    <div
      className="cx cx-stack-sm"
      ref={rootRef}
      data-testid="drawer-host"
      data-module={mod.id}
      data-screen={screen.id}
    >
      <div className="cx-drawer-bar">
        <div className="cx-drawer-tabs" role="tablist" aria-label={tablistLabel}>
          {mod.screens.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              data-testid={`screen-tab-${s.id}`}
              aria-selected={s.id === screen.id}
              onClick={() => setSelected(s.id)}
            >
              {s.tabLabelTr}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="cx-iconbtn"
          onClick={toggleWide}
          aria-label={toggleAria}
          aria-pressed={wide}
          title={toggleTitle}
          data-testid="drawer-wide-toggle"
        >
          {wide ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
      </div>
      <div role="tabpanel" aria-label={screen.titleTr} data-testid="drawer-screen-body" style={{ minWidth: 0 }}>
        <Body />
      </div>
    </div>
  );
};
