import React, { useContext, useRef } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useBaseCaelus } from '../platform/CaelusContext';
import type { ModuleId } from '../platform/types';
import { LegacyRenderContext, MODULES, defaultScreenFor } from './registry';
import { useSelectedScreen } from './navigation';
import '../styles/ui.css';

/**
 * Kayan çekmecenin GÖVDESİ: modülün ekran sekmeleri + seçili ekran + genişlet düğmesi.
 * Kabuk (başlık, kapatma, harita) başka ekipte kalır; yalnızca `renderDrawerBody(id)` bu bileşeni döndürür.
 */
export const DrawerHost: React.FC<{ moduleId: ModuleId | string }> = ({ moduleId }) => {
  const { role } = useBaseCaelus();
  const mod = MODULES.find((m) => m.id === moduleId);
  const [selected, setSelected] = useSelectedScreen(moduleId);
  const rootRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = React.useState(false);
  const renderLegacy = useContext(LegacyRenderContext);

  // Kayıtta olmayan çekmeceler (ör. başka ekiplerin kendi çekmeceleri) kabuğun mevcut işleyicisine düşer.
  if (!mod) return <>{renderLegacy(moduleId as ModuleId)}</>;
  const screen = mod.screens.find((s) => s.id === selected) ?? defaultScreenFor(mod, role);
  const Body = screen.component;

  const toggleWide = () => {
    const drawer = rootRef.current?.closest('.caelus-single-drawer');
    const next = !wide;
    drawer?.classList.toggle('wide', next);
    setWide(next);
  };

  return (
    <div className="cx cx-stack-sm" ref={rootRef} data-testid="drawer-host" data-module={mod.id} data-screen={screen.id}>
      <div className="cx-drawer-bar">
        <div className="cx-drawer-tabs" role="tablist" aria-label={`${mod.railLabelTr} ekranları`}>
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
          aria-label={wide ? 'Çekmeceyi daralt' : 'Çekmeceyi genişlet'}
          aria-pressed={wide}
          title={wide ? 'Daralt' : 'Genişlet'}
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
